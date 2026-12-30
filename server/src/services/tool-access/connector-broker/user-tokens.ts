/**
 * AMB-516 G1 / AMB-561 — per-user OpenConnector Broker token auto-allocation.
 *
 * Every company user gets a runtime token in the company's broker scope
 * (`scopeForCompany`) that carries the user's broker subject
 * (`user:<userId>`, see `brokerSubjectForUser`). The broker shows that token
 * the company's shared connections plus the user's own private ones, and
 * hides every other member's private connections. The first touch of a
 * connector surface by that user mints the token (`allowConnect`)
 * idempotently.
 *
 * Tokens minted before AMB-561 lived in a personal scope
 * (`scopeForUser`). On upgrade the old token is kept as a read-only
 * "legacy" token (its own vault secret) so accounts bound in that scope stay
 * listed and disconnectable; it is revoked once that scope is empty. The token value is stored only in the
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
  brokerSubjectForUser,
  connectorBrokerLegacyUserTokenSecretKey,
  connectorBrokerReadThrottleDelayMs,
  connectorBrokerUserTokenSecretKey,
  createConnectorBrokerAdminSession,
  errorCode,
  errorMessage,
  escalateConnectorBrokerToInbox,
  resolveConnectorBrokerMcpUrl,
  scopeForCompany,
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
  /** AMB-561: broker subject the token acts for inside `scope`. */
  subjectId: string | null;
  tokenId: string | null;
  secretId: string | null;
  lastError: string | null;
  failureCount: number;
  nextAttemptAt: string | null;
  lastEnrolledAt: string | null;
  lastRotationAt: string | null;
};

/** A pre-AMB-561 personal-scope token kept only to read and disconnect that scope's accounts. */
type LegacyUserToken = { tokenId: string; scope: string; secretId: string };

