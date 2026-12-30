import { describe, expect, it, vi } from "vitest";
import { toolConnections } from "@pilibalaai/db";
import { OPEN_CONNECTOR_BROKER_TOKEN_MISSING } from "@pilibalaai/shared";
import { HttpError } from "../../../errors.js";
import {
  accountVisibleUnderOwnership,
  brokerAccountKey,
  brokerRestBase,
  createOpenConnectorAccounts,
  type OpenConnectorFetcher,
} from "./open-connector-accounts.js";

type ToolConnectionRow = typeof toolConnections.$inferSelect;

function brokerRow(overrides: Partial<Record<string, unknown>> = {}): ToolConnectionRow {
  return {
    id: "gw-1",
    companyId: "co-1",
    name: "OpenConnector Broker",
    transport: "mcp_remote",
    status: "active",
    enabled: true,
    config: { sourceTemplateKey: "open-connector", url: "https://broker.example/mcp" },
    ...overrides,
  } as unknown as ToolConnectionRow;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Stub fetch that dispatches on URL so broker calls and iLink pairing calls share one stub. */
function stubFetch(handler: (url: URL, init?: RequestInit) => Response | Promise<Response>): OpenConnectorFetcher & { calls: { url: URL; init?: RequestInit }[] } {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fetchImpl = ((input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    return Promise.resolve(handler(url, init)).then((response) => response ?? jsonResponse({ success: true, data: null }));
  }) as OpenConnectorFetcher & { calls: typeof calls };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function buildService(overrides: {
  row?: ToolConnectionRow | null;
  headers?: Record<string, string> | null;
  fetchImpl?: OpenConnectorFetcher;
  audit?: ReturnType<(typeof import("../audit.js"))["createToolAccessAudit"]>;
  /** Binder display name the stubbed user lookup returns; null simulates an unknown user. */
  binderName?: string | null;
  /** When set, the stubbed bind write rejects (attribution failures must not fail connects). */
  failBindWrite?: boolean;
  /** Rows the stubbed tool_connection_account_binds table starts with. */
  bindRows?: { accountKey: string; boundByUserId: string | null }[];
  /** G4: when set, the stubbed agent_user_authorizations lookup returns these rows. */
  authzRows?: { status: string; services: string[] | null }[];
  /** G4: when set, wires the per-user broker token routing capability. */
  brokerUserTokenValue?: (companyId: string, userId: string) => Promise<string | null>;
  /** AMB-561: wires the rejected-member-token self-heal. */
  brokerUserTokenRejected?: (companyId: string, userId: string, rejectedValue: string) => Promise<boolean>;
  /** AMB-561: wires the legacy personal-scope token capability. */
  brokerLegacyUserToken?: {
    value: (companyId: string, userId: string) => Promise<string | null>;
    retire: (companyId: string, userId: string) => Promise<void>;
  };
} = {}) {
  const row = overrides.row === null ? null : overrides.row ?? brokerRow();
  const headers = overrides.headers === null ? {} : overrides.headers ?? { authorization: "Bearer broker-token" };
  const audits: { action: string; details: unknown; outcome: string }[] = [];
  const audit = overrides.audit ?? (async (entry: { action: string; details?: unknown; outcome?: string }) => {
    audits.push({ action: entry.action, details: entry.details, outcome: entry.outcome ?? "success" });
  });
  const binderName = overrides.binderName === undefined ? "Very" : overrides.binderName;
  const bindRows = overrides.bindRows ?? [];
  const bindWrites: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  // Serves both the binder user lookup (fields.name) and the bind-row reads of the
  // enrichment/disconnect paths (fields.boundByUserId). Rows recorded through insert
  // become visible to later reads, like the real table would; delete clears them.
  const db = {
    select: (fields?: Record<string, unknown>) => ({
      from: () => ({
        where: () => {
          // The agent-authorization lookup selects without field projection;
          // every other no-field select in these paths is unrelated to it.
          const result = fields && "boundByUserId" in fields ? [...bindRows]
            : !fields && overrides.authzRows ? overrides.authzRows.map((authz) => ({ companyId: "co-1", agentId: "agent-1", userId: "user-1", ...authz }))
            : binderName ? [{ name: binderName }] : [];
          return Object.assign(Promise.resolve(result), { limit: async () => result });
        },
      }),
    }),
    insert: () => ({ values: (values: Record<string, unknown>) => ({ onConflictDoUpdate: async () => {
      if (overrides.failBindWrite) throw new Error("bind write failed");
      bindWrites.push(values);
      bindRows.push({ accountKey: String(values.accountKey), boundByUserId: (values.boundByUserId as string | null) ?? null });
      return [];
    } }) }),
    delete: () => ({ where: async () => { bindRows.length = 0; return []; } }),
    update: () => ({ set: (values: Record<string, unknown>) => ({ where: async () => {
      updates.push(values);
      if (row && values.config && typeof values.config === "object") row.config = values.config as Record<string, unknown>;
      return [];
    } }) }),
  };
  const service = createOpenConnectorAccounts(db as never, {
    audit: audit as never,
    resolveCredentialHeaders: async () => headers,
    getConnectionRow: async (id: string) => {
      if (!row || row.id !== id) throw new HttpError(404, "Connection not found");
      return row;
    },
    fetchImpl: overrides.fetchImpl,
    brokerUserTokenValue: overrides.brokerUserTokenValue,
    brokerUserTokenRejected: overrides.brokerUserTokenRejected,
    brokerLegacyUserToken: overrides.brokerLegacyUserToken,
  });
  return { service, audits, bindWrites, bindRows, updates };
}

const actor = { actorType: "user" as const, actorId: "user-1" };

describe("brokerRestBase", () => {
  it("derives the REST origin from the MCP URL, with or without a path", () => {
    expect(brokerRestBase({ url: "https://broker.example/mcp" }).origin).toBe("https://broker.example");
    expect(brokerRestBase({ url: "https://broker.example/clip/mcp" }).origin).toBe("https://broker.example");
    expect(brokerRestBase({ url: "https://broker.example" }).origin).toBe("https://broker.example");
  });

  it("rejects a gateway without a usable URL", () => {
    expect(() => brokerRestBase(null)).toThrow(HttpError);
    expect(() => brokerRestBase({ url: "not-a-url" })).toThrow(HttpError);
    expect(() => brokerRestBase({ url: "ftp://broker.example" })).toThrow(HttpError);
  });
});

describe("open-connector provider setup discovery", () => {
  it("proxies GET /v1/providers/:service/setup with the gateway's saved credential", async () => {
    const fetchImpl = stubFetch((url) => {
      expect(url.pathname).toBe("/v1/providers/github/setup");
      return jsonResponse({ success: true, data: { service: "github", auth: [{ type: "oauth2", clientFields: [], scopes: ["repo"], supportsScopeSelection: false }] } });
    });
    const { service, audits } = buildService({ fetchImpl });
    const setup = await service.openConnectorProviderSetup("gw-1", "github", actor);
    expect(setup.service).toBe("github");
    expect(fetchImpl.calls[0]!.init?.headers).toMatchObject({ authorization: "Bearer broker-token" });
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_provider_setup"]);
  });

  it("fails closed when the gateway has no saved credential", async () => {
    const { service } = buildService({ headers: null });
    await expect(service.openConnectorProviderSetup("gw-1", "github", actor)).rejects.toMatchObject({
      status: 422,
      details: { code: OPEN_CONNECTOR_BROKER_TOKEN_MISSING },
    });
  });

  it("propagates the broker's status, code and message", async () => {
    const fetchImpl = stubFetch(() => jsonResponse({ success: false, status: 401, errorCode: "broker_token_invalid", message: "token rejected" }, 401));
    const { service } = buildService({ fetchImpl });
    await expect(service.openConnectorProviderSetup("gw-1", "github", actor)).rejects.toMatchObject({
      status: 401,
      message: "token rejected",
      details: { code: "broker_token_invalid" },
    });
  });

  it("rejects unknown service slugs before any network call", async () => {
    const fetchImpl = stubFetch(() => jsonResponse({ success: true, data: {} }));
    const { service } = buildService({ fetchImpl });
    await expect(service.openConnectorProviderSetup("gw-1", "../etc", actor)).rejects.toMatchObject({ status: 404 });
    await expect(service.startOpenConnectorOAuth("gw-1", "../etc", {}, actor)).rejects.toMatchObject({ status: 404 });
  });

  it("refuses connections that are not OpenConnector broker gateways", async () => {
    const { service } = buildService({ row: brokerRow({ config: { sourceTemplateKey: "composio" } }) });
    await expect(service.openConnectorProviderSetup("gw-1", "github", actor)).rejects.toMatchObject({ status: 404 });
  });
});

describe("open-connector managed connections and OAuth", () => {
  it("lists the broker's managed connections", async () => {
    const fetchImpl = stubFetch((url) => {
      expect(url.pathname).toBe("/v1/connections");
      return jsonResponse({ success: true, data: [{ service: "github", status: "connected" }] });
    });
    const { service } = buildService({ fetchImpl });
    expect(await service.openConnectorConnections("gw-1", actor)).toEqual([{ service: "github", status: "connected", boundByUserId: null }]);
  });

  it("starts OAuth by posting the authorization options and returns the poll handle", async () => {
    const fetchImpl = stubFetch((url, init) => {
      expect(url.pathname).toBe("/v1/connections/github/connect");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({ authorizationOptionIds: ["both"] });
      return jsonResponse({ success: true, data: { authorizationUrl: "https://github.com/login/oauth/authorize?x=1", connectionRequestId: "req-12345678", expiresAt: "2026-12-22T00:00:00Z" } });
    });
    const { service, audits } = buildService({ fetchImpl });
    const started = await service.startOpenConnectorOAuth("gw-1", "github", { authorizationOptionIds: ["both"] }, actor);
    expect(started.authorizationUrl).toContain("github.com/login/oauth/authorize");
    expect(started.connectionRequestId).toBe("req-12345678");
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_oauth_start"]);
  });

  it("fails when the broker omits the authorization URL or request id", async () => {
    const fetchImpl = stubFetch(() => jsonResponse({ success: true, data: { authorizationUrl: "https://github.com/login" } }));
    const { service } = buildService({ fetchImpl });
    await expect(service.startOpenConnectorOAuth("gw-1", "github", {}, actor)).rejects.toMatchObject({ status: 422 });
  });

  it("reads a connection request while it is pending", async () => {
    const fetchImpl = stubFetch((url) => {
      expect(url.pathname).toBe("/v1/connection-requests/req-12345678");
      return jsonResponse({ success: true, data: { id: "req-12345678", status: "initiated" } });
    });
    const { service } = buildService({ fetchImpl });
    expect(await service.openConnectorConnectionRequest("gw-1", "req-12345678", actor)).toMatchObject({ status: "initiated" });
    await expect(service.openConnectorConnectionRequest("gw-1", "bad id!", actor)).rejects.toMatchObject({ status: 400 });
  });
});

describe("open-connector credential connects", () => {
  it("posts api-key credentials with extras and comments", async () => {
    const fetchImpl = stubFetch((url, init) => {
      expect(url.pathname).toBe("/v1/connections/qq_mail/connect/api-key");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(Object.keys(body)).toContain("apiKey");
      expect(body.extra).toEqual({ account: "someone@qq.com" });
      expect(body.comment).toBe("from setup form");
      return jsonResponse({ success: true, data: { service: "qq_mail", status: "connected" } });
    });
    const { service, audits } = buildService({ fetchImpl });
    const connected = await service.connectOpenConnectorApiKey(
      "gw-1",
      "qq_mail",
      { apiKey: "secret-code", extra: { account: "someone@qq.com" }, comment: "from setup form" },
      actor,
    );
    expect(connected).toMatchObject({ service: "qq_mail", status: "connected" });
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_api_key_connect"]);
  });

  it("posts custom-credential values as the only carrier of the user's typed secrets", async () => {
    const fetchImpl = stubFetch((url, init) => {
      expect(url.pathname).toBe("/v1/connections/wecom_bot/connect/custom-credential");
      const body = JSON.parse(String(init?.body)) as { values: Record<string, string> };
      expect(body.values).toEqual({ webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x" });
      return jsonResponse({ success: true, data: { service: "wecom_bot", status: "connected" } });
    });
    const { service } = buildService({ fetchImpl });
    await service.connectOpenConnectorCustomCredential("gw-1", "wecom_bot", { values: { webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x" } }, actor);
  });
});

describe("G4 ownership-aware broker token routing", () => {
  const userActor = { actorType: "user" as const, actorId: "user-1" };
  // Only responsibleUserId matters for routing; the full management context shape is irrelevant here.
  const agentActor = { actorType: "agent" as const, actorId: "agent-1", managementContext: { responsibleUserId: "user-1" } as never };
  const tokenDep = async () => "user-runtime-token";

  function apiKeyFetch(authorization: (value: string) => void) {
    return stubFetch((_url, init) => {
      authorization(String((init?.headers as Record<string, string>)?.authorization ?? ""));
      return jsonResponse({ success: true, data: { service: "qq_mail", status: "connected" } });
    });
  }

  it("routes a user actor's personal connect through their per-user broker token", async () => {
    const seen: string[] = [];
    const fetchImpl = apiKeyFetch((value) => seen.push(value));
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, userActor);
    expect(seen).toEqual(["Bearer user-runtime-token"]);
  });

  it("keeps the company credential for a shared service", async () => {
    const seen: string[] = [];
    const fetchImpl = apiKeyFetch((value) => seen.push(value));
    const row = brokerRow({ config: { sourceTemplateKey: "open-connector", url: "https://broker.example/mcp", brokerServiceOwnership: { qq_mail: "shared" } } });
    const { service } = buildService({ row, fetchImpl, brokerUserTokenValue: tokenDep });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, userActor);
    expect(seen).toEqual(["Bearer broker-token"]);
  });

  it("fails closed instead of falling back to the company token when the user token is unavailable", async () => {
    const fetchImpl = apiKeyFetch(() => {
      throw new Error("broker must not be called");
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: async () => null });
    await expect(service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, userActor))
      .rejects.toMatchObject({ status: 422, details: { code: OPEN_CONNECTOR_BROKER_TOKEN_MISSING } });
  });

  it("rejects an agent without an active authorization before any broker call", async () => {
    const fetchImpl = apiKeyFetch(() => {
      throw new Error("broker must not be called");
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep, authzRows: [] });
    await expect(service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, agentActor))
      .rejects.toMatchObject({ status: 403, details: { code: "agent_user_authorization_missing" } });
  });

  it("routes an authorized agent through the responsible user's broker token", async () => {
    const seen: string[] = [];
    const fetchImpl = apiKeyFetch((value) => seen.push(value));
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep, authzRows: [{ status: "active", services: null }] });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, agentActor);
    expect(seen).toEqual(["Bearer user-runtime-token"]);
  });

  it("keeps the company credential when the routing capability is not wired (legacy callers)", async () => {
    const seen: string[] = [];
    const fetchImpl = apiKeyFetch((value) => seen.push(value));
    const { service } = buildService({ fetchImpl });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, userActor);
    expect(seen).toEqual(["Bearer broker-token"]);
  });
});

