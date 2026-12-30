import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@pilibalaai/db";
import { authUsers, toolConnectionAccountBinds, toolConnections } from "@pilibalaai/db";
import {
  OPEN_CONNECTOR_BROKER_TOKEN_MISSING,
  OPEN_CONNECTOR_SERVICE_PATTERN,
  type OpenConnectorApiKeyInput,
  type OpenConnectorBrokerRef,
  type OpenConnectorConnectionRequest,
  type OpenConnectorCustomCredentialInput,
  type OpenConnectorManagedConnection,
  type OpenConnectorOAuthStartInput,
  type OpenConnectorPairingState,
  type OpenConnectorProviderSetup,
  OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT,
  type OpenConnectorServiceOwnership,
  type OpenConnectorServiceOwnershipMap,
} from "@pilibalaai/shared";
import { badRequest, conflict, forbidden, HttpError, notFound, unprocessable } from "../../../errors.js";
import { connectionActorUserId } from "../actor.js";
import { findActiveAgentUserAuthorization } from "../connector-broker/agent-authorizations.js";
import type { ActorInfo } from "../types.js";
import type { ToolAccessAudit } from "../audit.js";

const BROKER_TIMEOUT_MS = 30_000;
const PAIRING_TTL_MS = 15 * 60_000;
/** Tencent's iLink pairing entry points; the redirect host is validated like the upstream example script. */
const WEIXIN_ILINK_BASE = "https://ilinkai.weixin.qq.com";

export type OpenConnectorFetcher = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** Broker appId as stored in `GET /v1/connections[].id` (opaque local identifier). */
const BROKER_APP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,200}$/;

interface PendingPairing {
  companyId: string;
  connectionId: string;
  qrcode: string;
  qrContent: string;
  pollingBase: string;
  verifyCode?: string;
  createdAt: number;
}

/**
 * Stable identity of a broker managed connection, shared by bind records and
 * inventory rows so both sides resolve the same account without guessing.
 */
export function brokerAccountKey(row: { id?: unknown; connectionName?: unknown }, service: string): string | null {
  if (typeof row.id === "string" && row.id) return row.id;
  if (typeof row.connectionName === "string" && row.connectionName) return row.connectionName;
  return service || null;
}

export type OpenConnectorAccountsService = {
  resolveOpenConnectorBroker(companyId: string, actor: ActorInfo): Promise<OpenConnectorBrokerRef | null>;
  openConnectorProviderSetup(connectionId: string, service: string, actor: ActorInfo): Promise<OpenConnectorProviderSetup>;
  openConnectorConnections(connectionId: string, actor: ActorInfo): Promise<OpenConnectorManagedConnection[]>;
  startOpenConnectorOAuth(connectionId: string, service: string, input: OpenConnectorOAuthStartInput, actor: ActorInfo): Promise<{ authorizationUrl: string; connectionRequestId: string; expiresAt: string }>;
  openConnectorConnectionRequest(connectionId: string, requestId: string, actor: ActorInfo): Promise<OpenConnectorConnectionRequest>;
  connectOpenConnectorApiKey(connectionId: string, service: string, input: OpenConnectorApiKeyInput, actor: ActorInfo): Promise<OpenConnectorManagedConnection>;
  connectOpenConnectorCustomCredential(connectionId: string, service: string, input: OpenConnectorCustomCredentialInput, actor: ActorInfo): Promise<OpenConnectorManagedConnection>;
  /** Disconnect one broker-managed account. Allowed for the Pilibala user who bound it, or for an admin. */
  disconnectOpenConnector(connectionId: string, appId: string, actor: ActorInfo, options: { isAdmin?: boolean }): Promise<OpenConnectorManagedConnection>;
  startWeixinBotPairing(connectionId: string, actor: ActorInfo): Promise<OpenConnectorPairingState>;
  weixinBotPairingStatus(connectionId: string, pairingId: string, verifyCode: string | undefined, actor: ActorInfo): Promise<OpenConnectorPairingState>;
  /** Admin-only service ownership marking (G2). Unmarked services read as `per_user`. */
  openConnectorServiceOwnership(connectionId: string, actor: ActorInfo): Promise<{ serviceOwnership: OpenConnectorServiceOwnershipMap; default: OpenConnectorServiceOwnership }>;
  setOpenConnectorServiceOwnership(connectionId: string, service: string, ownership: OpenConnectorServiceOwnership, actor: ActorInfo): Promise<{ serviceOwnership: OpenConnectorServiceOwnershipMap; default: OpenConnectorServiceOwnership }>;
};