type UserTokenMeta = {
  state: "enrolled" | "error";
  scope: string;
  subjectId: string | null;
  legacy: LegacyUserToken | null;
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
    return findSecretRowByKey(companyId, connectorBrokerUserTokenSecretKey(userId));
  }

  async function findSecretRowByKey(companyId: string, key: string): Promise<UserTokenRow | null> {
    const [row] = await db
      .select()
      .from(companySecrets)
      .where(and(
        eq(companySecrets.companyId, companyId),
        eq(companySecrets.key, key),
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
    const legacy = record.legacy && typeof record.legacy === "object" && !Array.isArray(record.legacy)
      ? record.legacy as Record<string, unknown>
      : null;
    return {
      state: record.state,
      scope: typeof record.scope === "string" ? record.scope : "",
      subjectId: typeof record.subjectId === "string" ? record.subjectId : null,
      legacy: legacy && typeof legacy.tokenId === "string" && typeof legacy.scope === "string" && typeof legacy.secretId === "string"
        ? { tokenId: legacy.tokenId, scope: legacy.scope, secretId: legacy.secretId }
        : null,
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
      scope: meta?.scope || (row ? scopeForCompany(companyId) : null),
      subjectId: meta?.subjectId ?? null,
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
    subjectId: string;
    row: UserTokenRow | null;
    meta: UserTokenMeta | null;
    client: ConnectorBrokerClient;
  }): Promise<{ token: ConnectorBrokerTokenSummary; row: UserTokenRow; meta: UserTokenMeta }> {
    const { client } = input;
    const tokens = await admin.withRetries(() => client.listTokens(), "list runtime tokens (user)");
    // Match scope AND subject: the company scope also holds the company
    // gateway token and every other member's token, which must survive.
    for (const stale of tokens.filter((token) => token.scope === input.scope && token.subjectId === input.subjectId)) {
      await admin.withRetries(() => client.revokeToken(stale.id), "revoke stale user runtime token")
        .catch((error) => {
          if (!isTokenNotFoundError(error)) throw error;
        });
    }
    const legacy = input.meta?.legacy ?? await preserveLegacyToken(input);
    const created = await admin.withRetries(
      () => client.createToken({
        name: tokenNameForUser(input.companyId, input.userId),
        scope: input.scope,
        subjectId: input.subjectId,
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
      subjectId: created.record.subjectId ?? input.subjectId,
      legacy,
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

  /**
   * Upgrade path (AMB-561): a token from the pre-subject personal scope is
   * not revoked — accounts bound in that scope are reachable only through it.
   * Its value moves to its own system secret so it stays readable after the
   * main secret is rotated to the new subject token.
   */
  async function preserveLegacyToken(input: {
    companyId: string;
    userId: string;
    scope: string;
    row: UserTokenRow | null;
    meta: UserTokenMeta | null;
  }): Promise<LegacyUserToken | null> {
    const { row, meta } = input;
    if (!row || row.status !== "active" || !meta?.tokenId || !meta.scope || meta.scope === input.scope) return null;
    try {
      const value = await secrets.resolveSystemSecretValue(
        input.companyId,
        row.id,
        "latest",
        CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE,
        `connector_broker_user_token:${input.userId}`,
      );
      if (!value) return null;
      const legacyRow = await createSecretRow(input.companyId, input.userId, value, { legacy: true });
      return { tokenId: meta.tokenId, scope: meta.scope, secretId: legacyRow.id };
    } catch (error) {
      // Never block the upgrade: the old token stays alive on the broker for
      // an operator to clean up, its accounts are only hidden from the list.
      logger.warn(
        { companyId: input.companyId, userId: input.userId, error: errorMessage(error) },
        "Connector broker legacy user token could not be preserved",
      );
      return null;
    }
  }

  async function createSecretRow(
    companyId: string,
    userId: string,
    tokenValue: string,
    options: { legacy?: boolean } = {},
  ): Promise<UserTokenRow> {
    if (options.legacy) {
      const key = connectorBrokerLegacyUserTokenSecretKey(userId);
      await secrets.createSystemSecret(
        companyId,
        {
          name: `OpenConnector Broker legacy user token ${userId}`,
          key,
          provider: "local_encrypted",
          value: tokenValue,
          description: "Pre-AMB-561 personal-scope OpenConnector Broker token, kept read-only until that scope's accounts are gone. Server-only value.",
        },
        CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE,
      );
      const row = await findSecretRowByKey(companyId, key);
      if (!row) throw new Error("connector_broker legacy user token secret row could not be created");
      return row;
    }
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
        scope: input.meta?.scope || scopeForCompany(input.companyId),
        subjectId: input.meta?.subjectId ?? null,
        legacy: input.meta?.legacy ?? null,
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
      scope: scopeForCompany(input.companyId),
      subjectId: null,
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
    const scope = scopeForCompany(companyId);
    const subjectId = brokerSubjectForUser(userId);

    // Fast path: a healthy stored enrollment never mints again. A token from
    // the pre-subject personal scope is not healthy: it upgrades once.
    if (
      meta?.state === "enrolled" && meta.tokenId && row && row.status === "active"
      && meta.scope === scope && meta.subjectId === subjectId
    ) {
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
      const minted = await mintAndStore({ companyId, userId, scope, subjectId, row, meta, client });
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
        const mcpUrl = resolveConnectorBrokerMcpUrl(env);
        const client = admin.brokerClientFor(adminToken.token, mcpUrl);
        for (const tokenId of [meta.tokenId, meta.legacy?.tokenId]) {
          if (!tokenId) continue;
          await admin.withRetries(() => client.revokeToken(tokenId), "revoke departed user runtime token")
            .catch((error) => {
              if (!isTokenNotFoundError(error)) throw error;
            });
        }
        if (meta.legacy) await secrets.remove(meta.legacy.secretId).catch(() => undefined);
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
            ...(meta.subjectId ? { subjectId: meta.subjectId } : {}),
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

  /**
   * Self-heal (AMB-561): the broker rejected the user's stored token (401) —
   * it was revoked or deleted outside this service. Drop the enrollment so
   * the next value read mints a fresh token. Compares the rejected value with
   * the stored one first, so a token a concurrent request already replaced is
   * not thrown away again. Returns whether the enrollment was dropped.
   */
  async function invalidateRejectedUserToken(companyId: string, userId: string, rejectedValue: string): Promise<boolean> {
    // Own flight key: joining an ensure flight would hand back its snapshot.
    return singleFlight(flights, `${flightKey(companyId, userId)}:rejected`, async () => {
      const row = await findUserTokenRow(companyId, userId);
      const meta = metaOf(row);
      if (!row || row.status !== "active" || meta?.state !== "enrolled") return false;
      const current = await secrets.resolveSystemSecretValue(
        companyId,
        row.id,
        "latest",
        CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE,
        `connector_broker_user_token:${userId}`,
      ).catch(() => null);
      if (current !== rejectedValue) return false;
      await saveMeta(row, {
        ...meta,
        state: "error",
        lastError: "The broker rejected the stored token; a fresh one is minted on next use.",
        nextAttemptAt: null,
        operations: recordOperation(meta, { operation: "rejected", tokenId: meta.tokenId }),
      });
      logger.warn({ companyId, userId, tokenId: meta.tokenId }, "Connector broker rejected a stored user token; re-enrolling");
      return true;
    });
  }

  /** The user's pre-AMB-561 personal-scope token value, or null when there is none. Server-only. */
  async function legacyUserTokenValue(companyId: string, userId: string): Promise<string | null> {
    const meta = metaOf(await findUserTokenRow(companyId, userId));
    if (!meta?.legacy) return null;
    return secrets.resolveSystemSecretValue(
      companyId,
      meta.legacy.secretId,
      "latest",
      CONNECTOR_BROKER_USER_TOKEN_SECRET_PURPOSE,
      `connector_broker_legacy_user_token:${userId}`,
    ).catch(() => null);
  }

  /**
   * Retire the legacy personal-scope token once its scope holds no accounts:
   * revoke it on the broker, remove its vault secret, and clear the pointer.
   * Best-effort — a failure leaves it for the next empty listing.
   */
  async function retireLegacyUserToken(companyId: string, userId: string): Promise<void> {
    await singleFlight(flights, `${flightKey(companyId, userId)}:legacy`, async () => {
      const row = await findUserTokenRow(companyId, userId);
      const meta = metaOf(row);
      if (!row || !meta?.legacy) return;
      const adminToken = await admin.resolveAdminToken(companyId);
      if (!adminToken) return;
      const client = admin.brokerClientFor(adminToken.token, resolveConnectorBrokerMcpUrl(env));
      await admin.withRetries(() => client.revokeToken(meta.legacy!.tokenId), "revoke legacy user runtime token")
        .catch((error) => {
          if (!isTokenNotFoundError(error)) throw error;
        });
      await secrets.remove(meta.legacy.secretId).catch(() => undefined);
      await saveMeta(row, {
        ...meta,
        legacy: null,
        operations: recordOperation(meta, { operation: "retire_legacy", tokenId: meta.legacy.tokenId, scope: meta.legacy.scope }),
      });
    }).catch((error) => {
      logger.warn({ companyId, userId, error: errorMessage(error) }, "Connector broker legacy user token retirement failed");
    });
  }

  return {
    ensureUserEnrollment,
    ensureUserTokenValue,
    invalidateRejectedUserToken,
    legacyUserTokenValue,
    retireLegacyUserToken,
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