describe("AMB-561 one company scope, many members", () => {
  const userActor = { actorType: "user" as const, actorId: "user-1" };
  const agentActor = { actorType: "agent" as const, actorId: "agent-1", managementContext: { responsibleUserId: "user-1" } as never };
  const tokenDep = async () => "user-runtime-token";
  const authOf = (init?: RequestInit) => String((init?.headers as Record<string, string>)?.authorization ?? "");
  const bodyOf = (init?: RequestInit) => (init?.body ? JSON.parse(String(init.body)) : undefined);

  it("marks a member's personal connect private and a shared-service connect scope-wide", async () => {
    const seen: { auth: string; body: unknown }[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push({ auth: authOf(init), body: bodyOf(init) });
      return jsonResponse({ success: true, data: { id: "app-1", service: "qq_mail" } });
    });
    const row = brokerRow({ config: { sourceTemplateKey: "open-connector", url: "https://broker.example/mcp", brokerServiceOwnership: { tavily: "shared" } } });
    const { service } = buildService({ row, fetchImpl, brokerUserTokenValue: tokenDep });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, userActor);
    await service.connectOpenConnectorApiKey("gw-1", "tavily", { apiKey: "k" }, userActor);
    await service.connectOpenConnectorCustomCredential("gw-1", "weixin_bot", { values: { botToken: "t" } }, userActor);
    await service.startOpenConnectorOAuth("gw-1", "gmail", {}, userActor).catch(() => undefined);
    expect(seen[0]).toEqual({ auth: "Bearer user-runtime-token", body: { apiKey: "k", visibility: "private" } });
    expect(seen[1]).toEqual({ auth: "Bearer broker-token", body: { apiKey: "k" } });
    expect(seen[2]!.body).toMatchObject({ visibility: "private" });
    expect(seen[3]).toEqual({ auth: "Bearer user-runtime-token", body: { visibility: "private" } });
  });

  it("marks an authorized agent's connect private to the responsible user", async () => {
    const seen: unknown[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(bodyOf(init));
      return jsonResponse({ success: true, data: { id: "app-1", service: "qq_mail" } });
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep, authzRows: [{ status: "active", services: null }] });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "k" }, agentActor);
    expect(seen).toEqual([{ apiKey: "k", visibility: "private" }]);
  });

  it("lists with the member's own token, so their private accounts appear next to the shared ones", async () => {
    const seen: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(authOf(init));
      return jsonResponse({ success: true, data: [
        { id: "shared-1", service: "tavily", visibility: "scope" },
        { id: "mine-1", service: "gmail", visibility: "private", ownerSubjectId: "user:user-1" },
        { id: "mine-2", service: "gmail", visibility: "private", ownerSubjectId: "user:user-1" },
      ] });
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep, bindRows: [
      { accountKey: "mine-1", boundByUserId: "user-1" },
      { accountKey: "mine-2", boundByUserId: "user-1" },
    ] });
    const list = await service.openConnectorConnections("gw-1", userActor);
    expect(seen).toEqual(["Bearer user-runtime-token"]);
    expect(list.map((row) => row.id)).toEqual(["shared-1", "mine-1", "mine-2"]);
  });

  it("re-mints a member token the broker rejects (revoked elsewhere) and retries once", async () => {
    const seen: string[] = [];
    let stored = "revoked-member-token";
    const rejected: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(authOf(init));
      return authOf(init) === "Bearer revoked-member-token"
        ? jsonResponse({ success: false, errorCode: "unauthorized", message: "Invalid token" }, 401)
        : jsonResponse({ success: true, data: [{ id: "shared-1", service: "tavily", visibility: "scope" }] });
    });
    const { service } = buildService({
      fetchImpl,
      brokerUserTokenValue: async () => stored,
      brokerUserTokenRejected: async (_companyId, _userId, value) => {
        rejected.push(value);
        if (value !== stored) return false;
        stored = "fresh-member-token";
        return true;
      },
    });
    const list = await service.openConnectorConnections("gw-1", userActor);
    expect(seen).toEqual(["Bearer revoked-member-token", "Bearer fresh-member-token"]);
    expect(rejected).toEqual(["revoked-member-token"]);
    expect(list.map((row) => row.id)).toEqual(["shared-1"]);
  });

  it("does not retry a 401 for a token that is not the member's stored token", async () => {
    const seen: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(authOf(init));
      return jsonResponse({ success: false, errorCode: "unauthorized", message: "Invalid token" }, 401);
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: async () => null, brokerUserTokenRejected: async () => false });
    await expect(service.openConnectorConnections("gw-1", userActor)).rejects.toMatchObject({ status: 401 });
    expect(seen).toEqual(["Bearer broker-token"]);
  });

  it("lists with the company token (shared accounts only) for agents and before enrollment", async () => {
    const seen: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(authOf(init));
      return jsonResponse({ success: true, data: [] });
    });
    const enrolled = buildService({ fetchImpl, brokerUserTokenValue: tokenDep });
    await enrolled.service.openConnectorConnections("gw-1", agentActor);
    const pending = buildService({ fetchImpl, brokerUserTokenValue: async () => null });
    await pending.service.openConnectorConnections("gw-1", userActor);
    expect(seen).toEqual(["Bearer broker-token", "Bearer broker-token"]);
  });

  it("keeps legacy personal-scope accounts listed, and retires the legacy token once that scope is empty", async () => {
    let legacyRows = [{ id: "old-1", service: "gmail" }];
    const fetchImpl = stubFetch((_url, init) => jsonResponse({ success: true, data:
      authOf(init) === "Bearer legacy-token" ? legacyRows : [{ id: "mine-1", service: "gmail" }] }));
    const retire = vi.fn(async () => undefined);
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep, brokerLegacyUserToken: { value: async () => "legacy-token", retire } });
    expect((await service.openConnectorConnections("gw-1", userActor)).map((row) => row.id)).toEqual(["mine-1", "old-1"]);
    expect(retire).not.toHaveBeenCalled();
    legacyRows = [];
    expect((await service.openConnectorConnections("gw-1", userActor)).map((row) => row.id)).toEqual(["mine-1"]);
    expect(retire).toHaveBeenCalledWith("co-1", "user-1");
  });

  it("polls a member's OAuth request with their token and falls back to the company token", async () => {
    const seen: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(authOf(init));
      return authOf(init) === "Bearer user-runtime-token"
        ? jsonResponse({ success: false, errorCode: "connection_request_not_found", message: "Connection request not found." }, 404)
        : jsonResponse({ success: true, data: { status: "initiated", service: "tavily" } });
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep });
    const request = await service.openConnectorConnectionRequest("gw-1", "req-12345678", userActor);
    expect(request.status).toBe("initiated");
    expect(seen).toEqual(["Bearer user-runtime-token", "Bearer broker-token"]);
  });

  it("disconnects a private account with the member's token before trying the company token", async () => {
    const seen: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(`${init?.method} ${authOf(init)}`);
      return jsonResponse({ success: true, data: { id: "mine-1", service: "gmail" } });
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep, bindRows: [{ accountKey: "mine-1", boundByUserId: "user-1" }] });
    await service.disconnectOpenConnector("gw-1", "mine-1", userActor, {});
    expect(seen).toEqual(["DELETE Bearer user-runtime-token"]);
  });

  it("falls back to the company token when the broker keeps disconnect administrator-only for member tokens", async () => {
    const seen: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(authOf(init));
      return authOf(init) === "Bearer user-runtime-token"
        ? jsonResponse({ success: false, errorCode: "unauthorized", message: "no" }, 401)
        : jsonResponse({ success: true, data: { id: "shared-1", service: "tavily" } });
    });
    const { service } = buildService({ fetchImpl, brokerUserTokenValue: tokenDep, bindRows: [{ accountKey: "shared-1", boundByUserId: "user-1" }] });
    await service.disconnectOpenConnector("gw-1", "shared-1", userActor, {});
    expect(seen).toEqual(["Bearer user-runtime-token", "Bearer broker-token"]);
  });
});

