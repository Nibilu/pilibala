import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@pilibalaai/db";
import { toolConnections } from "@pilibalaai/db";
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
} from "@pilibalaai/shared";
import { badRequest, conflict, forbidden, HttpError, notFound, unprocessable } from "../../../errors.js";
import { connectionActorUserId } from "../actor.js";
import type { ActorInfo } from "../types.js";
import type { ToolAccessAudit } from "../audit.js";

const BROKER_TIMEOUT_MS = 30_000;
const PAIRING_TTL_MS = 15 * 60_000;
/** Tencent's iLink pairing entry points; the redirect host is validated like the upstream example script. */
const WEIXIN_ILINK_BASE = "https://ilinkai.weixin.qq.com";

export type OpenConnectorFetcher = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** Broker appId as stored in `GET /v1/connections[].id` (opaque local identifier). */
const BROKER_APP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,200}$/;

/** Who bound a broker account through Pilibala, recorded on the gateway connection's config. */
export interface OpenConnectorBindingRecord {
  userId: string;
  boundAt: string;
}

interface PendingPairing {
  companyId: string;
  connectionId: string;
  qrcode: string;
  qrContent: string;
  pollingBase: string;
  verifyCode?: string;
  createdAt: number;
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
};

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
  }: {
    audit: ToolAccessAudit;
    resolveCredentialHeaders: (connection: typeof toolConnections.$inferSelect, actor?: ActorInfo, options?: { forceRefresh?: boolean }) => Promise<Record<string, string>>;
    getConnectionRow: (idOrUid: string, companyId?: string) => Promise<typeof toolConnections.$inferSelect>;
    fetchImpl?: OpenConnectorFetcher;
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

  async function brokerHeaders(connection: typeof toolConnections.$inferSelect, actor: ActorInfo): Promise<string> {
    const headers = await resolveCredentialHeaders(connection, actor);
    const authorization = headers["authorization"] ?? headers["Authorization"];
    if (!authorization) {
      throw unprocessable("The broker gateway has no saved credential. Reconnect it to restore the runtime token.", {
        code: OPEN_CONNECTOR_BROKER_TOKEN_MISSING,
      });
    }
    return authorization;
  }

  /** Call the broker REST API and unwrap `{ success, data }`. Failures surface status + code + message. */
  async function brokerRequest<T>(
    connection: typeof toolConnections.$inferSelect,
    actor: ActorInfo,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const base = brokerRestBase(connection.config ?? {});
    const authorization = await brokerHeaders(connection, actor);
    let response: Response;
    try {
      response = await fetchImpl(new URL(path, base), {
        method: init.method ?? "GET",
        headers: { authorization, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        signal: AbortSignal.timeout(BROKER_TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw unprocessable("The broker gateway is unreachable. Check its health and try again.", {
        code: "open_connector_broker_unreachable",
      });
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

  function assertService(service: string) {
    if (!OPEN_CONNECTOR_SERVICE_PATTERN.test(service)) throw notFound("Unknown broker service");
  }

  function bindingsOf(connection: typeof toolConnections.$inferSelect): Record<string, OpenConnectorBindingRecord> {
    const raw = connection.config?.brokerBindings;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const bindings: Record<string, OpenConnectorBindingRecord> = {};
    for (const [appId, value] of Object.entries(raw as Record<string, unknown>)) {
      if (value && typeof value === "object" && !Array.isArray(value)
        && typeof (value as Record<string, unknown>).userId === "string") {
        bindings[appId] = { userId: (value as Record<string, unknown>).userId as string, boundAt: String((value as Record<string, unknown>).boundAt ?? "") };
      }
    }
    return bindings;
  }

  /** Persist one binding attribution on the gateway config (idempotent; first binder wins). */
  async function recordBinding(
    connection: typeof toolConnections.$inferSelect,
    appId: string,
    actor: ActorInfo,
  ): Promise<void> {
    if (!BROKER_APP_ID_PATTERN.test(appId)) return;
    const userId = connectionActorUserId(actor);
    if (!userId) return; // Agents bind on behalf of their responsible user only when it resolves; skip otherwise.
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(toolConnections).where(eq(toolConnections.id, connection.id)).for("update");
      if (!row) return;
      const bindings = bindingsOf(row);
      if (bindings[appId]?.userId) return;
      const config = { ...row.config, brokerBindings: { ...bindings, [appId]: { userId, boundAt: new Date().toISOString() } } };
      await tx.update(toolConnections).set({ config, transportConfig: config, updatedAt: new Date() }).where(eq(toolConnections.id, row.id));
    });
  }

  async function clearBinding(connectionId: string, appId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(toolConnections).where(eq(toolConnections.id, connectionId)).for("update");
      if (!row) return;
      const bindings = bindingsOf(row);
      if (!bindings[appId]) return;
      const { [appId]: _removed, ...rest } = bindings;
      const config = { ...row.config, brokerBindings: rest };
      await tx.update(toolConnections).set({ config, transportConfig: config, updatedAt: new Date() }).where(eq(toolConnections.id, row.id));
    });
  }

  function connectedAppId(connected: OpenConnectorManagedConnection | null | undefined): string | null {
    if (!connected) return null;
    if (typeof connected.id === "string" && BROKER_APP_ID_PATTERN.test(connected.id)) return connected.id;
    if (typeof connected.connectionName === "string" && BROKER_APP_ID_PATTERN.test(connected.connectionName)) return connected.connectionName;
    return null;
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
      { method: "POST", body: { values: input.values, ...(input.comment ? { comment: input.comment } : {}) } },
    );
    const appId = connectedAppId(connected);
    if (appId) await recordBinding(connection, appId, actor);
    await audit({ companyId: connection.companyId, connectionId: connection.id, action: "tool_connection.broker_custom_credential_connect", outcome: "success", actor, details: { service } });
    return connected;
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
      const setup = await brokerRequest<OpenConnectorProviderSetup>(connection, actor, `/v1/providers/${service}/setup`);
      if (!setup || typeof setup.service !== "string") throw unprocessable("The broker returned no setup definition for this service.");
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_provider_setup", outcome: "success", actor, details: { service } });
      return setup;
    },

    async openConnectorConnections(connectionId, actor) {
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const list = await brokerRequest<OpenConnectorManagedConnection[]>(connection, actor, "/v1/connections");
      const bindings = bindingsOf(connection);
      return Array.isArray(list) ? list.map(row => {
        const binding = typeof row.id === "string" ? bindings[row.id]
          : typeof row.connectionName === "string" ? bindings[row.connectionName] : undefined;
        return { ...row, boundByUserId: binding?.userId ?? null };
      }) : [];
    },

    async startOpenConnectorOAuth(connectionId, service, input, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const started = await brokerRequest<{ authorizationUrl?: string; connectionRequestId?: string; expiresAt?: string }>(
        connection,
        actor,
        `/v1/connections/${service}/connect`,
        { method: "POST", body: { ...(input.authorizationOptionIds?.length ? { authorizationOptionIds: input.authorizationOptionIds } : {}) } },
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
      const request = await brokerRequest<OpenConnectorConnectionRequest>(connection, actor, `/v1/connection-requests/${requestId}`);
      if (!request || typeof request.status !== "string") throw unprocessable("The broker returned no connection request.");
      // OAuth completion lands here first: attribute the broker account to the authorizing user.
      if (request.status === "connected" && typeof request.appId === "string" && request.appId) {
        await recordBinding(connection, request.appId, actor);
      }
      return request;
    },

    async disconnectOpenConnector(connectionId, appId, actor, { isAdmin = false } = {}) {
      if (!BROKER_APP_ID_PATTERN.test(appId)) throw notFound("Unknown broker account");
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const binder = bindingsOf(connection)[appId]?.userId;
      const actorUser = connectionActorUserId(actor);
      if (binder !== actorUser && !isAdmin) {
        throw forbidden("Only the member who connected this account or an admin can disconnect it");
      }
      const result = await brokerRequest<OpenConnectorManagedConnection>(
        connection,
        actor,
        `/v1/connections/by-id/${encodeURIComponent(appId)}`,
        { method: "DELETE" },
      );
      await clearBinding(connection.id, appId);
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_disconnect", outcome: "success", actor, details: { appId, ...(binder ? { binderUserId: binder } : {}) } });
      return result;
    },

    async connectOpenConnectorApiKey(connectionId, service, input, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      const connected = await brokerRequest<OpenConnectorManagedConnection>(
        connection,
        actor,
        `/v1/connections/${service}/connect/api-key`,
        { method: "POST", body: { apiKey: input.apiKey, ...(input.extra ? { extra: input.extra } : {}), ...(input.comment ? { comment: input.comment } : {}) } },
      );
      const appId = connectedAppId(connected);
      if (appId) await recordBinding(connection, appId, actor);
      await audit({ companyId: connection.companyId, connectionId, action: "tool_connection.broker_api_key_connect", outcome: "success", actor, details: { service } });
      return connected;
    },

    async connectOpenConnectorCustomCredential(connectionId, service, input, actor) {
      assertService(service);
      const connection = brokerConnectionRow(await getConnectionRow(connectionId));
      return connectCustomCredential(connection, service, input, actor);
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
