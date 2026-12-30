/**
 * AMB-508 S5a — automatic OpenConnector Broker enrollment.
 *
 * A company's first touch of the connector surface mints a company-scoped
 * runtime token on the broker and creates/refreshes the company's
 * "OpenConnector Broker" tool connection — zero manual tokens. The broker's
 * admin API is the contract in `./broker-client.ts`; the broker source
 * (`open-connector`) guarantees a token's `scope` and `allowConnect` are
 * immutable and its secret value is returned only by creation, so idempotency
 * works by name (`pilibala-<companyId8>`) and rotation is revoke + mint.
 *
 * Failure handling is v1-fixed (AMB-502 plan rev 9 §13.3 decision C), not
 * operator-configurable:
 *   - one enrollment operation retries transient failures (network / 5xx /
 *     429) at most 3 attempts with 1s then 2s backoff;
 *   - a failed operation marks the enrollment `error`, backs the next read
 *     trigger off 1m → 5m → 30m → 2h (capped), and escalates to the operators'
 *     inbox once per distinct failure until it is fixed;
 *   - 3 consecutive broker connection health failures escalate the same way;
 *   - a rejected stored credential (401) self-heals: revoke + mint + rewrite
 *     the connection credential + immediate recheck, no manual reconnect.
 *
 * All mutation paths are single-flight per company, so concurrent read
 * triggers cannot double-mint.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "@pilibalaai/db";
import { companies, connectorBrokerEnrollments, toolConnections } from "@pilibalaai/db";
import {
  getAppDefinitionForUrl,
  getConnectableAppDefinition,
  type ConnectToolApp,
  type ConnectorBrokerEnrollmentSnapshot as SharedConnectorBrokerEnrollmentSnapshot,
  type ConnectorBrokerEnrollmentState as SharedConnectorBrokerEnrollmentState,
  type FinishToolApp,
  type ToolConnectionHealthCheckResult,
} from "@pilibalaai/shared";
import { DELIVERY_QUEUES, notifyDeliveryWork } from "../../delivery-work-notifications.js";
import { logger } from "../../../middleware/logger.js";
import { normalizeSecretKey, secretService } from "../../secrets.js";
import { singleFlight } from "../single-flight.js";
import type { ActorInfo } from "../types.js";
import {
  ConnectorBrokerClientError,
  createConnectorBrokerClient,
  type ConnectorBrokerClient,
  type ConnectorBrokerTokenSummary,
} from "./broker-client.js";

/** Company secret (Secrets page) holding the broker deployment admin token. */
export const CONNECTOR_BROKER_ADMIN_SECRET_KEY = "connector_broker_admin_token";
/** Env fallback when the company secret is not configured. */
export const CONNECTOR_BROKER_ADMIN_TOKEN_ENV = "PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN";
/** Env override for the broker MCP endpoint (must match the app's urlPatterns). */
export const CONNECTOR_BROKER_MCP_URL_ENV = "PILIBALA_CONNECTOR_BROKER_MCP_URL";

const BROKER_APP_SLUG = "open-connector";
const BROKER_METHOD_KEY = "mcp";
const BROKER_CONNECTION_NAME = "OpenConnector Broker";
const BROKER_CREDENTIAL_CONFIG_PATH = "credentials.authorization";

/** Fixed v1 parameters (decision C): ≤3 attempts, 1s/2s backoff. */
const MAX_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = [1_000, 2_000] as const;
/** Read-trigger backoff after a failed operation: 1m → 5m → 30m → 2h cap. */
const READ_TRIGGER_THROTTLE_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000] as const;
/** Consecutive broker connection health failures before escalation. */
const HEALTH_ESCALATION_THRESHOLD = 3;
/** System actor for enrollment-driven connection setup. */
const ENROLLMENT_ACTOR: ActorInfo = { actorType: "system", actorId: "connector-broker-enrollment" };

// AMB-519 G6 — the wire contract lives in @pilibalaai/shared so the Settings
// management page consumes the exact shape the service builds.
export type ConnectorBrokerEnrollmentState = SharedConnectorBrokerEnrollmentState;
export type EnrollmentSnapshot = SharedConnectorBrokerEnrollmentSnapshot;

export type ConnectorBrokerToolAccess = {
  connectGalleryApp(companyId: string, input: ConnectToolApp, actor?: ActorInfo): Promise<{ connectionId: string; catalog: { id: string; status: string }[] }>;
  reconnectGalleryApp(connectionId: string, companyId: string, input: { credentialValues: Record<string, string> }, actor?: ActorInfo): Promise<unknown>;
  finishGalleryAppConnection(companyId: string, connectionId: string, input: FinishToolApp, actor?: ActorInfo): Promise<unknown>;
  checkConnectionHealth(connectionId: string, actor?: ActorInfo): Promise<ToolConnectionHealthCheckResult>;
};