describe("weixin iLink QR pairing", () => {
  it("starts pairing, shows the QR and reports the scanned phase", async () => {
    let pollCount = 0;
    const fetchImpl = stubFetch((url) => {
      if (url.hostname.endsWith("weixin.qq.com")) {
        if (url.pathname === "/ilink/bot/get_bot_qrcode") {
          return jsonResponse({ qrcode: "qr-token", qrcode_img_content: "https://ilinkai.weixin.qq.com/qr/qr-token" });
        }
        if (url.pathname === "/ilink/bot/get_qrcode_status") {
          pollCount += 1;
          return jsonResponse({ status: pollCount === 1 ? "wait" : "scaned" });
        }
      }
      return jsonResponse({ success: true, data: null });
    });
    const { service } = buildService({ fetchImpl });
    const started = await service.startWeixinBotPairing("gw-1", actor);
    expect(started.status).toBe("wait");
    expect(started.qrContent).toBe("https://ilinkai.weixin.qq.com/qr/qr-token");
    expect(await service.weixinBotPairingStatus("gw-1", started.pairingId, undefined, actor)).toMatchObject({ status: "wait" });
    expect(await service.weixinBotPairingStatus("gw-1", started.pairingId, undefined, actor)).toMatchObject({ status: "scanned" });
  });

  it("delivers the paired bot token to the broker only, never back to the browser", async () => {
    const fetchImpl = stubFetch((url, init) => {
      if (url.hostname.endsWith("weixin.qq.com")) {
        if (url.pathname === "/ilink/bot/get_bot_qrcode") return jsonResponse({ qrcode: "qr-token", qrcode_img_content: "https://weixin.qq.com/qr" });
        if (url.pathname === "/ilink/bot/get_qrcode_status") return jsonResponse({ status: "confirmed", bot_token: "bot-secret-token", ilink_bot_id: "bot-42" });
      }
      if (url.pathname === "/v1/connections/weixin_bot/connect/custom-credential") {
        const body = JSON.parse(String(init?.body)) as { values: Record<string, string> };
        expect(body.values.botToken).toBe("bot-secret-token");
        expect(body.values.accountId).toBe("bot-42");
        return jsonResponse({ success: true, data: { service: "weixin_bot", status: "connected" } });
      }
      return jsonResponse({ success: true, data: null });
    });
    const { service, audits } = buildService({ fetchImpl });
    const started = await service.startWeixinBotPairing("gw-1", actor);
    const confirmed = await service.weixinBotPairingStatus("gw-1", started.pairingId, undefined, actor);
    expect(confirmed).toMatchObject({ status: "confirmed", accountId: "bot-42" });
    expect(JSON.stringify(confirmed)).not.toContain("bot-secret-token");
    expect(audits.map((entry) => entry.action)).toContain("tool_connection.broker_weixin_pairing_confirmed");
  });

  it("asks for the verification code when Weixin requires it and rides it on the next poll", async () => {
    let seenVerifyCode: string | null = null;
    const fetchImpl = stubFetch((url) => {
      if (url.hostname.endsWith("weixin.qq.com")) {
        if (url.pathname === "/ilink/bot/get_bot_qrcode") return jsonResponse({ qrcode: "qr-token", qrcode_img_content: "https://weixin.qq.com/qr" });
        if (url.pathname === "/ilink/bot/get_qrcode_status") {
          seenVerifyCode = url.searchParams.get("verify_code");
          return jsonResponse({ status: seenVerifyCode ? "scaned" : "need_verifycode" });
        }
      }
      return jsonResponse({ success: true, data: null });
    });
    const { service } = buildService({ fetchImpl });
    const started = await service.startWeixinBotPairing("gw-1", actor);
    expect(await service.weixinBotPairingStatus("gw-1", started.pairingId, undefined, actor)).toMatchObject({ status: "need_verifycode" });
    await expect(service.weixinBotPairingStatus("gw-1", started.pairingId, "code 9", actor)).rejects.toMatchObject({ status: 400 });
    expect(await service.weixinBotPairingStatus("gw-1", started.pairingId, "code-9", actor)).toMatchObject({ status: "scanned" });
    expect(seenVerifyCode).toBe("code-9");
  });

  it("rejects a Weixin redirect host outside weixin.qq.com", async () => {
    const fetchImpl = stubFetch((url) => {
      if (url.hostname.endsWith("weixin.qq.com")) {
        if (url.pathname === "/ilink/bot/get_bot_qrcode") return jsonResponse({ qrcode: "qr-token", qrcode_img_content: "https://weixin.qq.com/qr" });
        if (url.pathname === "/ilink/bot/get_qrcode_status") return jsonResponse({ status: "scaned_but_redirect", redirect_host: "evil.example.com" });
      }
      return jsonResponse({ success: true, data: null });
    });
    const { service } = buildService({ fetchImpl });
    const started = await service.startWeixinBotPairing("gw-1", actor);
    await expect(service.weixinBotPairingStatus("gw-1", started.pairingId, undefined, actor)).resolves.toMatchObject({ status: "error" });
  });

  it("forgets pairings after the TTL and refuses foreign pairing ids", async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = stubFetch((url) => {
        if (url.hostname.endsWith("weixin.qq.com")) {
          if (url.pathname === "/ilink/bot/get_bot_qrcode") return jsonResponse({ qrcode: "qr-token", qrcode_img_content: "https://weixin.qq.com/qr" });
        }
        return jsonResponse({ success: true, data: null });
      });
      const { service } = buildService({ fetchImpl });
      const started = await service.startWeixinBotPairing("gw-1", actor);
      vi.advanceTimersByTime(16 * 60_000);
      await expect(service.weixinBotPairingStatus("gw-1", started.pairingId, undefined, actor)).rejects.toMatchObject({ status: 404 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps waiting when the polling endpoint times out", async () => {
    const fetchImpl = stubFetch(() => {
      throw new Error("network timeout");
    });
    const fetchOnce = ((input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname.endsWith("weixin.qq.com") && url.pathname === "/ilink/bot/get_bot_qrcode") {
        return Promise.resolve(jsonResponse({ qrcode: "qr-token", qrcode_img_content: "https://weixin.qq.com/qr" }));
      }
      return fetchImpl(input, init);
    }) as OpenConnectorFetcher;
    const { service } = buildService({ fetchImpl: fetchOnce });
    const started = await service.startWeixinBotPairing("gw-1", actor);
    await expect(service.weixinBotPairingStatus("gw-1", started.pairingId, undefined, actor)).resolves.toMatchObject({ status: "wait" });
  });
});