/** Normalized per-service ownership map from a broker gateway config; invalid entries are ignored. */
export function brokerServiceOwnershipMap(config: Record<string, unknown> | null | undefined): OpenConnectorServiceOwnershipMap {
  const raw = asOwnershipRecord(config?.brokerServiceOwnership);
  const map: OpenConnectorServiceOwnershipMap = {};
  for (const [service, value] of Object.entries(raw)) {
    if (OPEN_CONNECTOR_SERVICE_PATTERN.test(service) && isOwnershipValue(value)) map[service] = value;
  }
  return map;
}

function asOwnershipRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function isOwnershipValue(value: unknown): value is OpenConnectorServiceOwnership {
  return value === "per_user" || value === "shared" || value === "everyone";
}

/**
 * AMB-561: whether a service's broker accounts are private to the member who
 * binds them (`per_user`, the default). Any active member may bind those;
 * shared/everyone services stay with connection managers.
 */
export function brokerServiceIsPersonal(config: Record<string, unknown> | null | undefined, service: string): boolean {
  return (brokerServiceOwnershipMap(config)[service] ?? OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT) === "per_user";
}

/**
 * G2 visibility rule shared by the connect-dialog listing and the aggregator
 * catalog: under `per_user` (the default) an account is visible only to its
 * binder; unattributed pre-migration rows stay visible so existing company-
 * scope connections survive until the admin migrates them (R2).
 */
export function accountVisibleUnderOwnership(
  ownership: OpenConnectorServiceOwnershipMap,
  service: string | null,
  boundByUserId: string | null | undefined,
  viewerId: string | null,
): boolean {
  if (!viewerId || !service) return true;
  if ((ownership[service] ?? OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT) !== "per_user") return true;
  return !boundByUserId || boundByUserId === viewerId;
}

/** The broker REST API lives at the gateway origin; the MCP URL is `<origin>[/path]/mcp`. */
export function brokerRestBase(config: Record<string, unknown> | null | undefined): URL {
  const raw = typeof config?.url === "string" ? config.url.trim() : "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw unprocessable("The broker gateway URL is not valid. Reconnect the gateway.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw unprocessable("The broker gateway URL must be http(s). Reconnect the gateway.");
  }
  // Strip the MCP path (and any trailing slash) so /v1 resolves against the origin.
  let path = url.pathname.replace(/\/+$/, "");
  if (path.endsWith("/mcp")) path = path.slice(0, -4).replace(/\/+$/, "");
  return new URL(`${url.origin}${path}/`);
}

