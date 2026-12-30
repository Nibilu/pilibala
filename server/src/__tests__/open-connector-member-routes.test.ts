import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { companies, companyMemberships, connectionGrants, createDb, principalPermissionGrants, toolApplications, toolConnections } from "@pilibalaai/db";
import { secretService } from "../services/secrets.js";
import { toolAccessRoutes } from "../routes/tool-access.js";
import { errorHandler } from "../middleware/error-handler.js";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

vi.mock("../telemetry.js", () => ({
  getTelemetryClient: () => ({ track: vi.fn(), isRegisteredEventName: () => true, hashPrivateRef: (value: string) => value, trackDynamic: vi.fn() }),
}));

// Member subject tokens are minted through the broker admin API in production;
// here every member resolves a fixed per-user value so routing is observable.
vi.mock("../services/tool-access/catalog/open-connector-accounts.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/tool-access/catalog/open-connector-accounts.js")>();
  return {
    ...actual,
    createOpenConnectorAccounts: (db: Parameters<typeof actual.createOpenConnectorAccounts>[0], deps: Parameters<typeof actual.createOpenConnectorAccounts>[1]) =>
      actual.createOpenConnectorAccounts(db, {
        ...deps,
        brokerUserTokenValue: async (_companyId: string, userId: string) => `member-${userId}`,
        brokerUserTokenRejected: undefined,
        brokerLegacyUserToken: undefined,
      }),
  };
});

type Role = "owner" | "admin" | "operator" | "viewer";