describe("open-connector per-account disconnect (G9)", () => {
  it("enriches the connection list with the recorded binder", async () => {
    const fetchImpl = stubFetch((url) => {
      expect(url.pathname).toBe("/v1/connections");
      return jsonResponse({ success: true, data: [
        { id: "app-1", service: "github", status: "active" },
        { id: "app-2", service: "github", status: "active" },
      ] });
    });
    const { service } = buildService({ fetchImpl, bindRows: [{ accountKey: "app-1", boundByUserId: "user-1" }] });
    const rows = await service.openConnectorConnections("gw-1", actor);
    expect(rows[0]).toMatchObject({ id: "app-1", boundByUserId: "user-1" });
    expect(rows[1]).toMatchObject({ id: "app-2", boundByUserId: null });
  });

  it("lets the binder disconnect their own account and clears the binding", async () => {
    const fetchImpl = stubFetch((url, init) => {
      expect(url.pathname).toBe("/v1/connections/by-id/app-1");
      expect(init?.method).toBe("DELETE");
      return jsonResponse({ success: true, data: { service: "github", configured: false, revoked: "skipped" } });
    });
    const { service, audits, bindRows } = buildService({ fetchImpl, bindRows: [{ accountKey: "app-1", boundByUserId: "user-1" }] });
    const result = await service.disconnectOpenConnector("gw-1", "app-1", actor, { isAdmin: false });
    expect(result).toMatchObject({ service: "github", configured: false });
    expect(bindRows.find((bind) => bind.accountKey === "app-1")).toBeUndefined();
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_disconnect"]);
  });

  it("refuses a non-binder, non-admin member without calling the broker", async () => {
    const fetchImpl = stubFetch(() => { throw new Error("must not call the broker"); });
    const { service } = buildService({ fetchImpl, bindRows: [{ accountKey: "app-1", boundByUserId: "user-2" }] });
    await expect(service.disconnectOpenConnector("gw-1", "app-1", actor, { isAdmin: false })).rejects.toMatchObject({ status: 403 });
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it("lets an admin disconnect an unattributed (company) account", async () => {
    const fetchImpl = stubFetch((url, init) => {
      expect(url.pathname).toBe("/v1/connections/by-id/app-co");
      expect(init?.method).toBe("DELETE");
      return jsonResponse({ success: true, data: { service: "github", configured: false, revoked: "skipped" } });
    });
    const { service, audits } = buildService({ fetchImpl });
    await expect(service.disconnectOpenConnector("gw-1", "app-co", actor, { isAdmin: true })).resolves.toMatchObject({ configured: false });
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_disconnect"]);
  });

  it("rejects a malformed app id before any network call", async () => {
    const fetchImpl = stubFetch(() => { throw new Error("must not call the broker"); });
    const { service } = buildService({ fetchImpl });
    await expect(service.disconnectOpenConnector("gw-1", "../escape", actor, { isAdmin: true })).rejects.toMatchObject({ status: 404 });
    expect(fetchImpl.calls).toHaveLength(0);
  });
});

describe("open-connector service ownership marking (G2)", () => {
  const listedAccounts = [
    { id: "app-mine", service: "github", status: "active" },
    { id: "app-other", service: "github", status: "active" },
    { id: "app-legacy", service: "gmail", status: "active" },
  ];

  function ownershipFetch() {
    return stubFetch((url) => {
      expect(url.pathname).toBe("/v1/connections");
      return jsonResponse({ success: true, data: listedAccounts });
    });
  }

  it("reads unmarked services as per_user and exposes the ownership map", async () => {
    const { service } = buildService({});
    expect(await service.openConnectorServiceOwnership("gw-1", actor))
      .toEqual({ serviceOwnership: {}, default: "per_user" });
  });

  it("hides another user's attributed accounts under the per_user default, keeping own and unattributed rows", async () => {
    const { service } = buildService({
      fetchImpl: ownershipFetch(),
      bindRows: [{ accountKey: "app-mine", boundByUserId: "user-1" }, { accountKey: "app-other", boundByUserId: "user-2" }],
    });
    const rows = await service.openConnectorConnections("gw-1", actor);
    expect(rows.map((row) => row.id)).toEqual(["app-mine", "app-legacy"]);
  });

  it("shows every account once an admin marks the service company shared", async () => {
    const { service } = buildService({
      row: brokerRow({ config: { sourceTemplateKey: "open-connector", url: "https://broker.example/mcp", brokerServiceOwnership: { github: "shared" } } }),
      fetchImpl: ownershipFetch(),
      bindRows: [{ accountKey: "app-mine", boundByUserId: "user-1" }, { accountKey: "app-other", boundByUserId: "user-2" }],
    });
    const rows = await service.openConnectorConnections("gw-1", actor);
    expect(rows.map((row) => row.id)).toEqual(["app-mine", "app-other", "app-legacy"]);
  });

  it("persists the ownership marking on the gateway config and audits the transition", async () => {
    const { service, updates, audits } = buildService({});
    const result = await service.setOpenConnectorServiceOwnership("gw-1", "gmail", "shared", actor);
    expect(result.serviceOwnership).toEqual({ gmail: "shared" });
    const written = updates[0]?.config as Record<string, unknown> | undefined;
    expect(written?.brokerServiceOwnership).toEqual({ gmail: "shared" });
    expect(audits).toEqual([expect.objectContaining({
      action: "tool_connection.broker_service_ownership_set",
      details: { service: "gmail", from: "per_user", to: "shared" },
    })]);
  });

  it("refuses an invalid service slug before any write", async () => {
    const { service, updates } = buildService({});
    await expect(service.setOpenConnectorServiceOwnership("gw-1", "../escape", "shared", actor)).rejects.toMatchObject({ status: 404 });
    expect(updates).toEqual([]);
  });

  it("applies one visibility rule to both listing sites", () => {
    const perUser = {};
    const shared = { github: "shared" as const };
    // per_user default: other members' bindings hidden, own and unattributed visible.
    expect(accountVisibleUnderOwnership(perUser, "github", "user-2", "user-1")).toBe(false);
    expect(accountVisibleUnderOwnership(perUser, "github", "user-1", "user-1")).toBe(true);
    expect(accountVisibleUnderOwnership(perUser, "github", null, "user-1")).toBe(true);
    // shared/everyone: visible to everyone.
    expect(accountVisibleUnderOwnership(shared, "github", "user-2", "user-1")).toBe(true);
    // No viewer identity or unknown service: no filtering (legacy rows stay visible).
    expect(accountVisibleUnderOwnership(perUser, "github", "user-2", null)).toBe(true);
    expect(accountVisibleUnderOwnership(perUser, null, "user-2", "user-1")).toBe(true);
  });
});

describe("broker bind attribution (G3)", () => {
  it("records the binding actor when an api-key connect completes", async () => {
    const fetchImpl = stubFetch(() => jsonResponse({ success: true, data: { id: "conn-1", service: "qq_mail", status: "active", connectionName: "acc-1" } }));
    const { service, bindWrites, audits } = buildService({ fetchImpl });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "secret-code" }, actor);
    expect(bindWrites).toEqual([{
      companyId: "co-1",
      connectionId: "gw-1",
      service: "qq_mail",
      accountKey: "conn-1",
      boundByUserId: "user-1",
      boundByLabel: "Very",
      boundAt: expect.any(Date),
    }]);
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_api_key_connect"]);
  });

  it("records the binding actor when an OAuth connection request completes, keyed by appId", async () => {
    const fetchImpl = stubFetch((url) => {
      expect(url.pathname).toBe("/v1/connection-requests/req-12345678");
      return jsonResponse({ success: true, data: { connectionRequestId: "req-12345678", service: "gmail", status: "connected", appId: "conn-9", errorCode: null, errorMessage: null } });
    });
    const { service, bindWrites } = buildService({ fetchImpl });
    await service.openConnectorConnectionRequest("gw-1", "req-12345678", actor);
    expect(bindWrites).toEqual([expect.objectContaining({ service: "gmail", accountKey: "conn-9", boundByUserId: "user-1", boundByLabel: "Very" })]);
  });

  it("does not record a bind while the OAuth request is still pending", async () => {
    const fetchImpl = stubFetch(() => jsonResponse({ success: true, data: { connectionRequestId: "req-12345678", service: "gmail", status: "initiated", appId: null } }));
    const { service, bindWrites } = buildService({ fetchImpl });
    await service.openConnectorConnectionRequest("gw-1", "req-12345678", actor);
    expect(bindWrites).toEqual([]);
  });

  it("never fails the completed bind when attribution cannot be written", async () => {
    const fetchImpl = stubFetch(() => jsonResponse({ success: true, data: { id: "conn-1", service: "qq_mail", status: "active", connectionName: "acc-1" } }));
    const { service, audits } = buildService({ fetchImpl, failBindWrite: true });
    const connected = await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "secret-code" }, actor);
    expect(connected).toMatchObject({ id: "conn-1" });
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_api_key_connect"]);
  });

  it("keeps the binder label null when the acting user cannot be resolved", async () => {
    const fetchImpl = stubFetch(() => jsonResponse({ success: true, data: { id: "conn-1", service: "qq_mail", status: "active" } }));
    const { service, bindWrites } = buildService({ fetchImpl, binderName: null });
    await service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "secret-code" }, actor);
    expect(bindWrites[0]).toMatchObject({ accountKey: "conn-1", boundByUserId: "user-1", boundByLabel: null });
  });

  it("falls back to the connection name and service when the broker omits the id", () => {
    expect(brokerAccountKey({ id: "conn-1", connectionName: "acc-1" }, "qq_mail")).toBe("conn-1");
    expect(brokerAccountKey({ connectionName: "acc-1" }, "qq_mail")).toBe("acc-1");
    expect(brokerAccountKey({}, "qq_mail")).toBe("qq_mail");
    expect(brokerAccountKey({}, "")).toBe(null);
  });
});

