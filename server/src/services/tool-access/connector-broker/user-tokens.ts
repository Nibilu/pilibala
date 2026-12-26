/**
 * AMB-516 G1 — per-user OpenConnector Broker scope + token auto-allocation.
 *
 * Every company user gets an independent broker scope
 * (`pilibala-<companyId8>-u-<userId8>`, see `scopeForUser`). The first touch
 * of a connector surface by that user mints their scoped runtime token
 * (`allowConnect`) idempotently. The token value is stored only in the
 * company vault as a `connector_broker_user_token` system-purpose secret —
 * server-only by construction (never on the Secrets page, never bindable to
 * an agent or environment credential, resolvable only with the same system
 * purpose), so agents never hold it.
 *
 * Failure handling reuses the S5a policy (AMB-502 plan rev 9 decision C):
 * transient broker failures retry ≤3 attempts (1s/2s backoff), a failed
 * operation backs the next read trigger off 1m → 5m → 30m → 2h (capped) and
 * escalates to the operators' inbox once per distinct failure. State lives in
 * the secret row's provider metadata; before a user's secret row exists,
 * failures are throttled in memory until the first successful mint.
 *
 * Lifecycle (review O1/O3): when a user's company access ends, the membership
 * listener registered by the tool-access wiring revokes their scope token and
 * removes the vault secret; `rotateUserToken` reuses the company token's
 * revoke + mint rotation. All mutation paths are single-flight per user.
 */
import { and, eq, ne } from "drizzle-orm";
import type { Db } from "@pilibalaai/db";
import { companyMemberships, companySecrets } from "@pilibalaai/db";
import { logger } from "../../../middleware/logger.js";
import { secretService } from "../../secrets.js";
import { singleFlight } from "../single-flight.js";
import {
  ConnectorBrokerClientError,
  type ConnectorBrokerClient,
  type ConnectorBrokerTokenSummary,
} from "./broker-client.js";
import {
  connectorBrokerReadThrottleDelayMs,
  connectorBrokerUserTokenSecretKey,
  createConnectorBrokerAdminSession,
  errorCode,
  errorMessage,
  escalateConnectorBrokerToInbox,
  resolveConnectorBrokerMcpUrl,
  scopeForUser,
  tokenNameForUser,
  type ConnectorBrokerAdminSessionOptions,
} from "./enrollment.js";

/** Vault purpose of a per-user broker token secret; value is server-only. */
export const CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE = "connector_broker_user_token";

const METADATA_FIELD = "connectorBrokerUserToken";
const MAX_RECORDED_OPERATIONS = 20;

export type ConnectorBrokerUserTokenState =
  | "not_a_member"
  | "waiting_credentials"
  | "enrolled"
  | "error";

export type ConnectorBrokerUserTokenSnapshot = {
  companyId: string;
  userId: string;
  state: ConnectorBrokerUserTokenState;
  scope: string | null;
  tokenId: string | null;
  secretId: string | null;
  lastError: string | null;
  failureCount: number;
  nextAttemptAt: string | null;
  lastEnrolledAt: string | null;
  lastRotationAt: string | null;
};

type UserTokenMeta = {
  state: "enrolled" | "error";
  scope: string;
  tokenId: string | null;
  lastError: string | null;
  failureCount: number;
  escalatedFailureKey: string | null;
  nextAttemptAt: string | null;
  lastEnrolledAt: string | null;
  lastRotationAt: string | null;
  operations: Array<Record<string, unknown>>;
};

type UserTokenRow = typeof companySecrets.$inferSelect;

export type ConnectorBrokerUserTokensOptions = ConnectorBrokerAdminSessionOptions & {
  now?: () => Date;
};