export type ConnectorBrokerEnrollmentOptions = {
  now?: () => Date;
  /** Test seam: build the broker client instead of the default HTTP one. */
  createBrokerClient?: (input: { baseUrl: string; adminToken: string }) => ConnectorBrokerClient;
  /** Test seam: replace the retry delay (defaults to a real timer). */
  delay?: (ms: number) => Promise<void>;
  env?: NodeJS.ProcessEnv;
};

type EnrollmentRow = typeof connectorBrokerEnrollments.$inferSelect;

type OperatorRef = { userId?: string | null; agentId?: string | null } | undefined;

/** The company's broker scope. Members share it; each member's private accounts are told apart by subject. */
export function scopeForCompany(companyId: string): string {
  return `pilibala-${companyId.slice(0, 8)}`;
}

/**
 * AMB-561 — the member identity (OpenConnector `subjectId`) a per-user token
 * carries inside the company scope. The broker keeps a subject's private
 * connections visible to that subject only.
 */
export function brokerSubjectForUser(userId: string): string {
  return `user:${userId}`;
}

function tokenNameForCompany(companyId: string): string {
  return scopeForCompany(companyId);
}

// AMB-516 G1 — legacy per-user broker scope. Tokens minted before AMB-561
// lived in their own scope; their connections stay readable until empty.
export function scopeForUser(companyId: string, userId: string): string {
  return `pilibala-${companyId.slice(0, 8)}-u-${userId.slice(0, 8)}`;
}

export function tokenNameForUser(companyId: string, userId: string): string {
  return scopeForUser(companyId, userId);
}

/**
 * Vault key of the system-purpose secret holding a user's broker token value
 * (AMB-516 G1). The full user id keeps the key company-unique without
 * collision risk; the value itself is server-only (system purpose), so agents
 * can never resolve it.
 */
export function connectorBrokerUserTokenSecretKey(userId: string): string {
  return normalizeSecretKey(`connector_broker_user_token_${userId}`);
}

/** Vault key of a user's pre-AMB-561 personal-scope token, kept read-only until that scope is empty. */
export function connectorBrokerLegacyUserTokenSecretKey(userId: string): string {
  return normalizeSecretKey(`connector_broker_legacy_user_token_${userId}`);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : String(error);
}

export function errorCode(error: unknown): string {
  if (error instanceof ConnectorBrokerClientError) return error.code;
  if (error instanceof Error && "code" in error && typeof (error as { code?: unknown }).code === "string") {
    return (error as { code: string }).code;
  }
  return "enrollment_failed";
}

export function isTransientError(error: unknown): boolean {
  return error instanceof ConnectorBrokerClientError && error.transient;
}

/** Read-trigger backoff after a failed operation: 1m → 5m → 30m → 2h cap. */
export function connectorBrokerReadThrottleDelayMs(failureCount: number): number {
  return READ_TRIGGER_THROTTLE_MS[Math.min(Math.max(failureCount, 1), READ_TRIGGER_THROTTLE_MS.length) - 1];
}

/** Inbox escalation through the tool-connection-health delivery queues. */
export async function escalateConnectorBrokerToInbox(db: Db, companyId: string, message: string): Promise<void> {
  await db.transaction(async (tx) => {
    await notifyDeliveryWork(tx, DELIVERY_QUEUES.toolConnectionHealth, companyId);
    await notifyDeliveryWork(tx, DELIVERY_QUEUES.toolReviewRecovery, companyId);
    void message;
  });
}

/**
 * The connection's MCP endpoint: the env override when it points at a host in
 * the curated app's urlPatterns, otherwise the definition's fixed URL.
 */
export function resolveConnectorBrokerMcpUrl(env: NodeJS.ProcessEnv = process.env): string {
  const definition = getConnectableAppDefinition(BROKER_APP_SLUG);
  if (!definition) throw new Error("The open-connector app definition is not registered");
  const override = env[CONNECTOR_BROKER_MCP_URL_ENV]?.trim();
  if (override) {
    if (!getAppDefinitionForUrl(override, [definition])) {
      throw new Error(
        `${CONNECTOR_BROKER_MCP_URL_ENV} does not match the open-connector app's urlPatterns; refusing to enroll against an unknown host`,
      );
    }
    return override;
  }
  const fixed = definition.methods.find((method) => method.key === BROKER_METHOD_KEY)?.defaults?.serverUrl;
  if (!fixed) throw new Error("The open-connector mcp method has no default serverUrl");
  return fixed;
}

export type ConnectorBrokerAdminSessionOptions = {
  env?: NodeJS.ProcessEnv;
  /** Test seam: replace the retry delay (defaults to a real timer). */
  delay?: (ms: number) => Promise<void>;
  /** Test seam: build the broker client instead of the default HTTP one. */
  createBrokerClient?: (input: { baseUrl: string; adminToken: string }) => ConnectorBrokerClient;
};

