import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { companies, companyMemberships, connectionGrants, createDb, toolApplications, toolCatalogEntries, toolConnectionAccountBinds, toolConnections, toolConnectionAppSnapshots } from "@pilibalaai/db";
import { toolAccessService } from "../services/tool-access.js";
import { secretService } from "../services/secrets.js";
import { toolAccessRoutes } from "../routes/tool-access.js";
import { errorHandler } from "../middleware/error-handler.js";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

const track = vi.fn();
vi.mock("../telemetry.js", () => ({
  getTelemetryClient: () => ({ track, isRegisteredEventName: () => true, hashPrivateRef: (value: string) => value, trackDynamic: vi.fn() }),
}));

// Optional reuse of the explicitly disposable browser-test cluster on hosts with limited PostgreSQL startup resources.
const acceptanceDatabaseUrl = process.env.PILIBALA_AGGREGATOR_TEST_DATABASE_URL;
if (acceptanceDatabaseUrl && !["127.0.0.1", "localhost"].includes(new URL(acceptanceDatabaseUrl).hostname)) throw new Error("The acceptance database must be local and disposable");
const support = acceptanceDatabaseUrl ? { supported: true } : await getEmbeddedPostgresTestSupport();
if (!support.supported) console.warn(`Managed-account database tests unavailable: ${support.reason}`);
(support.supported ? describe : describe.skip)("provider-neutral account sync", () => {
  let db: ReturnType<typeof createDb>;
  let cleanup: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    if (acceptanceDatabaseUrl) { db = createDb(acceptanceDatabaseUrl); return; }
    const database = await startEmbeddedPostgresTestDatabase("pilibala-aggregator-sync-"); db = createDb(database.connectionString); cleanup = database.cleanup;
  }, 90_000);
  afterAll(async () => { await cleanup?.(); });
  async function fixture(provider: "arcade" | "executor" | "open-connector" = "executor") {
    const [company] = await db.insert(companies).values({ name: "Aggregator sync test", issuePrefix: randomUUID().slice(0, 6).toUpperCase() }).returning();
    const userId = randomUUID();
    await db.insert(companyMemberships).values({ companyId: company.id, principalType: "user", principalId: userId, membershipRole: "admin", status: "active" });
    const [application] = await db.insert(toolApplications).values({ companyId: company.id, applicationKey: randomUUID(), name: provider, type: "mcp_http", metadata: { sourceTemplateKey: provider } }).returning();
    const [connection] = await db.insert(toolConnections).values({ companyId: company.id, applicationId: application.id, uid: randomUUID(), name: `${provider} gateway`, transport: "mcp_remote", authKind: "none", credentialPolicy: "shared", status: "active", enabled: true, config: { sourceTemplateKey: provider, url: provider === "arcade" ? "https://api.arcade.dev/mcp/test" : provider === "open-connector" ? "https://broker.example/mcp" : "https://executor.example/mcp", ...(provider === "executor" ? { managementUrl: "https://executor.example/team/integrations" } : {}) } }).returning();
    await db.insert(connectionGrants).values({ companyId: company.id, connectionId: connection.id, kind: "organization", status: "active", isDefault: true });
    if (provider === "open-connector") {
      // The enrolled broker gateway carries a vault-backed runtime token, like S5a saves.
      const key = await secretService(db).create(company.id, { name: "Broker runtime token", provider: "local_encrypted", value: "broker-runtime-token" }, { userId });
      await db.update(toolConnections).set({ authKind: "api_key", credentialRefs: [{ name: "authorization", secretId: key.id, placement: "header", key: "Authorization", prefix: "Bearer " }], credentialSecretRefs: [{ secretId: key.id, configPath: "credentials.authorization", versionSelector: "latest" }] }).where(eq(toolConnections.id, connection.id));
      await secretService(db).createBinding({ companyId: company.id, secretId: key.id, targetType: "tool_connection", targetId: connection.id, configPath: "credentials.authorization" });
    }
    const names = provider === "executor" ? ["integrations"] : provider === "open-connector" ? [] : ["Notion.ListPages"];
    if (names.length) await db.insert(toolCatalogEntries).values(names.map(toolName => ({ companyId: company.id, connectionId: connection.id, name: toolName, toolName, versionHash: "v1", status: "active" as const, riskLevel: "read" as const })));
    let accounts = [{ integration: "notion", owner: "user", connection: "Work", lastHealth: { status: "healthy", checkedAt: Date.now() } }];
    let fail = false;
    let partial = false;
    const calls: { url: string; method: string; name?: string; authorization?: string }[] = [];
    const access = toolAccessService(db, { remoteHttpRequest: async (url, init) => {
      const rpc = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: String(url), method: init.method ?? "GET", name: rpc?.params?.name, authorization: new Headers(init.headers).get("Authorization") ?? undefined });
      if (rpc?.method === "tools/list") return Response.json({ jsonrpc: "2.0", id: rpc.id, result: { tools: names.map(name => ({ name, inputSchema: { type: "object" } })) } });
      if (fail) return new Response("upstream error with private token", { status: 401 });
      if (!rpc) return Response.json({ items: String(url).includes("/v1/tools") ? [{ qualified_name: names[0], toolkit: { name: "Notion" }, requirements: { met: true, authorization: { provider_id: "notion", token_status: "completed" } } }] : [{ id: "arcade-work", provider_id: "notion", user_id: "arcade-user", connection_status: "active", provider_user_info: { email: "Work" } }] });
      return Response.json({ jsonrpc: "2.0", id: rpc.id, result: { structuredContent: { items: accounts, hasMore: partial, nextOffset: partial ? 0 : null } } });
    } });
    return { company, connection, actor: { actorType: "user" as const, actorId: userId }, access, calls, disconnect: () => { accounts = []; }, fail: () => { fail = true; }, partial: () => { partial = true; } };
  }
  async function sync(f: Awaited<ReturnType<typeof fixture>>) {
    await f.access.syncAggregatorApps(f.connection.id, true, f.actor);
    let result = await f.access.listAggregatorApps(f.connection.id, f.actor);
    await vi.waitFor(async () => { result = await f.access.listAggregatorApps(f.connection.id, f.actor); expect(result.sync.status).not.toBe("syncing"); }, { timeout: 5000 });
    return result;
  }
  it("replays the account migrations without losing observations or weakening company boundaries", async () => {
    const f = await fixture();
    await sync(f);
    const before = await db.select().from(toolConnectionAppSnapshots).where(eq(toolConnectionAppSnapshots.connectionId, f.connection.id));
    for (const name of ["0295_public_captain_cross", "0296_stiff_thaddeus_ross"]) {
      const migration = await readFile(new URL(`../../../packages/db/src/migrations/${name}.sql`, import.meta.url), "utf8");
      for (const statement of migration.split("--> statement-breakpoint")) await db.execute(sql.raw(statement));
    }
    expect(await db.select().from(toolConnectionAppSnapshots).where(eq(toolConnectionAppSnapshots.connectionId, f.connection.id))).toEqual(before);
    const other = await fixture();
    await expect(db.insert(toolConnectionAppSnapshots).values({ companyId: other.company.id, connectionId: f.connection.id,
      userId: other.actor.actorId, credentialKey: "different", toolkit: "notion", status: "connected", accounts: [] })).rejects.toThrow();
  });
  it("imports and reconciles Executor accounts without new executable connections or access grants", async () => {
    const f = await fixture();
    const grants = await db.select().from(connectionGrants).where(eq(connectionGrants.connectionId, f.connection.id));
    expect((await sync(f)).apps[0]).toMatchObject({ provider: "executor", appSlug: "notion", status: "connected" });
    expect(await db.select().from(toolConnections).where(eq(toolConnections.companyId, f.company.id))).toHaveLength(1);
    expect(await db.select().from(connectionGrants).where(eq(connectionGrants.connectionId, f.connection.id))).toEqual(grants);
    f.disconnect();
    expect((await sync(f)).apps.flatMap(app => app.accounts)).toHaveLength(0);
  });
  it("imports the OpenConnector broker's bound services over its REST API, never the gateway MCP", async () => {
    // The stub must precede fixture(): the accounts service captures fetch at creation.
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === "/v1/connections") return Response.json({ success: true, data: [
        // The broker's /v1/connections vocabulary is "active" | "reauth_required", never "connected".
        { service: "gmail", status: "active", connectionName: "acc-gmail-1", accountLabel: "yikuai@gmail.com" },
        { service: "gmail", status: "reauth_required", connectionName: "acc-gmail-2" },
        { service: "weixin_bot", status: "active", connectionName: "acc-weixin-1" },
      ] });
      return new Response("unexpected broker call", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const f = await fixture("open-connector");
    try {
      expect((await f.access.listAggregatorApps(f.connection.id, f.actor)).discovery.availability).toBe("available");
      const result = await sync(f);
      const gmail = result.apps.find(app => app.appSlug === "gmail");
      expect(gmail).toMatchObject({ provider: "open-connector", toolkit: "gmail", status: "connected", appName: "Gmail" });
      expect(gmail?.accounts.map(account => [account.id, account.status])).toEqual([["acc-gmail-1", "ACTIVE"], ["acc-gmail-2", "UNVERIFIED"]]);
      expect(gmail?.accounts[0]).toMatchObject({ alias: "yikuai@gmail.com" });
      expect(result.apps.find(app => app.toolkit === "weixin_bot")?.appSlug).toBe("weixin-bot");
      expect(f.calls).toHaveLength(0);
    } finally { vi.unstubAllGlobals(); }
  });
  it("attaches the recorded binder to broker accounts and leaves pre-migration bindings unattributed (G3)", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === "/v1/connections") return Response.json({ success: true, data: [
        { id: "bc-1", service: "gmail", status: "active", connectionName: "acc-gmail-1", accountLabel: "yikuai@gmail.com" },
        { id: "bc-2", service: "github", status: "active", providerAccountId: "octocat@users.noreply.github.com" },
      ] });
      return new Response("unexpected broker call", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const f = await fixture("open-connector");
    try {
      // A recorded bind: very bound the Gmail account after this feature shipped.
      await db.insert(toolConnectionAccountBinds).values({ companyId: f.company.id, connectionId: f.connection.id,
        service: "gmail", accountKey: "bc-1", boundByUserId: f.actor.actorId, boundByLabel: "very" });
      // The GitHub row has no bind record: a pre-migration binding must stay unattributed, not error.
      const result = await sync(f);
      const gmail = result.apps.find(app => app.toolkit === "gmail");
      const github = result.apps.find(app => app.toolkit === "github");
      expect(gmail?.accounts[0]).toMatchObject({ id: "acc-gmail-1", alias: "yikuai@gmail.com", boundByUserId: f.actor.actorId, boundByLabel: "very" });
      expect(github?.accounts[0]).toMatchObject({ id: "bc-2", alias: "octocat@users.noreply.github.com" });
      expect(github?.accounts[0]).not.toHaveProperty("boundByLabel");
      // The stored snapshot carries the attribution so later reads need no rejoin.
      const [snapshot] = await db.select().from(toolConnectionAppSnapshots)
        .where(eq(toolConnectionAppSnapshots.connectionId, f.connection.id));
      expect(snapshot.accounts.find(account => account.id === "acc-gmail-1")).toMatchObject({ boundByLabel: "very" });
    } finally { vi.unstubAllGlobals(); }
  });
  it.each(["fail", "partial"] as const)("retains stale observations after %s and isolates users, gateways and credential changes", async failure => {
    const f = await fixture(); await sync(f); f[failure]();
    const result = await sync(f);
    expect(result.sync.status).toBe("error");
    expect(result.apps[0].accounts).toHaveLength(1);
    expect(result.apps[0].errorAt).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain("private token");
    expect((await f.access.listAggregatorApps(f.connection.id, { actorType: "user", actorId: randomUUID() })).apps).toHaveLength(0);
    const other = await fixture(); expect((await other.access.listAggregatorApps(other.connection.id, other.actor)).apps).toHaveLength(0);
    await db.update(toolConnections).set({ config: { ...f.connection.config, url: "https://executor.example/rotated" } }).where(eq(toolConnections.id, f.connection.id));
    expect((await f.access.listAggregatorApps(f.connection.id, f.actor)).apps).toHaveLength(0);
  });
  it("emits app_linked once when a synced account first becomes connected, not on every re-sync", async () => {
    const f = await fixture();
    const linked = () => track.mock.calls.filter(([name]) => name === "connection.app_linked");
    track.mockClear();
    await sync(f);
    await sync(f);
    expect(linked()).toEqual([["connection.app_linked", { provider: "executor", app: "notion" }]]);
    f.disconnect();
    await sync(f);
    expect(linked()).toHaveLength(1);
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/executor\.example|Work/);
  });
  it("reports unsupported Executor inventory without trying arbitrary tools", async () => {
    const f = await fixture(); await sync(f); f.calls.length = 0; await db.update(toolCatalogEntries).set({ status: "disabled" }).where(eq(toolCatalogEntries.connectionId, f.connection.id));
    expect((await f.access.syncAggregatorApps(f.connection.id, true, f.actor)).discovery.availability).toBe("unsupported");
    expect(f.calls).toHaveLength(0);
    expect((await f.access.listAggregatorApps(f.connection.id, f.actor)).apps[0].freshness).toBe("stale");
  });
  it("reuses an existing Arcade API key and secret-backed user header without extra sync setup", async () => {
    const f = await fixture("arcade");
    const key = await secretService(db).create(f.company.id, { name: "Arcade project", provider: "local_encrypted", value: "existing-key" }, { userId: f.actor.actorId });
    const user = await secretService(db).create(f.company.id, { name: "Arcade user", provider: "local_encrypted", value: "arcade-user" }, { userId: f.actor.actorId });
    await db.update(toolConnections).set({ authKind: "api_key", credentialRefs: [
      { name: "authorization", secretId: key.id, placement: "header", key: "Authorization", prefix: "Bearer " },
      { name: "headers.Arcade-User-ID", secretId: user.id, placement: "header", key: "Arcade-User-ID", prefix: "" },
    ], credentialSecretRefs: [
      { secretId: key.id, configPath: "credentials.authorization", versionSelector: "latest" },
      { secretId: user.id, configPath: "headers.Arcade-User-ID", versionSelector: "latest" },
    ] }).where(eq(toolConnections.id, f.connection.id));
    for (const [secretId, configPath] of [[key.id, "credentials.authorization"], [user.id, "headers.Arcade-User-ID"]]) await secretService(db).createBinding({ companyId: f.company.id, secretId, targetType: "tool_connection", targetId: f.connection.id, configPath });
    expect((await f.access.listAggregatorApps(f.connection.id, f.actor)).discovery.availability).toBe("available");
    expect((await sync(f)).apps[0]).toMatchObject({ provider: "arcade", appSlug: "notion" });
    expect(f.calls.filter(call => call.method === "GET").every(call => call.authorization === "Bearer existing-key")).toBe(true);
  });

  it("keeps optional Arcade discovery credentials in the vault, uses them only for discovery, and invalidates rotation", async () => {
    const f = await fixture("arcade");
    expect((await f.access.listAggregatorApps(f.connection.id, f.actor)).discovery.availability).toBe("setup_required");
    await f.access.configureArcadeDiscovery(f.connection.id, { apiKey: "project-discovery-key", userId: "arcade-user" }, f.actor);
    const result = await sync(f);
    expect(result.apps[0]).toMatchObject({ provider: "arcade", appSlug: "notion" });
    const [saved] = await db.select().from(toolConnections).where(eq(toolConnections.id, f.connection.id));
    expect(JSON.stringify(saved)).not.toContain("project-discovery-key");
    expect(saved.credentialSecretRefs).toHaveLength(0);
    expect(f.calls.filter(call => call.method === "POST").every(call => call.authorization !== "Bearer project-discovery-key")).toBe(true);
    expect(f.calls.filter(call => call.method === "GET").every(call => call.authorization === "Bearer project-discovery-key")).toBe(true);
    const metadata = (saved.config.aggregatorDiscovery as Record<string, { secretId: string }>)[f.actor.actorId];
    await secretService(db).rotateCurrentUserSecretValue(f.company.id, f.actor.actorId, metadata.secretId, { value: "rotated-discovery-key" }, { userId: f.actor.actorId });
    expect((await f.access.listAggregatorApps(f.connection.id, f.actor)).apps).toHaveLength(0);
    expect(await db.select().from(toolConnectionAppSnapshots).where(eq(toolConnectionAppSnapshots.connectionId, f.connection.id))).toHaveLength(1);
    expect((await sync(f)).apps[0].accounts).toHaveLength(1);
    expect(f.calls.filter(call => call.method === "GET").at(-1)?.authorization).toBe("Bearer rotated-discovery-key");
  });
  it("rejects optional sync configuration by ordinary members and agents", async () => {
    const f = await fixture("arcade");
    const memberId = randomUUID();
    await db.insert(companyMemberships).values({ companyId: f.company.id, principalType: "user", principalId: memberId, membershipRole: "member", status: "active" });
    const app = express(); app.use(express.json());
    app.use((req, _res, next) => { req.actor = req.headers["x-test-agent"] ? { type: "agent", agentId: randomUUID(), companyId: f.company.id } : { type: "board", userId: memberId, source: "session", isInstanceAdmin: false, companyIds: [f.company.id] }; next(); });
    app.use("/api", toolAccessRoutes(db)); app.use(errorHandler);
    for (const agent of [false, true]) {
      const response = await request(app).put(`/api/tool-connections/${f.connection.id}/aggregator/discovery`).set("x-test-agent", agent ? "yes" : "").send({ apiKey: "not-saved", userId: "arcade-user" });
      expect(response.status).toBe(403);
    }
    const [saved] = await db.select().from(toolConnections).where(eq(toolConnections.id, f.connection.id));
    expect(saved.config.aggregatorDiscovery).toBeUndefined();
  });

  it("enforces company membership and connection-manager access on all generic endpoints", async () => {
    const f = await fixture("arcade");
    const app = express(); app.use(express.json());
    let viewingUser = randomUUID();
    app.use((req, _res, next) => { req.actor = { type: "board", userId: viewingUser, source: "session", isInstanceAdmin: false, companyIds: viewingUser === f.actor.actorId ? [f.company.id] : [] }; next(); });
    app.use("/api", toolAccessRoutes(db)); app.use(errorHandler);
    for (const path of ["/aggregator/apps", "/aggregator/apps/sync", "/aggregator/apps/refresh", "/aggregator/discovery"]) {
      const endpoint = `/api/tool-connections/${f.connection.id}${path}`;
      const response = path.endsWith("discovery") ? await request(app).put(endpoint).send({ apiKey: "no", userId: "no" }) : path.endsWith("apps") ? await request(app).get(endpoint) : await request(app).post(endpoint).send({});
      expect([403, 404]).toContain(response.status);
    }
    viewingUser = f.actor.actorId;
    await request(app).get(`/api/tool-connections/${f.connection.id}/aggregator/apps`).expect(200).expect("Cache-Control", "private, no-store");
  });

  it("lets a read-only member read the open-connector broker inventory via the GET read path, but not sync it (AMB-556)", async () => {
    const f = await fixture("open-connector");
    const viewerId = randomUUID();
    await db.insert(companyMemberships).values({ companyId: f.company.id, principalType: "user", principalId: viewerId, membershipRole: "viewer", status: "active" });
    const app = express(); app.use(express.json());
    app.use((req, _res, next) => { req.actor = { type: "board", userId: viewerId, source: "session", isInstanceAdmin: false, companyIds: [f.company.id] }; next(); });
    app.use("/api", toolAccessRoutes(db)); app.use(errorHandler);
    const base = `/api/tool-connections/${f.connection.id}`;
    // The broker inventory read is caller-scoped, so the member's own view loads
    // without the manager-only sync POST that read-only members cannot call.
    const response = await request(app).get(`${base}/aggregator/apps`).expect(200).expect("Cache-Control", "private, no-store");
    expect(response.body.provider).toBe("open-connector");
    expect(response.body.discovery.availability).toBe("available");
    await request(app).post(`${base}/aggregator/apps/sync`).send({}).expect(403);
    await request(app).post(`${base}/aggregator/apps/refresh`).send({}).expect(403);
    await request(app).put(`${base}/aggregator/discovery`).send({ apiKey: "no", userId: "no" }).expect(403);
  });
});