export function createConnectorBrokerUserTokens(
  db: Db,
  options: ConnectorBrokerUserTokensOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const admin = createConnectorBrokerAdminSession(db, options);
  const env = admin.env;
  const secrets = secretService(db);
  const flights = new Map<string, Promise<unknown>>();
  // Read-trigger throttle for failures that happen before a user's secret row
  // exists (nothing durable to record them on yet). Resets on restart.
  const pendingFailures = new Map<string, { failureCount: number; nextAttemptAt: number; escalatedFailureKey: string | null }>();

  function flightKey(companyId: string, userId: string): string {
    return `${companyId}:${userId}`;
  }

  async function findUserTokenRow(companyId: string, userId: string): Promise<UserTokenRow | null> {
    const [row] = await db
      .select()
      .from(companySecrets)
      .where(and(
        eq(companySecrets.companyId, companyId),
        eq(companySecrets.key, connectorBrokerUserTokenSecretKey(userId)),
        eq(companySecrets.scope, "company"),
        eq(companySecrets.systemPurpose, CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE),
        ne(companySecrets.status, "deleted"),
      ))
      .limit(1);
    return row ?? null;
  }

  function metaOf(row: UserTokenRow | null): UserTokenMeta | null {
    const raw = (row?.providerMetadata ?? null) as Record<string, unknown> | null;
    const meta = raw?.[METADATA_FIELD];
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
    const record = meta as Record<string, unknown>;
    if (record.state !== "enrolled" && record.state !== "error") return null;
    return {
      state: record.state,
      scope: typeof record.scope === "string" ? record.scope : "",
      tokenId: typeof record.tokenId === "string" ? record.tokenId : null,
      lastError: typeof record.lastError === "string" ? record.lastError : null,
      failureCount: typeof record.failureCount === "number" ? record.failureCount : 0,
      escalatedFailureKey: typeof record.escalatedFailureKey === "string" ? record.escalatedFailureKey : null,
      nextAttemptAt: typeof record.nextAttemptAt === "string" ? record.nextAttemptAt : null,
      lastEnrolledAt: typeof record.lastEnrolledAt === "string" ? record.lastEnrolledAt : null,
      lastRotationAt: typeof record.lastRotationAt === "string" ? record.lastRotationAt : null,
      operations: Array.isArray(record.operations) ? (record.operations as Array<Record<string, unknown>>) : [],
    };
  }

  async function saveMeta(row: UserTokenRow, meta: UserTokenMeta): Promise<void> {
    await db
      .update(companySecrets)
      .set({
        providerMetadata: { ...(row.providerMetadata ?? {}), [METADATA_FIELD]: meta },
        updatedAt: now(),
      })
      .where(eq(companySecrets.id, row.id));
  }

  function recordOperation(meta: UserTokenMeta | null, operation: Record<string, unknown>): Array<Record<string, unknown>> {
    const previous = meta?.operations ?? [];
    return [...previous.slice(-(MAX_RECORDED_OPERATIONS - 1)), { at: now().toISOString(), ...operation }];
  }

  function snapshot(
    companyId: string,
    userId: string,
    row: UserTokenRow | null,
    meta: UserTokenMeta | null,
    state?: ConnectorBrokerUserTokenState,
  ): ConnectorBrokerUserTokenSnapshot {
    const resolved = state ?? meta?.state ?? "error";
    return {
      companyId,
      userId,
      state: resolved,
      scope: meta?.scope || (row ? scopeForUser(companyId, userId) : null),
      tokenId: meta?.tokenId ?? null,
      secretId: row?.id ?? null,
      lastError: meta?.lastError ?? null,
      failureCount: meta?.failureCount ?? 0,
      nextAttemptAt: meta?.nextAttemptAt ?? null,
      lastEnrolledAt: meta?.lastEnrolledAt ?? null,
      lastRotationAt: meta?.lastRotationAt ?? null,
    };
  }

  function isTokenNotFoundError(error: unknown): boolean {
    return error instanceof ConnectorBrokerClientError && error.code === "broker_token_not_found";
  }

  /**
   * Mint the user's scoped token and store the value in the vault. Reaching
   * this function means the fast path did not prove a healthy stored
   * enrollment, so reconcile by scope first: a broker record whose value we
   * cannot prove we hold is dead weight (the value is only ever returned by
   * creation) — revoke it and mint fresh instead of storing a mismatched
   * credential.
   */
  async function mintAndStore(input: {
    companyId: string;
    userId: string;
    scope: string;
    row: UserTokenRow | null;
    meta: UserTokenMeta | null;
    client: ConnectorBrokerClient;
  }): Promise<{ token: ConnectorBrokerTokenSummary; row: UserTokenRow; meta: UserTokenMeta }> {
    const { client } = input;
    const tokens = await admin.withRetries(() => client.listTokens(), "list runtime tokens (user)");
    const existing = tokens.find((token) => token.scope === input.scope);
    if (existing) {
      await admin.withRetries(() => client.revokeToken(existing.id), "revoke stale user runtime token")
        .catch((error) => {
          if (!isTokenNotFoundError(error)) throw error;
        });
    }
    const created = await admin.withRetries(
      () => client.createToken({
        name: tokenNameForUser(input.companyId, input.userId),
        scope: input.scope,
        allowConnect: true,
      }),
      "mint user runtime token",
    );
    let row = input.row;
    if (row && row.status === "active") {
      await secrets.rotate(row.id, { value: created.token });
    } else {
      row = await createSecretRow(input.companyId, input.userId, created.token);
    }
    const meta: UserTokenMeta = {
      state: "enrolled",
      scope: created.record.scope ?? input.scope,
      tokenId: created.record.id,
      lastError: null,
      failureCount: 0,
      escalatedFailureKey: null,
      nextAttemptAt: null,
      lastEnrolledAt: now().toISOString(),
      lastRotationAt: input.meta?.lastRotationAt ?? null,
      operations: [],
    };
    meta.operations = recordOperation(input.meta, {
      operation: "ensure",
      tokenId: created.record.id,
      rotated: Boolean(input.row),
    });
    await saveMeta(row, meta);
    return { token: created.record, row, meta };
  }

  async function createSecretRow(companyId: string, userId: string, tokenValue: string): Promise<UserTokenRow> {
    const key = connectorBrokerUserTokenSecretKey(userId);
    await secrets.createSystemSecret(
      companyId,
      {
        name: `OpenConnector Broker user token ${userId}`,
        key,
        provider: "local_encrypted",
        value: tokenValue,
        description: "Automatically minted OpenConnector Broker runtime token for this user's personal broker scope (AMB-516). Server-only value.",
      },
      CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE,
    );
    const row = await findUserTokenRow(companyId, userId);
    if (!row) throw new Error("connector_broker_user_token secret row could not be created");
    return row;
  }


  /**
   * Failure policy (S5a reuse): record the failure when the user's secret row
   * exists (durable backoff + escalate-once), otherwise throttle in memory
   * until the first mint succeeds.
   */
  async function markUserFailure(input: {
    companyId: string;
    userId: string;
    row: UserTokenRow | null;
    meta: UserTokenMeta | null;
    error: unknown;
  }): Promise<ConnectorBrokerUserTokenSnapshot> {
    const code = errorCode(input.error);
    const message = errorMessage(input.error);
    const failureKey = `user_token:${input.userId}:${code}`;
    if (input.row) {
      const failureCount = (input.meta?.failureCount ?? 0) + 1;
      const nextAttemptAt = new Date(now().getTime() + connectorBrokerReadThrottleDelayMs(failureCount)).toISOString();
      const meta: UserTokenMeta = {
        state: "error",
        scope: input.meta?.scope || scopeForUser(input.companyId, input.userId),
        tokenId: input.meta?.tokenId ?? null,
        lastError: message,
        failureCount,
        escalatedFailureKey: input.meta?.escalatedFailureKey ?? null,
        nextAttemptAt,
        lastEnrolledAt: input.meta?.lastEnrolledAt ?? null,
        lastRotationAt: input.meta?.lastRotationAt ?? null,
        operations: input.meta?.operations ?? [],
      };
      await saveMeta(input.row, meta);
      logger.warn(
        { companyId: input.companyId, userId: input.userId, code, attempt: failureCount, nextAttemptAt },
        "Connector broker user token enrollment failed",
      );
      if (meta.escalatedFailureKey !== failureKey) {
        await escalateConnectorBrokerToInbox(
          db,
          input.companyId,
          `The OpenConnector Broker user token for a company member failed (${code}): ${message}. The next connector-surface touch by that user retries automatically.`,
        ).catch(() => undefined);
        meta.escalatedFailureKey = failureKey;
        await saveMeta(input.row, meta);
      }
      return snapshot(input.companyId, input.userId, input.row, meta);
    }
    // Nothing durable to record on yet: throttle in memory with the same ladder.
    const key = flightKey(input.companyId, input.userId);
    const previous = pendingFailures.get(key);
    const failureCount = (previous?.failureCount ?? 0) + 1;
    const nextAttemptAt = now().getTime() + connectorBrokerReadThrottleDelayMs(failureCount);
    pendingFailures.set(key, {
      failureCount,
      nextAttemptAt,
      escalatedFailureKey: previous?.escalatedFailureKey ?? null,
    });
    logger.warn(
      { companyId: input.companyId, userId: input.userId, code, attempt: failureCount },
      "Connector broker user token enrollment failed (no vault row yet)",
    );
    if (previous?.escalatedFailureKey !== failureKey) {
      pendingFailures.set(key, { failureCount, nextAttemptAt, escalatedFailureKey: failureKey });
      await escalateConnectorBrokerToInbox(
        db,
        input.companyId,
        `The OpenConnector Broker user token enrollment failed (${code}): ${message}. The next connector-surface touch retries automatically.`,
      ).catch(() => undefined);
    }
    return {
      companyId: input.companyId,
      userId: input.userId,
      state: "error",
      scope: scopeForUser(input.companyId, input.userId),
      tokenId: null,
      secretId: null,
      lastError: message,
      failureCount,
      nextAttemptAt: new Date(nextAttemptAt).toISOString(),
      lastEnrolledAt: null,
      lastRotationAt: null,
    };
  }

  async function ensureOnce(
    companyId: string,
    userId: string,
    trigger: "read" | "manual" | "system",
  ): Promise<ConnectorBrokerUserTokenSnapshot> {
    // Only active human members get a personal broker scope.
    const [membership] = await db
      .select({ id: companyMemberships.id })
      .from(companyMemberships)
      .where(and(
        eq(companyMemberships.companyId, companyId),
        eq(companyMemberships.principalType, "user"),
        eq(companyMemberships.principalId, userId),
        eq(companyMemberships.status, "active"),
      ))
      .limit(1);
    if (!membership) {
      return snapshot(companyId, userId, null, null, "not_a_member");
    }

    const row = await findUserTokenRow(companyId, userId);
    const meta = metaOf(row);
    const scope = scopeForUser(companyId, userId);

    // Fast path: a healthy stored enrollment never mints again.
    if (meta?.state === "enrolled" && meta.tokenId && row && row.status === "active") {
      return snapshot(companyId, userId, row, meta);
    }
    // Read triggers stay silent inside the failure backoff window.
    if (trigger === "read") {
      const durableNext = meta?.state === "error" && meta.nextAttemptAt
        ? new Date(meta.nextAttemptAt).getTime()
        : null;
      const pendingNext = !row ? pendingFailures.get(flightKey(companyId, userId))?.nextAttemptAt ?? null : null;
      const nextAt = durableNext ?? pendingNext;
      if (nextAt !== null && nextAt > now().getTime()) {
        return snapshot(companyId, userId, row, meta);
      }
    }

    const adminToken = await admin.resolveAdminToken(companyId);
    if (!adminToken) {
      // The company-level enrollment escalates the missing credential; do not
      // double-escalate per user. Nothing to persist yet either.
      return snapshot(companyId, userId, row, meta, "waiting_credentials");
    }

    try {
      const mcpUrl = resolveConnectorBrokerMcpUrl(env);
      const client = admin.brokerClientFor(adminToken.token, mcpUrl);
      const minted = await mintAndStore({ companyId, userId, scope, row, meta, client });
      pendingFailures.delete(flightKey(companyId, userId));
      return snapshot(companyId, userId, minted.row, minted.meta);
    } catch (error) {
      return markUserFailure({ companyId, userId, row, meta, error });
    }
  }

  /**
   * Idempotent per-user enrollment. Concurrent triggers for one user collapse
   * into a single flight; read triggers never surface errors to the caller.
   */
  async function ensureUserEnrollment(
    companyId: string,
    userId: string,
    input: { trigger?: "read" | "manual" | "system" } = {},
  ): Promise<ConnectorBrokerUserTokenSnapshot> {
    if (!companyId?.trim() || !userId?.trim()) throw new Error("companyId and userId are required");
    const trigger = input.trigger ?? "read";
    const flight = singleFlight(flights, flightKey(companyId, userId), () => ensureOnce(companyId, userId, trigger));
    if (trigger === "read") {
      return flight.catch((error) => {
        logger.warn(
          { companyId, userId, error: errorMessage(error) },
          "Connector broker user token read trigger failed",
        );
        return snapshot(companyId, userId, null, null, "error");
      });
    }
    return flight;
  }

  /**
   * Lifecycle (review O1): revoke the user's scope token and remove the vault
   * secret when their company access ends. A missing admin credential keeps
   * the secret in place (marked failed + escalated once) so a later retry can
   * still revoke; the token itself stays unusable for the departed user only
   * in the sense that they no longer trigger enrollment — the revoke retries
   * on the next membership-end event or operator action.
   */
  async function revokeUserToken(companyId: string, userId: string): Promise<ConnectorBrokerUserTokenSnapshot> {
    if (!companyId?.trim() || !userId?.trim()) throw new Error("companyId and userId are required");
    return singleFlight(flights, flightKey(companyId, userId), async () => {
      const row = await findUserTokenRow(companyId, userId);
      const meta = metaOf(row);
      if (!row || !meta) {
        return snapshot(companyId, userId, row, meta, "not_a_member");
      }
      try {
        const adminToken = await admin.resolveAdminToken(companyId);
        if (!adminToken) {
          return markUserFailure({
            companyId,
            userId,
            row,
            meta,
            error: Object.assign(new Error("The broker admin credential is missing"), { code: "waiting_credentials" }),
          });
        }
        if (meta.tokenId) {
          const mcpUrl = resolveConnectorBrokerMcpUrl(env);
          const client = admin.brokerClientFor(adminToken.token, mcpUrl);
          await admin.withRetries(() => client.revokeToken(meta.tokenId!), "revoke departed user runtime token")
            .catch((error) => {
              if (!isTokenNotFoundError(error)) throw error;
            });
        }
        await secrets.remove(row.id);
        pendingFailures.delete(flightKey(companyId, userId));
        logger.info(
          { companyId, userId, tokenId: meta.tokenId, scope: meta.scope },
          "Connector broker user token revoked after membership ended",
        );
        return snapshot(companyId, userId, null, null, "not_a_member");
      } catch (error) {
        return markUserFailure({ companyId, userId, row, meta, error });
      }
    });
  }

  /**
   * Rotation (review O3): revoke + mint, rewrite the vault value, keep the
   * same scope. Manual/system trigger for now; user tokens have no managed
   * connection health hook in G1.
   */
  async function rotateUserToken(
    companyId: string,
    userId: string,
    input: { reason?: string; operator?: { userId?: string | null; agentId?: string | null } } = {},
  ): Promise<ConnectorBrokerUserTokenSnapshot> {
    if (!companyId?.trim() || !userId?.trim()) throw new Error("companyId and userId are required");
    return singleFlight(flights, flightKey(companyId, userId), async () => {
      const row = await findUserTokenRow(companyId, userId);
      const meta = metaOf(row);
      if (!row || !meta?.tokenId) {
        throw new Error("No enrolled user token to rotate; run ensure first");
      }
      try {
        const adminToken = await admin.resolveAdminToken(companyId);
        if (!adminToken) {
          return snapshot(companyId, userId, row, meta, "waiting_credentials");
        }
        const mcpUrl = resolveConnectorBrokerMcpUrl(env);
        const client = admin.brokerClientFor(adminToken.token, mcpUrl);
        const created = await admin.withRetries(
          () => client.createToken({
            name: tokenNameForUser(companyId, userId),
            scope: meta.scope,
            allowConnect: true,
          }),
          "rotate: mint user runtime token",
        );
        await secrets.rotate(row.id, { value: created.token });
        if (meta.tokenId !== created.record.id) {
          await admin.withRetries(() => client.revokeToken(meta.tokenId!), "rotate: revoke previous user token")
            .catch((error) => {
              if (!isTokenNotFoundError(error)) throw error;
            });
        }
        const nextMeta: UserTokenMeta = {
          ...meta,
          state: "enrolled",
          tokenId: created.record.id,
          lastError: null,
          failureCount: 0,
          escalatedFailureKey: null,
          nextAttemptAt: null,
          lastEnrolledAt: now().toISOString(),
          lastRotationAt: now().toISOString(),
          operations: recordOperation(meta, {
            operation: "rotate",
            reason: input.reason ?? null,
            byUserId: input.operator?.userId ?? null,
            byAgentId: input.operator?.agentId ?? null,
            tokenId: created.record.id,
          }),
        };
        await saveMeta(row, nextMeta);
        return snapshot(companyId, userId, row, nextMeta);
      } catch (error) {
        return markUserFailure({ companyId, userId, row, meta, error });
      }
    });
  }

  /**
   * Routing-time read (AMB-523 G4): ensure the user's enrollment is healthy and
   * return the runtime token value for server-side Authorization injection.
   * The value never leaves the server; callers only put it into the broker
   * request header. Null when the user cannot be enrolled (not a member,
   * broker credentials unset, or mint still failing) — callers must NOT fall
   * back to the company token for per_user services.
   */
  async function ensureUserTokenValue(companyId: string, userId: string): Promise<string | null> {
    const snap = await ensureUserEnrollment(companyId, userId, { trigger: "read" });
    if (snap.state !== "enrolled" || !snap.secretId) return null;
    return secrets.resolveSystemSecretValue(
      companyId,
      snap.secretId,
      "latest",
      CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE,
      `connector_broker_user_token:${userId}`,
    );
  }

  return {
    ensureUserEnrollment,
    ensureUserTokenValue,
    revokeUserToken,
    rotateUserToken,
    status: async (companyId: string, userId: string): Promise<ConnectorBrokerUserTokenSnapshot> => {
      const row = await findUserTokenRow(companyId, userId);
      const meta = metaOf(row);
      return snapshot(companyId, userId, row, meta, meta?.state ?? "error");
    },
  };
}

export type ConnectorBrokerUserTokens = ReturnType<typeof createConnectorBrokerUserTokens>;