/**
 * Shared broker admin access used by the company enrollment (S5a) and the
 * per-user token service (AMB-516 G1): admin-token resolution (company secret
 * wins over the instance env fallback), client construction, and the fixed
 * transient retry policy (≤3 attempts, 1s/2s backoff).
 */
export function createConnectorBrokerAdminSession(
  db: Db,
  options: ConnectorBrokerAdminSessionOptions = {},
) {
  const env = options.env ?? process.env;
  const delay = options.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.()));
  const secrets = secretService(db);

  async function resolveAdminToken(companyId: string): Promise<{ token: string; source: "company_secret" | "env" } | null> {
    const secret = await secrets.getByKey(companyId, CONNECTOR_BROKER_ADMIN_SECRET_KEY);
    if (secret) {
      const resolved = await secrets.resolveSecretValue(companyId, secret.id, "latest", {
        // Attribute-only audit context. A Secrets-page secret has no binding
        // row, so the consumer context must ride in accessContext: passing it
        // bare would be read as a bindingContext and fail with binding_missing.
        accessContext: {
          consumerType: "system",
          consumerId: companyId,
          actorType: "system",
        },
      }).catch(() => null);
      if (resolved?.trim()) return { token: resolved.trim(), source: "company_secret" };
    }
    const fromEnv = env[CONNECTOR_BROKER_ADMIN_TOKEN_ENV]?.trim();
    return fromEnv ? { token: fromEnv, source: "env" } : null;
  }

  function brokerClientFor(adminToken: string, mcpUrl: string): ConnectorBrokerClient {
    const baseUrl = new URL(mcpUrl).origin;
    const create = options.createBrokerClient ?? createConnectorBrokerClient;
    return create({ baseUrl, adminToken });
  }

  /** Run one broker interaction with the fixed transient retry policy. */
  async function withRetries<T>(operation: () => Promise<T>, label: string): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        if (!isTransientError(error) || attempt === MAX_ATTEMPTS) break;
        logger.warn(
          { attempt, label, code: errorCode(error) },
          "Connector broker enrollment retrying transient failure",
        );
        await delay(RETRY_BACKOFF_MS[attempt - 1]!);
      }
    }
    throw lastError;
  }

  return { resolveAdminToken, brokerClientFor, withRetries, env, delay };
}

/** Invalid manual-restore input (G6 paste fallback); the route maps it to 400. */
export class ConnectorBrokerManualRestoreError extends Error {}

/** The broker connection this service manages is recognized by its source app. */
export function isConnectorBrokerConnection(config: Record<string, unknown> | null | undefined): boolean {
  return config?.sourceTemplateKey === BROKER_APP_SLUG;
}