export function createOpenConnectorAccounts(
  db: Db,
  {
    audit,
    resolveCredentialHeaders,
    getConnectionRow,
    fetchImpl = fetch,
    brokerUserTokenValue,
    brokerUserTokenRejected,
    brokerLegacyUserToken,
  }: {
    audit: ToolAccessAudit;
    resolveCredentialHeaders: (connection: typeof toolConnections.$inferSelect, actor?: ActorInfo, options?: { forceRefresh?: boolean }) => Promise<Record<string, string>>;
    getConnectionRow: (idOrUid: string, companyId?: string) => Promise<typeof toolConnections.$inferSelect>;
    fetchImpl?: OpenConnectorFetcher;
    /** G4: resolve the acting user's per-user broker token (server-only value). */
    brokerUserTokenValue?: (companyId: string, userId: string) => Promise<string | null>;
    /**
     * AMB-561 self-heal: the broker answered 401 to this value. Returns true when it was the
     * user's stored member token and that enrollment was dropped, so the next value read re-mints.
     */
    brokerUserTokenRejected?: (companyId: string, userId: string, rejectedValue: string) => Promise<boolean>;
    /**
     * AMB-561: the user's pre-subject personal-scope token, kept only so accounts
     * bound there stay listed and disconnectable; retired once that scope is empty.
     */
    brokerLegacyUserToken?: {
      value: (companyId: string, userId: string) => Promise<string | null>;
      retire: (companyId: string, userId: string) => Promise<void>;
    };
  },
): OpenConnectorAccountsService {
  const pairings = new Map<string, PendingPairing>();

  function sweepPairings(nowMs: number) {
    for (const [id, pending] of pairings) {
      if (nowMs - pending.createdAt > PAIRING_TTL_MS) pairings.delete(id);
    }
  }

  function brokerConnectionRow(connection: typeof toolConnections.$inferSelect) {
    if (connection.transport !== "mcp_remote" || connection.config?.sourceTemplateKey !== "open-connector") {
      throw notFound("This connection is not an OpenConnector broker gateway");
    }
    return connection;
  }



  /**
   * G4 ownership-aware broker authorization (AMB-523 design §3.1). For a
   * service-scoped call on a per_user service (the default), a user actor uses
   * its own broker scope token and an agent actor must hold an active
   * agent_user_authorizations grant for the responsible user — the user's
   * token is then injected server-side and never exposed. Shared/everyone
   * services, listing calls without a service, and system/plugin actors keep
   * the stored company credential. Never falls back from a missing user token
   * to the company token: that would leak personal scope across users.
   */
  async function brokerHeaders(connection: typeof toolConnections.$inferSelect, actor: ActorInfo, service?: string | null): Promise<{ authorization: string; personal: boolean }> {
    const routed = service ? await routeBrokerAuthorization(connection, actor, service) : null;
    if (routed) return { authorization: routed, personal: true };
    return { authorization: await companyAuthorization(connection, actor), personal: false };
  }

  async function companyAuthorization(connection: typeof toolConnections.$inferSelect, actor: ActorInfo): Promise<string> {
    const headers = await resolveCredentialHeaders(connection, actor);
    const authorization = headers["authorization"] ?? headers["Authorization"];
    if (!authorization) {
      throw unprocessable("The broker gateway has no saved credential. Reconnect it to restore the runtime token.", {
        code: OPEN_CONNECTOR_BROKER_TOKEN_MISSING,
      });
    }
    return authorization;
  }

  async function routeBrokerAuthorization(
    connection: typeof toolConnections.$inferSelect,
    actor: ActorInfo,
    service: string,
  ): Promise<string | null> {
    const ownership = brokerServiceOwnershipMap(connection.config);
    if ((ownership[service] ?? OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT) !== "per_user") return null;
    // Without the wired routing capability (legacy callers/tests) the company
    // credential keeps serving personal services; production wiring always
    // provides it.
    if (!brokerUserTokenValue) return null;
    const userId = connectionActorUserId(actor);
    if (!userId) return null;
    if (actor.actorType === "agent") {
      if (!actor.actorId) throw forbidden("An agent identity is required for broker calls");
      const grant = await findActiveAgentUserAuthorization(db, {
        companyId: connection.companyId,
        agentId: actor.actorId,
        userId,
        service,
      });
      if (!grant) {
        throw forbidden("This agent is not authorized to act on behalf of the responsible user for this service", {
          code: "agent_user_authorization_missing",
        });
      }
    } else if (actor.actorType !== "user") {
      return null;
    }
    const token = await brokerUserTokenValue?.(connection.companyId, userId);
    if (!token) {
      throw unprocessable("Your OpenConnector broker enrollment is not active yet. Open the Apps directory to trigger enrollment, then retry.", {
        code: OPEN_CONNECTOR_BROKER_TOKEN_MISSING,
      });
    }
    return `Bearer ${token}`;
  }

  /**
   * The acting user's own broker token for reads (AMB-561): the broker returns
   * the company's shared accounts plus this user's private ones. Null for
   * non-user actors or before enrollment — callers then read with the company
   * token, which never sees any member's private accounts.
   */
  async function viewerAuthorization(connection: typeof toolConnections.$inferSelect, actor: ActorInfo): Promise<string | null> {
    if (actor.actorType !== "user" || !actor.actorId || !brokerUserTokenValue) return null;
    const token = await brokerUserTokenValue(connection.companyId, actor.actorId).catch(() => null);
    return token ? `Bearer ${token}` : null;
  }

  async function legacyAuthorization(connection: typeof toolConnections.$inferSelect, actor: ActorInfo): Promise<string | null> {
    if (actor.actorType !== "user" || !actor.actorId || !brokerLegacyUserToken) return null;
    const token = await brokerLegacyUserToken.value(connection.companyId, actor.actorId).catch(() => null);
    return token ? `Bearer ${token}` : null;
  }

  /**
   * Call the broker REST API and unwrap `{ success, data }`. Failures surface status + code + message.
   * `authorization` overrides routing (an explicit token for reads). `privateWhenPersonal` marks a
   * connect made with the member's own token `visibility: "private"`, so the broker keeps it to them.
   */
  async function brokerRequest<T>(
    connection: typeof toolConnections.$inferSelect,
    actor: ActorInfo,
    path: string,
    init: { method?: string; body?: unknown; authorization?: string; privateWhenPersonal?: boolean } = {},
    service?: string,
  ): Promise<T> {
    const base = brokerRestBase(connection.config ?? {});
    const routed = init.authorization
      ? { authorization: init.authorization, personal: false }
      : await brokerHeaders(connection, actor, service);
    const authorization = routed.authorization;
    const body = routed.personal && init.privateWhenPersonal && init.body && typeof init.body === "object"
      ? { ...(init.body as Record<string, unknown>), visibility: "private" }
      : init.body;
    const send = async (auth: string): Promise<Response> => {
      try {
        return await fetchImpl(new URL(path, base), {
          method: init.method ?? "GET",
          headers: { authorization: auth, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(BROKER_TIMEOUT_MS),
        });
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw unprocessable("The broker gateway is unreachable. Check its health and try again.", {
          code: "open_connector_broker_unreachable",
        });
      }
    };
    let response = await send(authorization);
    // Self-heal (AMB-561): a member token revoked on the broker answers 401 forever.
    // When the rejected value is the user's stored member token, drop that enrollment,
    // mint a fresh token, and retry once with it.
    const memberUserId = connectionActorUserId(actor);
    if (response.status === 401 && memberUserId && brokerUserTokenRejected && brokerUserTokenValue) {
      const rejected = authorization.replace(/^Bearer\s+/i, "");
      if (await brokerUserTokenRejected(connection.companyId, memberUserId, rejected).catch(() => false)) {
        const fresh = await brokerUserTokenValue(connection.companyId, memberUserId).catch(() => null);
        if (fresh && fresh !== rejected) {
          await response.body?.cancel().catch(() => undefined);
          response = await send(`Bearer ${fresh}`);
        }
      }
    }
    const payload = (await response.json().catch(() => null)) as { success?: boolean; data?: T; errorCode?: string; message?: string; status?: number } | null;
    if (!response.ok || !payload || payload.success === false) {
      const status = typeof payload?.status === "number" ? payload.status : response.status;
      const code = payload?.errorCode ?? "open_connector_broker_error";
      const message = payload?.message ?? `The broker rejected this request (HTTP ${response.status}).`;
      throw new HttpError(status, message, { code });
    }
    return (payload.data ?? null) as T;
  }

  /**
   * Try member tokens before the company token. A 404 means another token's scope or subject owns the row;
   * a 401/403 means this broker keeps the route administrator-only for member tokens. Either way the next
   * attempt runs; the last attempt's failure is final.
   */
  async function firstFound<T>(attempts: Array<() => Promise<T>>): Promise<T> {
    for (const [index, attempt] of attempts.entries()) {
      try {
        return await attempt();
      } catch (error) {
        const last = index === attempts.length - 1;
        if (last || !(error instanceof HttpError) || ![401, 403, 404].includes(error.status)) throw error;
      }
    }
    throw notFound("Unknown broker account");
  }

  function assertService(service: string) {
    if (!OPEN_CONNECTOR_SERVICE_PATTERN.test(service)) throw notFound("Unknown broker service");
  }

  /**
   * Record who bound a broker account (G3), resolved at the connect closure. Attribution is
   * best-effort: the bind itself already succeeded and is audited, so a failed write never
   * fails the connect — the account just stays without a recorded binder.
   */
  async function recordBrokerAccountBind(
    connection: typeof toolConnections.$inferSelect,
    service: string,
    accountKey: string | null,
    actor: ActorInfo,
  ): Promise<void> {
    if (!accountKey) return;
    const userId = connectionActorUserId(actor);
    try {
      const [binder] = userId
        ? await db.select({ name: authUsers.name }).from(authUsers).where(eq(authUsers.id, userId)).limit(1)
        : [];
      await db.insert(toolConnectionAccountBinds).values({
        companyId: connection.companyId,
        connectionId: connection.id,
        service,
        accountKey,
        boundByUserId: userId,
        boundByLabel: binder?.name ?? null,
        boundAt: new Date(),
      }).onConflictDoUpdate({
        target: [toolConnectionAccountBinds.companyId, toolConnectionAccountBinds.connectionId, toolConnectionAccountBinds.service, toolConnectionAccountBinds.accountKey],
        set: { boundByUserId: userId, boundByLabel: binder?.name ?? null, boundAt: new Date() },
      });
    } catch {
      // Attribution is non-critical; never fail the completed bind.
    }
  }

  async function connectCustomCredential(
    connection: typeof toolConnections.$inferSelect,
    service: string,
    input: OpenConnectorCustomCredentialInput,
    actor: ActorInfo,
  ): Promise<OpenConnectorManagedConnection> {
    const connected = await brokerRequest<OpenConnectorManagedConnection>(
      connection,
      actor,
      `/v1/connections/${service}/connect/custom-credential`,
      { method: "POST", body: { values: input.values, ...(input.comment ? { comment: input.comment } : {}) }, privateWhenPersonal: true },
      service,
    );
    await recordBrokerAccountBind(connection, service, brokerAccountKey(connected, service), actor);
    await audit({ companyId: connection.companyId, connectionId: connection.id, action: "tool_connection.broker_custom_credential_connect", outcome: "success", actor, details: { service } });
    return connected;
  }

  /**
   * Accounts a member bound in their pre-AMB-561 personal scope, read with the
   * legacy token. An empty scope retires that token for good.
   */
  async function legacyConnections(connection: typeof toolConnections.$inferSelect, actor: ActorInfo): Promise<OpenConnectorManagedConnection[]> {
    const legacy = await legacyAuthorization(connection, actor);
    if (!legacy) return [];
    try {
      const rows = await brokerRequest<OpenConnectorManagedConnection[]>(connection, actor, "/v1/connections", { authorization: legacy });
      if (Array.isArray(rows) && rows.length) return rows;
      await brokerLegacyUserToken?.retire(connection.companyId, actor.actorId!);
    } catch {
      // The legacy scope is a best-effort read; never fail the member's listing on it.
    }
    return [];
  }

  return {
    async resolveOpenConnectorBroker(companyId, actor) {
      const rows = await db
        .select()
        .from(toolConnections)
        .where(and(eq(toolConnections.companyId, companyId), eq(toolConnections.transport, "mcp_remote")))
        .orderBy(desc(toolConnections.createdAt))
        .limit(200);
      const broker = rows
        .filter((row) => row.config?.sourceTemplateKey === "open-connector")
        .sort((a, b) => {
          const rank = (row: typeof toolConnections.$inferSelect) => (row.status === "active" && row.enabled ? 0 : row.status === "draft" ? 1 : 2);
          return rank(a) - rank(b);
        })[0];
      if (!broker) return null;
      const url = brokerRestBase(broker.config ?? {}).origin;
      void actor;
      return { connectionId: broker.id, name: broker.name, status: broker.status, enabled: broker.enabled, url };
    },

    async openConnectorProviderSetup(connectionId, service, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const setup = await brokerRequest<OpenConnectorProviderSetup>(connection, actor, `/v1/providers/${service}/setup`, {}, service);
      if (!setup || typeof setup.service !== "string") throw unprocessable("The broker returned no setup definition for this service.");
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_provider_setup", outcome: "success", actor, details: { service } });
      return setup;
    },

    async openConnectorConnections(connectionId, actor) {
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      // AMB-561: a member reads with their own token (shared + their private accounts);
      // anyone else reads with the company token (shared accounts only).
      const viewer = await viewerAuthorization(connection, actor);
      const current = await brokerRequest<OpenConnectorManagedConnection[]>(connection, actor, "/v1/connections", viewer ? { authorization: viewer } : {});
      const list = [...(Array.isArray(current) ? current : []), ...await legacyConnections(connection, actor)];
      if (!list.length) return [];
      // Enrich each account with the Pilibala-side binder (G3/G9); accounts bound outside
      // Pilibala or before attribution existed stay null (company connections).
      const binds = await db
        .select({ accountKey: toolConnectionAccountBinds.accountKey, boundByUserId: toolConnectionAccountBinds.boundByUserId })
        .from(toolConnectionAccountBinds)
        .where(and(eq(toolConnectionAccountBinds.companyId, connection.companyId), eq(toolConnectionAccountBinds.connectionId, connection.id)));
      const binderByKey = new Map(binds.map((bind) => [bind.accountKey, bind.boundByUserId]));
      const ownership = brokerServiceOwnershipMap(connection.config);
      const viewerId = connectionActorUserId(actor);
      return list.flatMap((row) => {
        const key = typeof row.id === "string" && row.id ? row.id
          : typeof row.connectionName === "string" ? row.connectionName : null;
        const boundByUserId = (key && binderByKey.get(key)) || null;
        const service = typeof row.service === "string" && OPEN_CONNECTOR_SERVICE_PATTERN.test(row.service) ? row.service : null;
        if (!accountVisibleUnderOwnership(ownership, service, boundByUserId, viewerId)) return [];
        return [{ ...row, boundByUserId }];
      });
    },

    async startOpenConnectorOAuth(connectionId, service, input, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const started = await brokerRequest<{ authorizationUrl?: string; connectionRequestId?: string; expiresAt?: string }>(
        connection,
        actor,
        `/v1/connections/${service}/connect`,
        { method: "POST", body: { ...(input.authorizationOptionIds?.length ? { authorizationOptionIds: input.authorizationOptionIds } : {}) }, privateWhenPersonal: true },
        service,
      );
      if (typeof started?.authorizationUrl !== "string" || typeof started?.connectionRequestId !== "string") {
        throw unprocessable("The broker did not return an authorization link for this service.");
      }
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_oauth_start", outcome: "success", actor, details: { service } });
      return { authorizationUrl: started.authorizationUrl, connectionRequestId: started.connectionRequestId, expiresAt: started.expiresAt ?? "" };
    },

    async openConnectorConnectionRequest(connectionId, requestId, actor) {
      if (!/^[A-Za-z0-9-]{8,128}$/.test(requestId)) throw badRequest("Invalid connection request id");
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      // A member's request is owned by their subject (AMB-561); a shared-service
      // request was started with the company token.
      const viewer = await viewerAuthorization(connection, actor);
      const request = await firstFound<OpenConnectorConnectionRequest>([
        ...(viewer ? [() => brokerRequest<OpenConnectorConnectionRequest>(connection, actor, `/v1/connection-requests/${requestId}`, { authorization: viewer })] : []),
        () => brokerRequest<OpenConnectorConnectionRequest>(connection, actor, `/v1/connection-requests/${requestId}`),
      ]);
      if (!request || typeof request.status !== "string") throw unprocessable("The broker returned no connection request.");
      // The polling user closes the OAuth bind (G3); the appId is the new managed connection's id.
      if (request.status === "connected") await recordBrokerAccountBind(connection, request.service, request.appId, actor);
      return request;
    },

    async connectOpenConnectorApiKey(connectionId, service, input, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const connected = await brokerRequest<OpenConnectorManagedConnection>(
        connection,
        actor,
        `/v1/connections/${service}/connect/api-key`,
        { method: "POST", body: { apiKey: input.apiKey, ...(input.extra ? { extra: input.extra } : {}), ...(input.comment ? { comment: input.comment } : {}) }, privateWhenPersonal: true },
        service,
      );
      await recordBrokerAccountBind(connection, service, brokerAccountKey(connected, service), actor);
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_api_key_connect", outcome: "success", actor, details: { service } });
      return connected;
    },

    async connectOpenConnectorCustomCredential(connectionId, service, input, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      return connectCustomCredential(connection, service, input, actor);
    },

    async openConnectorServiceOwnership(connectionId, actor) {
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      void actor;
      return { serviceOwnership: brokerServiceOwnershipMap(connection.config), default: OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT };
    },

    async setOpenConnectorServiceOwnership(connectionId, service, ownership, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const map = brokerServiceOwnershipMap(connection.config);
      const previous = map[service] ?? OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT;
      map[service] = ownership;
      await db.update(toolConnections).set({ config: { ...connection.config, brokerServiceOwnership: map }, updatedAt: new Date() })
        .where(and(eq(toolConnections.companyId, connection.companyId), eq(toolConnections.id, connection.id)));
      // Broker scopes are fixed (reconnect keeps scope): the marking governs visibility
      // and where future binds land — it never moves an existing connection (R2).
      await audit({ companyId: connection.companyId, connectionId: connection.id, action: "tool_connection.broker_service_ownership_set", outcome: "success", actor,
        details: { service, from: previous, to: ownership } });
      return { serviceOwnership: map, default: OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT };
    },

    async disconnectOpenConnector(connectionId, appId, actor, { isAdmin = false } = {}) {
      if (!BROKER_APP_ID_PATTERN.test(appId)) throw notFound("Unknown broker account");
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const [bind] = await db
        .select({ boundByUserId: toolConnectionAccountBinds.boundByUserId })
        .from(toolConnectionAccountBinds)
        .where(and(
          eq(toolConnectionAccountBinds.companyId, connection.companyId),
          eq(toolConnectionAccountBinds.connectionId, connection.id),
          eq(toolConnectionAccountBinds.accountKey, appId),
        ))
        .limit(1);
      const binder = bind?.boundByUserId ?? null;
      const actorUser = connectionActorUserId(actor);
      if (binder !== actorUser && !isAdmin) {
        throw forbidden("Only the member who connected this account or an admin can disconnect it");
      }
      // A private account is reachable only through its member's token, an account
      // bound before AMB-561 only through the legacy personal-scope token.
      const path = `/v1/connections/by-id/${encodeURIComponent(appId)}`;
      const [viewer, legacy] = await Promise.all([viewerAuthorization(connection, actor), legacyAuthorization(connection, actor)]);
      const result = await firstFound<OpenConnectorManagedConnection>([
        ...[viewer, legacy].filter((authorization): authorization is string => Boolean(authorization))
          .map((authorization) => () => brokerRequest<OpenConnectorManagedConnection>(connection, actor, path, { method: "DELETE", authorization })),
        () => brokerRequest<OpenConnectorManagedConnection>(connection, actor, path, { method: "DELETE" }),
      ]);
      await db.delete(toolConnectionAccountBinds).where(and(
        eq(toolConnectionAccountBinds.companyId, connection.companyId),
        eq(toolConnectionAccountBinds.connectionId, connection.id),
        eq(toolConnectionAccountBinds.accountKey, appId),
      ));
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_disconnect", outcome: "success", actor, details: { appId, ...(binder ? { binderUserId: binder } : {}) } });
      return result;
    },

    async startWeixinBotPairing(connectionId, actor) {
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      sweepPairings(Date.now());
      // Tencent's official iLink bot pairing entry point (same contract as the upstream example script).
      let qr: { qrcode?: string; qrcode_img_content?: string };
      try {
        const response = await fetchImpl(new URL("/ilink/bot/get_bot_qrcode?bot_type=3", WEIXIN_ILINK_BASE), {
          method: "POST",
          headers: {
            "iLink-App-Id": "bot",
            "iLink-App-ClientVersion": "65536",
            "AuthorizationType": "ilink_bot_token",
            "content-type": "application/json",
          },
          body: JSON.stringify({ local_token_list: [] }),
          signal: AbortSignal.timeout(BROKER_TIMEOUT_MS),
        });
        qr = (await response.json().catch(() => ({}))) as { qrcode?: string; qrcode_img_content?: string };
        if (!response.ok || typeof qr?.qrcode !== "string" || typeof qr?.qrcode_img_content !== "string") {
          throw new Error(`HTTP ${response.status}`);
        }
      } catch {
        throw unprocessable("Weixin's pairing service is unreachable. Try again shortly.");
      }
      const pairingId = crypto.randomUUID();
      pairings.set(pairingId, {
        companyId: connection.companyId,
        connectionId,
        qrcode: qr.qrcode!,
        qrContent: qr.qrcode_img_content!,
        pollingBase: WEIXIN_ILINK_BASE,
        createdAt: Date.now(),
      });
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_weixin_pairing_start", outcome: "success", actor, details: {} });
      return { status: "wait", pairingId, qrContent: qr.qrcode_img_content };
    },

    async weixinBotPairingStatus(connectionId, pairingId, verifyCode, actor) {
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      sweepPairings(Date.now());
      const pending = pairings.get(pairingId);
      if (!pending || pending.companyId !== connection.companyId || pending.connectionId !== connectionId) {
        throw notFound("This pairing session expired. Start a new QR pairing.");
      }
      if (verifyCode !== undefined) {
        if (!/^[\x21-\x7e]{1,32}$/.test(verifyCode)) throw badRequest("Invalid verification code");
        pending.verifyCode = verifyCode;
      }
      let result: { status?: string; bot_token?: string; ilink_bot_id?: string; baseurl?: string; redirect_host?: string };
      try {
        const url = new URL("/ilink/bot/get_qrcode_status", pending.pollingBase);
        url.searchParams.set("qrcode", pending.qrcode);
        if (pending.verifyCode) url.searchParams.set("verify_code", pending.verifyCode);
        const response = await fetchImpl(url, {
          headers: { "iLink-App-Id": "bot", "iLink-App-ClientVersion": "65536" },
          signal: AbortSignal.timeout(BROKER_TIMEOUT_MS),
        });
        result = (await response.json().catch(() => ({}))) as typeof result;
      } catch {
        // The upstream script treats polling timeouts as "still waiting".
        return { status: "wait", pairingId };
      }
      switch (result?.status) {
        case "wait":
          return { status: "wait", pairingId, qrContent: pending.qrContent };
        case "scaned":
          pending.verifyCode = undefined;
          return { status: "scanned", pairingId };
        case "need_verifycode":
          return { status: "need_verifycode", pairingId, message: "Enter the verification code shown in Weixin." };
        case "scaned_but_redirect": {
          let host = "";
          try {
            host = result.redirect_host ? new URL(`https://${result.redirect_host}`).hostname : "";
          } catch {
            host = "";
          }
          if (!host || !(host === "weixin.qq.com" || host.endsWith(".weixin.qq.com"))) {
            pairings.delete(pairingId);
            return { status: "error", pairingId, message: "Weixin requested an unexpected pairing redirect. Start over." };
          }
          pending.pollingBase = `https://${host}`;
          return { status: "scanned", pairingId };
        }
        case "expired":
          pairings.delete(pairingId);
          return { status: "expired", pairingId, message: "The QR code expired. Start a new pairing." };
        case "verify_code_blocked":
          pairings.delete(pairingId);
          return { status: "blocked", pairingId, message: "Verification was blocked after too many attempts. Try again later." };
        case "binded_redirect":
          pairings.delete(pairingId);
          return { status: "already_paired", pairingId, message: "This WeChat account is already paired with another client." };
        case "confirmed": {
          pairings.delete(pairingId);
          if (typeof result.bot_token !== "string" || typeof result.ilink_bot_id !== "string") {
            return { status: "error", pairingId, message: "Weixin confirmed the pairing without returning a bot token." };
          }
          // The paired token goes straight to the broker; it is never returned to the browser.
          try {
            await connectCustomCredential(connection, "weixin_bot", { values: { botToken: result.bot_token, accountId: result.ilink_bot_id } }, actor);
          } catch (error) {
            return {
              status: "error",
              pairingId,
              accountId: result.ilink_bot_id,
              message: error instanceof HttpError ? error.message : "The broker rejected the paired credential. Paste it manually instead.",
            };
          }
          await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_weixin_pairing_confirmed", outcome: "success", actor, details: { service: "weixin_bot" } });
          return { status: "confirmed", pairingId, accountId: result.ilink_bot_id };
        }
        default:
          pairings.delete(pairingId);
          throw conflict("Weixin returned an unknown pairing state. Start over.");
      }
    },
  };
}