/**
 * G10 (AMB-524): assembled per-category acceptance baselines for the requirements
 * doc §7 scenarios. Each test walks a full user-visible flow through the service
 * against a stubbed broker; unit-level edges are covered by the focused describes
 * above, so these stay at scenario granularity.
 */
describe("G10 §7 binding acceptance scenario baselines", () => {
  const very = { actorType: "user" as const, actorId: "user-1" };
  const hylo = { actorType: "user" as const, actorId: "user-2" };
  // Only responsibleUserId matters for agent routing; the full context shape is irrelevant.
  const veryAgent = { actorType: "agent" as const, actorId: "agent-1", managementContext: { responsibleUserId: "user-1" } as never };
  const userToken = async () => "user-runtime-token";

  function gmailListFetch() {
    return stubFetch((url) => {
      if (url.pathname === "/v1/connections") {
        return jsonResponse({ success: true, data: [
          { id: "app-very", service: "gmail", status: "active" },
          { id: "app-hylo", service: "gmail", status: "active" },
          { id: "app-legacy", service: "gmail", status: "active" },
        ] });
      }
      throw new Error(`unexpected broker call: ${url.pathname}`);
    });
  }

  it("§7.1 per-user isolation: hylo cannot see very's Gmail binding; an authorized agent runs it as very; an unauthorized agent is refused", async () => {
    // One stub dispatching on pathname so the scenario reads as a single session.
    const sessionFetch = stubFetch((url, init) => {
      if (url.pathname === "/v1/connections") {
        return jsonResponse({ success: true, data: [
          { id: "app-very", service: "gmail", status: "active" },
          { id: "app-hylo", service: "gmail", status: "active" },
        ] });
      }
      if (url.pathname === "/v1/connections/gmail/connect/api-key") {
        // The agent call rides very's per-user broker token, never the company token.
        expect(String((init?.headers as Record<string, string>)?.authorization)).toBe("Bearer user-runtime-token");
        return jsonResponse({ success: true, data: { id: "app-agent", service: "gmail", status: "active" } });
      }
      throw new Error(`unexpected broker call: ${url.pathname}`);
    });
    const { service } = buildService({
      fetchImpl: sessionFetch,
      bindRows: [
        { accountKey: "app-very", boundByUserId: "user-1" },
        { accountKey: "app-hylo", boundByUserId: "user-2" },
      ],
      authzRows: [{ status: "active", services: null }],
      brokerUserTokenValue: userToken,
    });
    // Under the per_user default hylo only sees their own binding…
    expect((await service.openConnectorConnections("gw-1", hylo)).map((row) => row.id)).toEqual(["app-hylo"]);
    // …and very symmetrically sees only their own.
    expect((await service.openConnectorConnections("gw-1", very)).map((row) => row.id)).toEqual(["app-very"]);
    // A run-scoped agent very authorized may exercise the binding as very.
    await expect(service.connectOpenConnectorApiKey("gw-1", "gmail", { apiKey: "k" }, veryAgent)).resolves.toMatchObject({ status: "active" });
  });

  it("§7.1 complement: an agent without very's authorization is refused before any broker call", async () => {
    const fetchImpl = stubFetch(() => { throw new Error("broker must not be called"); });
    const { service } = buildService({ fetchImpl, authzRows: [], brokerUserTokenValue: userToken });
    await expect(service.connectOpenConnectorApiKey("gw-1", "gmail", { apiKey: "k" }, veryAgent))
      .rejects.toMatchObject({ status: 403, details: { code: "agent_user_authorization_missing" } });
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it("§7.3 paste-verify (2.1): the broker validates the QQ mail code first — success binds the account, a rejected code leaves no connection", async () => {
    const fetchImpl = stubFetch((url) => {
      if (url.pathname === "/v1/connections/qq_mail/connect/api-key") {
        return jsonResponse({ success: true, data: { id: "app-qq", service: "qq_mail", status: "active" } });
      }
      throw new Error(`unexpected broker call: ${url.pathname}`);
    });
    const { service, bindWrites, audits } = buildService({ fetchImpl, brokerUserTokenValue: userToken });
    await expect(service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "auth-code" }, very)).resolves.toMatchObject({ id: "app-qq", status: "active" });
    expect(bindWrites).toEqual([expect.objectContaining({ service: "qq_mail", accountKey: "app-qq", boundByUserId: "user-1" })]);

    // A wrong authorization code is rejected by the broker's vendor (IMAP) validation.
    const rejected = stubFetch((url) => {
      if (url.pathname === "/v1/connections/qq_mail/connect/api-key") {
        return jsonResponse({ success: false, status: 422, errorCode: "imap_auth_failed", message: "QQ mail rejected the authorization code." }, 422);
      }
      throw new Error(`unexpected broker call: ${url.pathname}`);
    });
    const failed = buildService({ fetchImpl: rejected, brokerUserTokenValue: userToken });
    await expect(failed.service.connectOpenConnectorApiKey("gw-1", "qq_mail", { apiKey: "wrong-code" }, very))
      .rejects.toMatchObject({ status: 422, message: "QQ mail rejected the authorization code.", details: { code: "imap_auth_failed" } });
    // No dead connection: nothing is stored on the Pilibala side and the member can simply retry.
    expect(failed.bindWrites).toEqual([]);
    expect(failed.bindRows).toEqual([]);
    expect(failed.audits).toEqual([]);
  });

  it("§7.4 OAuth (2.2): connect opens the provider directly and polling completes the bind — no open-connector console login anywhere", async () => {
    const fetchImpl = stubFetch((url) => {
      if (url.pathname === "/v1/connections/gmail/connect") {
        return jsonResponse({ success: true, data: { authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?client_id=x", connectionRequestId: "req-12345678" } });
      }
      if (url.pathname === "/v1/connection-requests/req-12345678") {
        return jsonResponse({ success: true, data: { connectionRequestId: "req-12345678", service: "gmail", status: "connected", appId: "app-gmail", errorCode: null, errorMessage: null } });
      }
      throw new Error(`unexpected broker call: ${url.pathname}`);
    });
    const { service, audits, bindWrites } = buildService({ fetchImpl });
    const started = await service.startOpenConnectorOAuth("gw-1", "gmail", {}, very);
    // The popup goes straight to the provider's sign-in page.
    expect(new URL(started.authorizationUrl).hostname).toBe("accounts.google.com");
    expect(fetchImpl.calls.map((call) => call.url.pathname)).toEqual(["/v1/connections/gmail/connect"]);
    const poll = await service.openConnectorConnectionRequest("gw-1", started.connectionRequestId, very);
    expect(poll.status).toBe("connected");
    expect(bindWrites).toEqual([expect.objectContaining({ service: "gmail", accountKey: "app-gmail", boundByUserId: "user-1" })]);
    expect(audits.map((entry) => entry.action)).toEqual(["tool_connection.broker_oauth_start"]);
    // Every network hop is the server-side broker REST API — the user never leaves Pilibala
    // except into the provider popup, and never signs in to an open-connector console.
    expect(fetchImpl.calls.map((call) => call.url.hostname)).toEqual(["broker.example", "broker.example"]);
  });

  it("§7.2 pre-provisioned (2.3): a member sees the company-provisioned bot with zero input, through the company scope", async () => {
    const shared = brokerRow({ config: { sourceTemplateKey: "open-connector", url: "https://broker.example/mcp", brokerServiceOwnership: { wecom_bot: "shared" } } });
    const fetchImpl = stubFetch((url, init) => {
      if (url.pathname === "/v1/connections") {
        // AMB-561: the listing rides the member's own company-scope token, which the broker
        // answers with every shared connection: the member provided nothing.
        expect(String((init?.headers as Record<string, string>)?.authorization)).toBe("Bearer user-runtime-token");
        return jsonResponse({ success: true, data: [{ id: "app-company", service: "wecom_bot", status: "active" }] });
      }
      throw new Error(`unexpected broker call: ${url.pathname}`);
    });
    const { service } = buildService({ row: shared, fetchImpl, brokerUserTokenValue: userToken });
    const rows = await service.openConnectorConnections("gw-1", hylo);
    expect(rows.map((row) => row.id)).toEqual(["app-company"]);
  });

  it("§7.5 ownership switch: marking gmail company-shared flips visibility without moving the broker connection; legacy unattributed rows stay visible", async () => {
    const fetchImpl = gmailListFetch();
    const { service, audits, updates } = buildService({
      fetchImpl,
      bindRows: [
        { accountKey: "app-very", boundByUserId: "user-1" },
        { accountKey: "app-hylo", boundByUserId: "user-2" },
      ],
    });
    // Before the switch hylo sees their own binding plus the unattributed pre-migration row (R2 keeps it visible until migrated).
    expect((await service.openConnectorConnections("gw-1", hylo)).map((row) => row.id)).toEqual(["app-hylo", "app-legacy"]);
    const callsBeforeSwitch = fetchImpl.calls.length;

    const result = await service.setOpenConnectorServiceOwnership("gw-1", "gmail", "shared", very);
    expect(result.serviceOwnership).toEqual({ gmail: "shared" });
    expect(audits.at(-1)).toMatchObject({ action: "tool_connection.broker_service_ownership_set", details: { service: "gmail", from: "per_user", to: "shared" } });
    expect(updates).toHaveLength(1);
    // R2: the marking never touches the broker — broker scopes are fixed and existing connections
    // are not moved. Migration guidance is re-authorization, not this switch.
    expect(fetchImpl.calls).toHaveLength(callsBeforeSwitch);

    // After the switch hylo sees very's binding too.
    expect((await service.openConnectorConnections("gw-1", hylo)).map((row) => row.id)).toEqual(["app-very", "app-hylo", "app-legacy"]);
  });
});