export function createConnectorBrokerEnrollment(
  db: Db,
  toolAccess: ConnectorBrokerToolAccess,
  options: ConnectorBrokerEnrollmentOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const admin = createConnectorBrokerAdminSession(db, options);
  const env = admin.env;
  const secrets = secretService(db);
  const flights = new Map<string, Promise<unknown>>();

  function brokerAppDefinition() {
    const definition = getConnectableAppDefinition(BROKER_APP_SLUG);
    if (!definition) throw new Error("The open-connector app definition is not registered");
    return definition;
  }

  function resolveBrokerMcpUrl(): string {
    return resolveConnectorBrokerMcpUrl(env);
  }

  async function loadRow(companyId: string): Promise<EnrollmentRow> {
    const [existing] = await db
      .select()
      .from(connectorBrokerEnrollments)
      .where(eq(connectorBrokerEnrollments.companyId, companyId))
      .limit(1);
    if (existing) return existing;
    const [created] = await db
      .insert(connectorBrokerEnrollments)
      .values({ companyId })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
    const [raced] = await db
      .select()
      .from(connectorBrokerEnrollments)
      .where(eq(connectorBrokerEnrollments.companyId, companyId))
      .limit(1);
    if (!raced) throw new Error("connector_broker_enrollments row could not be created");
    return raced;
  }

  function snapshot(row: EnrollmentRow): EnrollmentSnapshot {
    return {
      companyId: row.companyId,
      state: row.status as ConnectorBrokerEnrollmentState,
      paused: row.paused,
      brokerTokenId: row.brokerTokenId,
      brokerScope: row.brokerScope,
      connectionId: row.connectionId,
      lastError: row.lastError,
      lastErrorCode: row.lastErrorCode,
      nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
      consecutiveHealthFailures: row.consecutiveHealthFailures,
      lastEnrolledAt: row.lastEnrolledAt?.toISOString() ?? null,
      lastRotationAt: row.lastRotationAt?.toISOString() ?? null,
    };
  }

  async function saveRow(companyId: string, patch: Partial<EnrollmentRow>): Promise<EnrollmentRow> {
    const [updated] = await db
      .update(connectorBrokerEnrollments)
      .set({ ...patch, updatedAt: now() })
      .where(eq(connectorBrokerEnrollments.companyId, companyId))
      .returning();
    if (!updated) throw new Error("connector_broker_enrollments row disappeared");
    return updated;
  }

  /** Record an operator-visible operation on the row (audit trail, capped). */
  async function recordOperation(companyId: string, operation: Record<string, unknown>): Promise<void> {
    const row = await loadRow(companyId);
    const previous = Array.isArray(row.metadata.operations) ? row.metadata.operations : [];
    const operations = [...previous.slice(-19), { at: now().toISOString(), ...operation }];
    await saveRow(companyId, { metadata: { ...row.metadata, operations } });
  }

  /**
   * Escalate a failure once per distinct failure key: a repeat of the same
   * failure stays quiet until recovery (or a different failure) clears it.
   */
  async function escalateOnce(row: EnrollmentRow, failureKey: string, message: string): Promise<EnrollmentRow> {
    if (row.escalatedFailureKey === failureKey) return row;
    await escalateConnectorBrokerToInbox(db, row.companyId, message);
    return saveRow(row.companyId, { escalatedFailureKey: failureKey, escalatedAt: now() });
  }

  async function markFailure(row: EnrollmentRow, error: unknown, failureKey: string): Promise<EnrollmentRow> {
    const failureCount = row.failureCount + 1;
    const nextAttemptAt = new Date(now().getTime() + connectorBrokerReadThrottleDelayMs(failureCount));
    const message = errorMessage(error);
    const code = errorCode(error);
    const updated = await saveRow(row.companyId, {
      status: "error",
      lastError: message,
      lastErrorCode: code,
      lastAttemptAt: now(),
      nextAttemptAt,
      failureCount,
    });
    logger.warn(
      { companyId: row.companyId, code, attempt: failureCount, nextAttemptAt: nextAttemptAt.toISOString() },
      "Connector broker enrollment failed",
    );
    return escalateOnce(updated, failureKey, message);
  }

  async function markEnrolled(companyId: string, extra: Partial<EnrollmentRow> = {}): Promise<EnrollmentRow> {
    const current = await loadRow(companyId);
    return saveRow(companyId, {
      status: "enrolled",
      lastError: null,
      lastErrorCode: null,
      nextAttemptAt: null,
      failureCount: 0,
      consecutiveHealthFailures: 0,
      escalatedFailureKey: null,
      lastAttemptAt: now(),
      lastEnrolledAt: now(),
      ...extra,
      // Merge so a metadata patch (e.g. the manual-restore flag) cannot wipe
      // entries recorded between the row load and this save.
      metadata: extra.metadata ? { ...current.metadata, ...extra.metadata } : { ...current.metadata },
    });
  }

  /**
   * The stored credential works when the managed connection is active and its
   * latest health check passed after the credential was written.
   */
  async function storedCredentialVerified(row: EnrollmentRow): Promise<boolean> {
    if (!row.connectionId || !row.brokerTokenId) return false;
    return connectionHealthy(row);
  }

  /** A manual restore (G6 paste fallback) that still passes its health check
   * keeps the enrollment enrolled even without a known broker token record:
   * the pasted runtime token is verified by the connection health check, and
   * automation takes ownership again as soon as it can mint (AMB-519 G6). */
  function manuallyRestored(row: EnrollmentRow): boolean {
    return row.metadata?.manualRestore === true;
  }

  function setManualRestore(metadata: Record<string, unknown>, manual: boolean): Record<string, unknown> {
    if (metadata.manualRestore === manual) return metadata;
    return { ...metadata, manualRestore: manual || undefined } as Record<string, unknown>;
  }

  async function connectionHealthy(row: EnrollmentRow): Promise<boolean> {
    if (!row.connectionId) return false;
    const [connection] = await db
      .select({
        id: toolConnections.id,
        status: toolConnections.status,
        enabled: toolConnections.enabled,
        healthStatus: toolConnections.healthStatus,
        healthCheckedAt: toolConnections.healthCheckedAt,
        updatedAt: toolConnections.updatedAt,
      })
      .from(toolConnections)
      .where(and(eq(toolConnections.id, row.connectionId), eq(toolConnections.companyId, row.companyId)))
      .limit(1);
    if (!connection || connection.status !== "active" || !connection.enabled) return false;
    if (!connection.healthCheckedAt) return false;
    return connection.healthCheckedAt.getTime() >= connection.updatedAt.getTime() - 1_000
      && connection.healthStatus === "ok";
  }

  /**
   * True when the recorded managed connection row is archived or gone.
   * tool-access forbids reconnecting an archived connection, so enrollment
   * must recreate the managed connection instead of retrying a reconnect
   * that can never succeed (AMB-556).
   */
  async function connectionArchived(row: EnrollmentRow): Promise<boolean> {
    if (!row.connectionId) return false;
    const [connection] = await db
      .select({ status: toolConnections.status })
      .from(toolConnections)
      .where(and(eq(toolConnections.id, row.connectionId), eq(toolConnections.companyId, row.companyId)))
      .limit(1);
    return !connection || connection.status === "archived";
  }

  /** Create the managed connection and enable the full five-tool catalog. */
  async function connectBrokerConnection(companyId: string, token: string, mcpUrlOverride?: string): Promise<string> {
    const mcpUrl = mcpUrlOverride ?? resolveBrokerMcpUrl();
    const defaultMcpUrl = brokerAppDefinition().methods.find((method) => method.key === BROKER_METHOD_KEY)?.defaults?.serverUrl;
    const connectInput: ConnectToolApp = {
      galleryKey: BROKER_APP_SLUG,
      connectionMethodKey: BROKER_METHOD_KEY,
      name: BROKER_CONNECTION_NAME,
      credentialValues: { [BROKER_CREDENTIAL_CONFIG_PATH]: token },
      // AMB-508 S5a: dev instances point the curated card at the dev broker
      // (validated against the app's urlPatterns inside connectGalleryApp).
      // Only the special-cased serverUrl override is sent: connect validation
      // rejects connection settings the method does not declare, and the
      // Native Extended Service link derives the broker console origin
      // client-side from the stored MCP URL (aggregatorManagementUrl).
      configValues: mcpUrl !== defaultMcpUrl ? { serverUrl: mcpUrl } : {},
    };
    const connected = await toolAccess.connectGalleryApp(companyId, connectInput, ENROLLMENT_ACTOR);
    const enabledIds = connected.catalog
      .filter((entry) => entry.status === "active")
      .map((entry) => entry.id);
    await toolAccess.finishGalleryAppConnection(
      companyId,
      connected.connectionId,
      {
        enabledCatalogEntryIds: enabledIds,
        askFirstCatalogEntryIds: [],
        access: "all_agents",
      },
      ENROLLMENT_ACTOR,
    );
    // Verify the freshly stored credential once so the next read trigger sees
    // a verified enrollment instead of re-rotating a working token.
    await toolAccess.checkConnectionHealth(connected.connectionId, ENROLLMENT_ACTOR);
    return connected.connectionId;
  }

  /** Rewrite the stored credential on the managed connection (rotation). */
  async function reconnectBrokerConnection(companyId: string, connectionId: string, token: string): Promise<void> {
    await toolAccess.reconnectGalleryApp(
      connectionId,
      companyId,
      { credentialValues: { [BROKER_CREDENTIAL_CONFIG_PATH]: token } },
      ENROLLMENT_ACTOR,
    );
  }

  /**
   * Core enrollment operation (single-flight, idempotent). `trigger: "read"`
   * calls are throttled after failures; manual/system triggers bypass the
   * throttle so an operator retry or the health hook can act immediately.
   */
  async function ensureEnrollmentOnce(
    companyId: string,
    trigger: "read" | "manual" | "system",
  ): Promise<EnrollmentSnapshot> {
    let row = await loadRow(companyId);
    if (row.paused) return snapshot(row);
    if (
      trigger === "read" &&
      row.status !== "enrolled" &&
      row.nextAttemptAt &&
      row.nextAttemptAt.getTime() > now().getTime()
    ) {
      return snapshot(row);
    }
    if (row.status === "enrolled" && (await storedCredentialVerified(row) || manuallyRestored(row) && await connectionHealthy(row))) {
      return snapshot(row);
    }

    const [company] = await db.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!company) throw new Error("Company not found for connector broker enrollment");

    const adminToken = await admin.resolveAdminToken(companyId);
    if (!adminToken) {
      const updated = await saveRow(companyId, {
        status: "waiting_credentials",
        lastError: `The broker admin credential is missing: store the ${CONNECTOR_BROKER_ADMIN_SECRET_KEY} company secret (or set ${CONNECTOR_BROKER_ADMIN_TOKEN_ENV}).`,
        lastErrorCode: "waiting_credentials",
        lastAttemptAt: now(),
        nextAttemptAt: null,
      });
      await escalateOnce(
        updated,
        "waiting_credentials",
        `OpenConnector Broker enrollment is waiting for the broker admin token: add the ${CONNECTOR_BROKER_ADMIN_SECRET_KEY} company secret to enroll this company automatically.`,
      );
      return snapshot(await loadRow(companyId));
    }

    const mcpUrl = resolveBrokerMcpUrl();
    const scope = scopeForCompany(companyId);
    const tokenName = tokenNameForCompany(companyId);
    const client = admin.brokerClientFor(adminToken.token, mcpUrl);

    try {
      // Idempotency: find our token by scope (immutable and company-unique on
      // this broker; earlier e2e minted tokens under different names) and
      // verify the stored credential actually works before reusing it; a dead
      // credential is rotated. The list call doubles as the broker liveness
      // probe (admin-scoped; /v1/health needs the runtime token).
      const tokens = await admin.withRetries(() => client.listTokens(), "list runtime tokens");
      // AMB-561: members' subject tokens share the company scope. Only the
      // subject-less tokens there are the company gateway's own; a member's
      // token must never be reused or revoked here.
      const gatewayTokens = tokens.filter((token) => token.scope === scope && !token.subjectId);
      const existing = gatewayTokens.find((token) => token.id === row.brokerTokenId) ?? null;
      let token: ConnectorBrokerTokenSummary;
      let tokenValue: string;
      if (existing && row.connectionId && (await storedCredentialVerified(row))) {
        token = existing;
        tokenValue = ""; // the working credential stays in the vault; no rewrite needed
      } else {
        // Every gateway token in the scope is a stale record whose secret value
        // is lost (values only come back from creation): revoke, then mint fresh.
        for (const stale of gatewayTokens) {
          await admin.withRetries(() => client.revokeToken(stale.id), "revoke stale runtime token").catch((error) => {
            // A 404 here means the token is already gone — safe to proceed.
            if (!(error instanceof ConnectorBrokerClientError) || error.code !== "broker_token_not_found") throw error;
          });
        }
        const created = await admin.withRetries(
          () => client.createToken({ name: tokenName, scope, allowConnect: true }),
          "mint runtime token",
        );
        token = created.record;
        tokenValue = created.token;
      }

      // Minting a broker-known token hands credential ownership back to the
      // automation, ending any manual-restore mode (AMB-519 G6).
      const ownership = {
        brokerTokenId: token.id,
        brokerTokenName: token.name,
        brokerScope: token.scope ?? scope,
        brokerMcpUrl: mcpUrl,
        metadata: setManualRestore(row.metadata, false),
      };
      // An archived recorded connection always arrives here with a fresh
      // token value: the reuse branch requires an active, verified
      // connection, so rotation has already produced a mintable credential.
      if (!row.connectionId || (await connectionArchived(row))) {
        const connectionId = await connectBrokerConnection(companyId, tokenValue);
        row = await saveRow(companyId, { connectionId, ...ownership });
      } else if (tokenValue) {
        await reconnectBrokerConnection(companyId, row.connectionId, tokenValue);
        row = await saveRow(companyId, ownership);
      } else {
        row = await saveRow(companyId, ownership);
      }

      await recordOperation(companyId, {
        operation: "ensure",
        trigger,
        tokenId: token.id,
        rotated: Boolean(tokenValue),
        connectionId: row.connectionId,
      });
      const enrolled = await markEnrolled(companyId, { brokerTokenId: token.id, connectionId: row.connectionId });
      return snapshot(enrolled);
    } catch (error) {
      const failed = await markFailure(row, error, errorCode(error));
      return snapshot(failed);
    }
  }

  /**
   * Entry point for read triggers (first browse of the gallery/connections)
   * and manual/system triggers. Concurrent triggers for one company collapse
   * into a single flight; read triggers never surface errors to the caller.
   */
  async function ensureEnrollment(
    companyId: string,
    input: { trigger?: "read" | "manual" | "system" } = {},
  ): Promise<EnrollmentSnapshot> {
    const trigger = input.trigger ?? "read";
    const flight = singleFlight(flights, companyId, () => ensureEnrollmentOnce(companyId, trigger));
    if (trigger === "read") {
      return flight.catch((error) => {
        logger.warn({ companyId, error: errorMessage(error) }, "Connector broker enrollment read trigger failed");
        return loadRow(companyId).then(snapshot);
      });
    }
    return flight;
  }

  /**
   * G6 paste fallback (AMB-519): build or repair the managed gateway connection
   * from a runtime token the operator pasted from the broker console. This is
   * the admin recovery entry for a stuck S5a automation — it deliberately does
   * NOT need the broker admin credential and never mints or revokes tokens.
   * The enrollment records the manual restore; automation takes ownership again
   * once it can mint (the manual flag clears whenever a token is minted).
   *
   * A pasted mcpUrl only applies when creating the connection from scratch;
   * an existing connection keeps its endpoint (delete the gateway connection
   * to move the gateway to a different broker URL).
   */
  async function manualRestore(
    companyId: string,
    input: { token: string; mcpUrl?: string; operator?: OperatorRef },
  ): Promise<EnrollmentSnapshot> {
    return singleFlight(flights, companyId, async () => {
      const row = await loadRow(companyId);
      const token = input.token.trim();
      if (!token) throw new ConnectorBrokerManualRestoreError("A runtime token is required for the manual restore");
      const definition = brokerAppDefinition();
      let mcpUrl: string | undefined;
      if (input.mcpUrl?.trim()) {
        mcpUrl = input.mcpUrl.trim();
        if (!getAppDefinitionForUrl(mcpUrl, [definition])) {
          throw new ConnectorBrokerManualRestoreError("The pasted MCP URL does not match the open-connector app's allowed hosts");
        }
      }
      try {
        let connectionId = row.connectionId;
        if (connectionId) {
          await reconnectBrokerConnection(companyId, connectionId, token);
        } else {
          connectionId = await connectBrokerConnection(companyId, token, mcpUrl);
        }
        await toolAccess.checkConnectionHealth(connectionId, ENROLLMENT_ACTOR);
        await recordOperation(companyId, {
          operation: "manual_restore",
          byUserId: input.operator?.userId ?? null,
          byAgentId: input.operator?.agentId ?? null,
          connectionId,
          ...(mcpUrl ? { mcpUrl } : {}),
        });
        // A freshly created connection records the endpoint it was created
        // against; an existing connection keeps its recorded endpoint.
        const endpointMcpUrl = row.connectionId ? row.brokerMcpUrl : mcpUrl ?? resolveBrokerMcpUrl();
        const enrolled = await markEnrolled(companyId, {
          connectionId,
          // The pasted token's broker record id is unknown without the admin
          // credential; leave the rotation fields untouched so the next
          // automation pass reconciles by scope instead of revoking blindly.
          brokerMcpUrl: endpointMcpUrl,
          metadata: setManualRestore(row.metadata, true),
        });
        return snapshot(enrolled);
      } catch (error) {
        const failed = await markFailure(row, error, errorCode(error));
        return snapshot(failed);
      }
    });
  }

  /**
   * Operator rotation: revoke the stored token, mint a fresh one, rewrite the
   * connection credential, and re-verify the connection immediately.
   */
  async function rotate(companyId: string, input: { reason?: string; operator?: OperatorRef } = {}): Promise<EnrollmentSnapshot> {
    return singleFlight(flights, companyId, async () => {
      const row = await loadRow(companyId);
      const adminToken = await admin.resolveAdminToken(companyId);
      if (!adminToken) {
        const updated = await saveRow(companyId, {
          status: "waiting_credentials",
          lastErrorCode: "waiting_credentials",
          lastError: `Rotation needs the broker admin credential: store the ${CONNECTOR_BROKER_ADMIN_SECRET_KEY} company secret.`,
        });
        return snapshot(updated);
      }
      const mcpUrl = row.brokerMcpUrl ?? resolveBrokerMcpUrl();
      const scope = row.brokerScope ?? scopeForCompany(companyId);
      const tokenName = row.brokerTokenName ?? tokenNameForCompany(companyId);
      const client = admin.brokerClientFor(adminToken.token, mcpUrl);
      try {
        const created = await admin.withRetries(
          () => client.createToken({ name: tokenName, scope, allowConnect: true }),
          "rotate: mint runtime token",
        );
        if (row.connectionId) {
          await reconnectBrokerConnection(companyId, row.connectionId, created.token);
        } else {
          const connectionId = await connectBrokerConnection(companyId, created.token);
          await saveRow(companyId, { connectionId });
        }
        if (row.brokerTokenId && row.brokerTokenId !== created.record.id) {
          await admin.withRetries(() => client.revokeToken(row.brokerTokenId!), "rotate: revoke previous token").catch((error) => {
            if (!(error instanceof ConnectorBrokerClientError) || error.code !== "broker_token_not_found") throw error;
          });
        }
        await recordOperation(companyId, {
          operation: "rotate",
          reason: input.reason ?? null,
          byUserId: input.operator?.userId ?? null,
          byAgentId: input.operator?.agentId ?? null,
          tokenId: created.record.id,
        });
        const enrolled = await markEnrolled(companyId, {
          brokerTokenId: created.record.id,
          brokerTokenName: created.record.name,
          brokerScope: created.record.scope ?? scope,
          brokerMcpUrl: mcpUrl,
          lastRotationAt: now(),
          // Rotation mints a broker-known token: automation owns the credential
          // again, so the manual-restore mode ends here (AMB-519 G6).
          metadata: setManualRestore(row.metadata, false),
        });
        return snapshot(enrolled);
      } catch (error) {
        const failed = await markFailure(row, error, errorCode(error));
        return snapshot(failed);
      }
    });
  }

  async function setPaused(
    companyId: string,
    paused: boolean,
    operator: OperatorRef,
    reason?: string,
  ): Promise<EnrollmentSnapshot> {
    const row = await loadRow(companyId);
    const updated = await saveRow(companyId, {
      paused,
      pausedAt: paused ? now() : null,
      pausedByUserId: paused ? operator?.userId ?? null : null,
      // A pause stops the retry clock; resuming lets the next read trigger act.
      nextAttemptAt: paused ? row.nextAttemptAt : null,
    });
    await recordOperation(companyId, {
      operation: paused ? "pause" : "resume",
      reason: reason ?? null,
      byUserId: operator?.userId ?? null,
      byAgentId: operator?.agentId ?? null,
    });
    return snapshot(updated);
  }

  async function status(companyId: string): Promise<EnrollmentSnapshot> {
    return snapshot(await loadRow(companyId));
  }

  /** Admin-authenticated broker health probe for operator tooling. */
  async function brokerHealth(companyId: string): Promise<{ ok: true; baseUrl: string; tokenSource: "company_secret" | "env" | "none" }> {
    const adminToken = await admin.resolveAdminToken(companyId);
    const mcpUrl = resolveBrokerMcpUrl();
    const baseUrl = new URL(mcpUrl).origin;
    if (!adminToken) return { ok: true, baseUrl, tokenSource: "none" };
    const client = admin.brokerClientFor(adminToken.token, mcpUrl);
    await client.health();
    return { ok: true, baseUrl, tokenSource: adminToken.source };
  }

  /**
   * Health-check hook (15-minute sweep and immediate checks share it).
   *
   * A failed broker connection check bumps the consecutive-failure counter and
   * escalates once per failure at the threshold. An authentication failure
   * additionally self-heals right away: rotate the runtime token, rewrite the
   * connection credential, and re-run the check — no manual reconnect. A pass
   * clears the counters and any escalation.
   */
  async function handleConnectionHealthOutcome(input: {
    connection: { id: string; companyId: string; config?: Record<string, unknown> | null };
    outcome: "ok" | "failed";
    failure?: { code: string; message: string };
  }): Promise<void> {
    const connection = input.connection;
    if (!isConnectorBrokerConnection(connection.config ?? {})) return;
    const row = await loadRow(connection.companyId);
    if (input.outcome === "ok") {
      await saveRow(connection.companyId, {
        consecutiveHealthFailures: 0,
        escalatedFailureKey: null,
        status: row.paused ? row.status : "enrolled",
        lastError: null,
        lastErrorCode: null,
      });
      return;
    }
    const failures = row.consecutiveHealthFailures + 1;
    const updated = await saveRow(connection.companyId, {
      consecutiveHealthFailures: failures,
      lastError: input.failure?.message ?? "Broker connection health check failed",
      lastErrorCode: input.failure?.code ?? "health_check_failed",
    });
    const authFailure = /401|403|unauthor/i.test(input.failure?.message ?? "");
    if (authFailure && !row.paused && failures <= HEALTH_ESCALATION_THRESHOLD) {
      try {
        await rotate(connection.companyId, { reason: "health_check_authentication_failed" });
        await toolAccess.checkConnectionHealth(connection.id, { actorType: "system", actorId: "connector-broker-enrollment" });
        await saveRow(connection.companyId, { consecutiveHealthFailures: 0, status: "enrolled" });
        return;
      } catch (error) {
        logger.warn(
          { companyId: connection.companyId, connectionId: connection.id, error: errorMessage(error) },
          "Connector broker credential self-heal failed",
        );
      }
    }
    if (failures >= HEALTH_ESCALATION_THRESHOLD) {
      const failureKey = `health:${input.failure?.code ?? "health_check_failed"}`;
      const current = await loadRow(connection.companyId);
      await escalateOnce(
        current,
        failureKey,
        `The OpenConnector Broker connection has failed ${failures} consecutive health checks: ${input.failure?.message ?? "unknown error"}. Retry from the connection's Permissions page or ask an operator to run enrollment retry.`,
      );
    }
    void updated;
  }

  return {
    ensureEnrollment,
    rotate,
    manualRestore,
    pause: (companyId: string, operator?: OperatorRef, reason?: string) => setPaused(companyId, true, operator, reason),
    resume: (companyId: string, operator?: OperatorRef) => setPaused(companyId, false, operator),
    retry: (companyId: string, operator?: OperatorRef) =>
      ensureEnrollment(companyId, { trigger: "manual" }).then(async (snapshot) => {
        await recordOperation(companyId, { operation: "retry", byUserId: operator?.userId ?? null, byAgentId: operator?.agentId ?? null, state: snapshot.state });
        return snapshot;
      }),
    status,
    brokerHealth,
    handleConnectionHealthOutcome,
  };
}

export type ConnectorBrokerEnrollment = ReturnType<typeof createConnectorBrokerEnrollment>;