const support = await getEmbeddedPostgresTestSupport();
if (!support.supported) console.warn(`OpenConnector member route tests unavailable: ${support.reason}`);
(support.supported ? describe : describe.skip)("OpenConnector member self-service and gateway removal (AMB-561)", () => {
  let db: ReturnType<typeof createDb>;
  let cleanup: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    const database = await startEmbeddedPostgresTestDatabase("pilibala-open-connector-member-routes-");
    db = createDb(database.connectionString);
    cleanup = database.cleanup;
  }, 90_000);
  afterAll(async () => { await cleanup?.(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  async function fixture() {
    const [company] = await db.insert(companies).values({ name: "OC member routes", issuePrefix: randomUUID().slice(0, 6).toUpperCase() }).returning();
    const users = { owner: randomUUID(), admin: randomUUID(), operator: randomUUID(), viewer: randomUUID() } satisfies Record<Role, string>;
    for (const [role, userId] of Object.entries(users) as [Role, string][]) {
      await db.insert(companyMemberships).values({ companyId: company.id, principalType: "user", principalId: userId, membershipRole: role, status: "active" });
      if (role !== "viewer") await db.insert(principalPermissionGrants).values({ companyId: company.id, principalType: "user", principalId: userId, permissionKey: "tools:manage_connections" });
    }
    const [application] = await db.insert(toolApplications).values({ companyId: company.id, applicationKey: randomUUID(), name: "OpenConnector Broker", type: "mcp_http", metadata: { sourceTemplateKey: "open-connector" } }).returning();
    const [connection] = await db.insert(toolConnections).values({
      companyId: company.id, applicationId: application.id, uid: randomUUID(), name: "OpenConnector Broker", transport: "mcp_remote",
      authKind: "none", credentialPolicy: "shared", status: "active", enabled: true, createdByUserId: users.owner,
      config: { sourceTemplateKey: "open-connector", url: "https://broker.example/mcp", brokerServiceOwnership: { tavily: "shared" } },
    }).returning();
    await db.insert(connectionGrants).values({ companyId: company.id, connectionId: connection.id, kind: "organization", status: "active", isDefault: true });
    const key = await secretService(db).create(company.id, { name: "Broker runtime token", provider: "local_encrypted", value: "company-gateway-token" }, { userId: users.owner });
    await db.update(toolConnections).set({ authKind: "api_key",
      credentialRefs: [{ name: "authorization", secretId: key.id, placement: "header", key: "Authorization", prefix: "Bearer " }],
      credentialSecretRefs: [{ secretId: key.id, configPath: "credentials.authorization", versionSelector: "latest" }] }).where(eq(toolConnections.id, connection.id));
    await secretService(db).createBinding({ companyId: company.id, secretId: key.id, targetType: "tool_connection", targetId: connection.id, configPath: "credentials.authorization" });

    const brokerCalls: { method: string; path: string; authorization: string | null; body: Record<string, unknown> | null }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
      brokerCalls.push({ method: init?.method ?? "GET", path: url.pathname, authorization: new Headers(init?.headers).get("authorization"), body });
      const connect = url.pathname.match(/^\/v1\/connections\/([^/]+)\/connect\/api-key$/);
      if (connect) return Response.json({ success: true, data: { id: `bc-${connect[1]}-${brokerCalls.length}`, service: connect[1], status: "active" } });
      const remove = url.pathname.match(/^\/v1\/connections\/by-id\/([^/]+)$/);
      if (remove && init?.method === "DELETE") return Response.json({ success: true, data: { id: remove[1], status: "disconnected" } });
      return Response.json({ success: false, message: "unexpected broker call" }, { status: 404 });
    }));

    let as: Role = "owner";
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.actor = { type: "board", userId: users[as], source: "session", isInstanceAdmin: false, companyIds: [company.id],
        memberships: [{ companyId: company.id, membershipRole: as, status: "active" }] } as typeof req.actor;
      next();
    });
    app.use("/api", toolAccessRoutes(db));
    app.use(errorHandler);
    const base = `/api/tool-connections/${connection.id}`;
    return { company, connection, users, brokerCalls, base, http: (role: Role) => { as = role; return request(app); } };
  }

  it("lets a viewer bind and disconnect their own private account under their own broker token", async () => {
    const f = await fixture();
    const bound = await f.http("viewer").post(`${f.base}/open-connector/providers/postmark/connect/api-key`).send({ apiKey: "viewer-key" });
    expect(bound.status).toBe(200);
    const connect = f.brokerCalls.find(call => call.path === "/v1/connections/postmark/connect/api-key");
    expect(connect?.authorization).toBe(`Bearer member-${f.users.viewer}`);
    expect(connect?.body).toMatchObject({ visibility: "private" });

    await f.http("viewer").delete(`${f.base}/open-connector/connections/${bound.body.id}`).expect(200);
    expect(f.brokerCalls.at(-1)).toMatchObject({ method: "DELETE", authorization: `Bearer member-${f.users.viewer}` });
  });

  it("keeps shared services manager-only: a viewer is refused before the broker is called", async () => {
    const f = await fixture();
    const refused = await f.http("viewer").post(`${f.base}/open-connector/providers/tavily/connect/api-key`).send({ apiKey: "nope" });
    expect(refused.status).toBe(403);
    expect(refused.body.error).toMatch(/connection manager can connect a shared app/);
    expect(f.brokerCalls).toHaveLength(0);

    await f.http("operator").post(`${f.base}/open-connector/providers/tavily/connect/api-key`).send({ apiKey: "team-key" }).expect(200);
    expect(f.brokerCalls.at(-1)?.authorization).toBe("Bearer company-gateway-token");
  });

  it("makes who can use the broker gateway owner/admin-only: an operator sees it read-only like a viewer", async () => {
    const f = await fixture();
    // Give both roles profile management too, so only the gateway rule can refuse the operator.
    for (const role of ["operator", "admin"] as const) {
      await db.insert(principalPermissionGrants).values({ companyId: f.company.id, principalType: "user", principalId: f.users[role], permissionKey: "tools:manage_profiles" });
    }
    const operator = await f.http("operator").get(`${f.base}/grants`).expect(200);
    expect(operator.body.capabilities).toMatchObject({ canConfigure: true, canManageAccess: false, canRemove: false });
    const operatorOrgGrant = operator.body.grants.find((grant: { kind: string }) => grant.kind === "organization");
    expect(operatorOrgGrant.capabilities).toMatchObject({ canEditAudience: false, canRevoke: false });
    const admin = await f.http("admin").get(`${f.base}/grants`).expect(200);
    expect(admin.body.capabilities).toMatchObject({ canManageAccess: true });
    expect(admin.body.grants.find((grant: { kind: string }) => grant.kind === "organization").capabilities).toMatchObject({ canEditAudience: true });

    const humans = await f.http("operator").put(`${f.base}/grants/${operatorOrgGrant.id}/members`).send({ memberUserIds: [f.users.operator] });
    expect(humans.status).toBe(403);
    expect(humans.body.error).toMatch(/owner or admin can change who can use the OpenConnector broker/);
    const agentsChange = await f.http("operator").post(`/api/companies/${f.company.id}/tools/apps/${f.connection.id}/finish`)
      .send({ enabledCatalogEntryIds: [], askFirstCatalogEntryIds: [], access: "all_agents" });
    expect(agentsChange.status).toBe(403);
    expect(agentsChange.body.error).toMatch(/owner or admin can change who can use the OpenConnector broker/);
    const installs = await f.http("operator").put(`${f.base}/installs`).send({ installs: [{ targetType: "company", targetId: f.company.id }] });
    expect(installs.status).toBe(403);
    const revoke = await f.http("operator").delete(`${f.base}/grants/${operatorOrgGrant.id}`);
    expect(revoke.status).toBe(403);

    await f.http("admin").put(`${f.base}/grants/${operatorOrgGrant.id}/members`).send({ memberUserIds: [f.users.operator] }).expect(200);
  });

  it("lets only an owner or admin remove the company-wide broker gateway", async () => {
    const f = await fixture();
    const operatorCaps = await f.http("operator").get(`${f.base}/grants`).expect(200);
    expect(operatorCaps.body.capabilities).toMatchObject({ canConfigure: true, canRemove: false });
    const ownerCaps = await f.http("owner").get(`${f.base}/grants`).expect(200);
    expect(ownerCaps.body.capabilities).toMatchObject({ canRemove: true });

    for (const role of ["operator", "viewer"] as const) {
      expect((await f.http(role).delete(f.base)).status).toBe(403);
    }
    const [stillActive] = await db.select().from(toolConnections).where(eq(toolConnections.id, f.connection.id));
    expect(stillActive.status).toBe("active");

    await f.http("admin").delete(f.base).expect(200);
    const [archived] = await db.select().from(toolConnections).where(eq(toolConnections.id, f.connection.id));
    expect(archived.status).toBe("archived");
  });
});
