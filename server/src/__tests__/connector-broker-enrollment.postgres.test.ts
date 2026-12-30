import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { companies, connectorBrokerEnrollments, createDb, toolApplications, toolConnections } from "@pilibalaai/db";
import { createConnectorBrokerEnrollment, type ConnectorBrokerToolAccess } from "../services/tool-access/connector-broker/enrollment.js";
import { ConnectorBrokerClientError, type ConnectorBrokerClient, type ConnectorBrokerTokenSummary } from "../services/tool-access/connector-broker/broker-client.js";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

const support = await getEmbeddedPostgresTestSupport();
const describePostgres = support.supported ? describe : describe.skip;

function tokenSummary(input: { id: string; name: string; scope: string }): ConnectorBrokerTokenSummary {
  return { id: input.id, name: input.name, scope: input.scope, allowConnect: true, createdAt: new Date().toISOString() };
}

function fakeBroker() {
  const client = {
    baseUrl: "https://broker.example.test",
    health: vi.fn(async () => ({ ok: true as const })),
    listTokens: vi.fn(async (): Promise<ConnectorBrokerTokenSummary[]> => []),
    createToken: vi.fn(async (input: { name: string; scope?: string; allowConnect?: boolean }) => ({
      token: `oct_${randomUUID()}`,
      record: tokenSummary({ id: randomUUID(), name: input.name, scope: input.scope ?? "" }),
    })),
    revokeToken: vi.fn(async (id: string) => ({ id, revoked: true as const })),
  };
  return client satisfies ConnectorBrokerClient;
}

function fakeToolAccess() {
  const access = {
    connectGalleryApp: vi.fn(async (
      ..._args: Parameters<ConnectorBrokerToolAccess["connectGalleryApp"]>
    ) => ({
      connectionId: randomUUID(),
      catalog: [
        { id: randomUUID(), status: "active" },
        { id: randomUUID(), status: "active" },
        { id: randomUUID(), status: "quarantined" },
      ],
    })),
    finishGalleryAppConnection: vi.fn(async (
      ..._args: Parameters<ConnectorBrokerToolAccess["finishGalleryAppConnection"]>
    ) => ({})),
    reconnectGalleryApp: vi.fn(async (
      ..._args: Parameters<ConnectorBrokerToolAccess["reconnectGalleryApp"]>
    ) => ({})),
    checkConnectionHealth: vi.fn(async (
      ..._args: Parameters<ConnectorBrokerToolAccess["checkConnectionHealth"]>
    ) => ({ connection: null, runtimeSlot: null })),
  };
  return access as typeof access & ConnectorBrokerToolAccess;
}

describePostgres("connector broker enrollment", () => {
  let db: ReturnType<typeof createDb>;
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;

  const delays: number[] = [];
  const env: Record<string, string> = {};

  function build(companyId: string, broker: ConnectorBrokerClient, toolAccess = fakeToolAccess()) {
    const service = createConnectorBrokerEnrollment(db, toolAccess, {
      now: () => new Date(),
      delay: async (ms) => {
        delays.push(ms);
      },
      env,
      createBrokerClient: () => broker,
    });
    return { service, toolAccess };
  }

  async function seedCompany(): Promise<string> {
    const companyId = randomUUID();
    await db.insert(companies).values({
      id: companyId,
      name: `Broker enrollment ${companyId.slice(0, 6)}`,
      issuePrefix: `BRK${companyId.slice(0, 6).toUpperCase()}`,
    });
    return companyId;
  }

  async function seedVerifiedConnection(companyId: string): Promise<string> {
    const applicationId = randomUUID();
    await db.insert(toolApplications).values({
      id: applicationId,
      companyId,
      applicationKey: "open-connector",
      name: "OpenConnector Broker",
      type: "mcp_http",
      status: "active",
      metadata: { sourceTemplateKey: "open-connector" },
    });
    const connectionId = randomUUID();
    const stamp = new Date();
    await db.insert(toolConnections).values({
      id: connectionId,
      companyId,
      applicationId,
      name: "OpenConnector Broker",
      uid: `pilibala/open-connector-${connectionId.slice(0, 8)}`,
      transport: "mcp_remote",
      authKind: "api_key",
      status: "active",
      enabled: true,
      config: { sourceTemplateKey: "open-connector", connectionMethodKey: "mcp", url: "https://connector.pilibala.in/mcp" },
      transportConfig: {},
      credentialRefs: [],
      credentialSecretRefs: [],
      healthStatus: "ok",
      healthCheckedAt: stamp,
      updatedAt: stamp,
    });
    return connectionId;
  }

  async function row(companyId: string) {
    const [found] = await db
      .select()
      .from(connectorBrokerEnrollments)
      .where(eq(connectorBrokerEnrollments.companyId, companyId))
      .limit(1);
    return found!;
  }

  beforeAll(async () => {
    database = await startEmbeddedPostgresTestDatabase("pilibala-connector-broker-");
    db = createDb(database.connectionString);
  }, 30_000);
  afterAll(async () => {
    await db?.$client.end({ timeout: 5 });
    await database?.cleanup();
  });

  it("waits for credentials and escalates the missing admin token only once", async () => {
    const companyId = await seedCompany();
    const broker = fakeBroker();
    const { service } = build(companyId, broker);
    delete env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN;
    const snapshot = await service.ensureEnrollment(companyId, { trigger: "manual" });
    expect(snapshot.state).toBe("waiting_credentials");
    expect(broker.health).not.toHaveBeenCalled();
    const first = await row(companyId);
    expect(first.escalatedFailureKey).toBe("waiting_credentials");
    await service.ensureEnrollment(companyId, { trigger: "manual" });
    const second = await row(companyId);
    expect(second.escalatedAt?.getTime()).toBe(first.escalatedAt?.getTime());
  });

  it("mints one scoped allowConnect token and creates the connection once across concurrent triggers", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const broker = fakeBroker();
    const { service, toolAccess } = build(companyId, broker);
    const [first, second, third] = await Promise.all([
      service.ensureEnrollment(companyId, { trigger: "read" }),
      service.ensureEnrollment(companyId, { trigger: "read" }),
      service.ensureEnrollment(companyId, { trigger: "read" }),
    ]);
    expect(broker.createToken).toHaveBeenCalledTimes(1);
    expect(broker.createToken).toHaveBeenCalledWith({
      name: `pilibala-${companyId.slice(0, 8)}`,
      scope: `pilibala-${companyId.slice(0, 8)}`,
      allowConnect: true,
    });
    expect(toolAccess.connectGalleryApp).toHaveBeenCalledTimes(1);
    expect(toolAccess.finishGalleryAppConnection).toHaveBeenCalledTimes(1);
    expect(toolAccess.finishGalleryAppConnection.mock.calls[0]![2]).toMatchObject({ access: "all_agents" });
    expect(first.state).toBe("enrolled");
    expect(second.state).toBe("enrolled");
    expect(third.state).toBe("enrolled");
    const stored = await row(companyId);
    expect(stored.brokerScope).toBe(`pilibala-${companyId.slice(0, 8)}`);
    expect(stored.connectionId).toBeTruthy();
  });

  it("reuses a healthy enrollment without minting or rewriting the credential", async () => {
    const companyId = await seedCompany();
    const connectionId = await seedVerifiedConnection(companyId);
    const tokenId = randomUUID();
    const broker = fakeBroker();
    broker.listTokens.mockResolvedValue([tokenSummary({ id: tokenId, name: `pilibala-${companyId.slice(0, 8)}`, scope: `pilibala-${companyId.slice(0, 8)}` })]);
    const { service, toolAccess } = build(companyId, broker);
    await db.insert(connectorBrokerEnrollments).values({
      companyId,
      status: "enrolled",
      connectionId,
      brokerTokenId: tokenId,
      brokerScope: `pilibala-${companyId.slice(0, 8)}`,
    });
    await service.ensureEnrollment(companyId, { trigger: "read" });
    expect(broker.createToken).not.toHaveBeenCalled();
    expect(broker.revokeToken).not.toHaveBeenCalled();
    expect(toolAccess.reconnectGalleryApp).not.toHaveBeenCalled();
  });

  it("rotates a dead stored credential by revoking and minting, then rewrites the connection", async () => {
    const companyId = await seedCompany();
    const connectionId = await seedVerifiedConnection(companyId);
    const staleTokenId = randomUUID();
    const broker = fakeBroker();
    broker.listTokens.mockResolvedValue([tokenSummary({ id: staleTokenId, name: `pilibala-${companyId.slice(0, 8)}`, scope: `pilibala-${companyId.slice(0, 8)}` })]);
    const { service, toolAccess } = build(companyId, broker);
    await db.insert(connectorBrokerEnrollments).values({
      companyId,
      status: "error",
      connectionId,
      brokerTokenId: staleTokenId,
      brokerScope: `pilibala-${companyId.slice(0, 8)}`,
    });
    const snapshot = await service.rotate(companyId, { reason: "test" });
    expect(snapshot.state).toBe("enrolled");
    expect(broker.createToken).toHaveBeenCalledTimes(1);
    expect(broker.revokeToken).toHaveBeenCalledWith(staleTokenId);
    expect(toolAccess.reconnectGalleryApp).toHaveBeenCalledTimes(1);
    const [, , input] = toolAccess.reconnectGalleryApp.mock.calls[0]!;
    expect(Object.keys(input.credentialValues)).toEqual(["credentials.authorization"]);
    expect(String(Object.values(input.credentialValues)[0])).toMatch(/^oct_/);
    const stored = await row(companyId);
    expect(stored.lastRotationAt).toBeTruthy();
    expect(stored.brokerTokenId).not.toBe(staleTokenId);
  });

  it("recreates the managed connection after it was archived instead of failing forever", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const connectionId = await seedVerifiedConnection(companyId);
    await db.update(toolConnections).set({ status: "archived", enabled: false }).where(eq(toolConnections.id, connectionId));
    const staleTokenId = randomUUID();
    const broker = fakeBroker();
    broker.listTokens.mockResolvedValue([tokenSummary({ id: staleTokenId, name: `pilibala-${companyId.slice(0, 8)}`, scope: `pilibala-${companyId.slice(0, 8)}` })]);
    const { service, toolAccess } = build(companyId, broker);
    // The tool-access guard refuses to reconnect an archived row, so a naive
    // reconnect keeps the enrollment stuck in error with backoff (AMB-556).
    toolAccess.reconnectGalleryApp.mockRejectedValue(new Error("Archived app connections cannot be reconnected"));
    await db.insert(connectorBrokerEnrollments).values({
      companyId,
      status: "error",
      lastError: "Archived app connections cannot be reconnected",
      connectionId,
      brokerTokenId: staleTokenId,
      brokerScope: `pilibala-${companyId.slice(0, 8)}`,
    });
    const snapshot = await service.ensureEnrollment(companyId, { trigger: "manual" });
    expect(snapshot.state).toBe("enrolled");
    expect(toolAccess.reconnectGalleryApp).not.toHaveBeenCalled();
    expect(toolAccess.connectGalleryApp).toHaveBeenCalledTimes(1);
    expect(broker.revokeToken).toHaveBeenCalledWith(staleTokenId);
    expect(broker.createToken).toHaveBeenCalledTimes(1);
    const stored = await row(companyId);
    expect(stored.status).toBe("enrolled");
    expect(stored.connectionId).toBeTruthy();
    expect(stored.connectionId).not.toBe(connectionId);
  });

  it("re-enrolling never revokes a member's subject token that shares the company scope (AMB-561)", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const connectionId = await seedVerifiedConnection(companyId);
    await db.update(toolConnections).set({ status: "archived", enabled: false }).where(eq(toolConnections.id, connectionId));
    const scope = `pilibala-${companyId.slice(0, 8)}`;
    const memberTokenId = randomUUID();
    const orphanGatewayTokenId = randomUUID();
    const staleTokenId = randomUUID();
    const broker = fakeBroker();
    // Members' tokens live in the company scope since AMB-561 and may be listed first.
    broker.listTokens.mockResolvedValue([
      { ...tokenSummary({ id: memberTokenId, name: `${scope}-u-member01`, scope }), subjectId: "user:member-1" },
      tokenSummary({ id: orphanGatewayTokenId, name: scope, scope }),
      tokenSummary({ id: staleTokenId, name: scope, scope }),
    ]);
    const { service } = build(companyId, broker);
    await db.insert(connectorBrokerEnrollments).values({
      companyId,
      status: "enrolled",
      connectionId,
      brokerTokenId: staleTokenId,
      brokerScope: scope,
    });
    const snapshot = await service.ensureEnrollment(companyId, { trigger: "manual" });
    expect(snapshot.state).toBe("enrolled");
    expect(broker.revokeToken).not.toHaveBeenCalledWith(memberTokenId);
    // Every subject-less gateway token in the scope is ours and its value is lost: all retire.
    expect(broker.revokeToken).toHaveBeenCalledWith(staleTokenId);
    expect(broker.revokeToken).toHaveBeenCalledWith(orphanGatewayTokenId);
    expect(broker.createToken).toHaveBeenCalledTimes(1);
  });

  it("retries transient failures at most 3 attempts with 1s/2s backoff and throttles read triggers", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const broker = fakeBroker();
    broker.listTokens.mockRejectedValue(new ConnectorBrokerClientError("broker_unavailable", "HTTP 503", 503, true));
    const { service } = build(companyId, broker);
    const snapshot = await service.ensureEnrollment(companyId, { trigger: "read" });
    expect(snapshot.state).toBe("error");
    expect(broker.listTokens).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([1_000, 2_000]);
    const first = await row(companyId);
    expect(first.failureCount).toBe(1);
    expect(first.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 30_000); // ~1m
    // A later read trigger inside the backoff window stays silent.
    await service.ensureEnrollment(companyId, { trigger: "read" });
    expect(broker.listTokens).toHaveBeenCalledTimes(3);
    // A manual retry bypasses the throttle; the next backoff step is 5m.
    const retried = await service.retry(companyId);
    expect(retried.state).toBe("error");
    expect(broker.listTokens).toHaveBeenCalledTimes(6);
    const second = await row(companyId);
    expect(second.failureCount).toBe(2);
    expect(second.nextAttemptAt!.getTime()).toBeGreaterThan(first.nextAttemptAt!.getTime());
  });

  it("pauses and resumes the automatic enrollment", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const broker = fakeBroker();
    const { service } = build(companyId, broker);
    await service.pause(companyId, { userId: "operator-1" });
    expect((await row(companyId)).paused).toBe(true);
    await service.ensureEnrollment(companyId, { trigger: "read" });
    expect(broker.health).not.toHaveBeenCalled();
    await service.resume(companyId, { userId: "operator-1" });
    const snapshot = await service.ensureEnrollment(companyId, { trigger: "read" });
    expect(snapshot.state).toBe("enrolled");
    expect(broker.listTokens).toHaveBeenCalled();
  });

  it("escalates three consecutive non-auth health failures exactly once", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const broker = fakeBroker();
    const { service, toolAccess } = build(companyId, broker);
    const connection = { id: randomUUID(), companyId, config: { sourceTemplateKey: "open-connector" } };
    const failure = { code: "mcp_remote_http_error", message: "Broker MCP returned 502 Bad Gateway" };
    await service.handleConnectionHealthOutcome({ connection, outcome: "failed", failure });
    await service.handleConnectionHealthOutcome({ connection, outcome: "failed", failure });
    let stored = await row(companyId);
    expect(stored.consecutiveHealthFailures).toBe(2);
    expect(stored.escalatedFailureKey).toBeNull();
    await service.handleConnectionHealthOutcome({ connection, outcome: "failed", failure });
    stored = await row(companyId);
    expect(stored.escalatedFailureKey).toBe("health:mcp_remote_http_error");
    // Non-auth failures never rotate the credential.
    expect(broker.createToken).not.toHaveBeenCalled();
    expect(toolAccess.reconnectGalleryApp).not.toHaveBeenCalled();
    // A success clears the counters and the escalation.
    await service.handleConnectionHealthOutcome({ connection, outcome: "ok" });
    stored = await row(companyId);
    expect(stored.consecutiveHealthFailures).toBe(0);
    expect(stored.escalatedFailureKey).toBeNull();
    expect(stored.status).toBe("enrolled");
    // Non-broker connections never touch the enrollment state.
    const before = await row(companyId);
    await service.handleConnectionHealthOutcome({
      connection: { id: randomUUID(), companyId, config: { sourceTemplateKey: "github" } },
      outcome: "failed",
      failure,
    });
    expect(await row(companyId)).toEqual(before);
  });

  it("manual restore creates the gateway connection from a pasted token without an admin credential (G6)", async () => {
    const companyId = await seedCompany();
    const broker = fakeBroker();
    const { service, toolAccess } = build(companyId, broker);
    delete env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN;
    const snapshot = await service.manualRestore(companyId, { token: "oc_pasted" });
    expect(snapshot.state).toBe("enrolled");
    expect(toolAccess.connectGalleryApp).toHaveBeenCalledTimes(1);
    const [, input] = toolAccess.connectGalleryApp.mock.calls[0]!;
    expect(input.credentialValues).toEqual({ "credentials.authorization": "oc_pasted" });
    // The broker console origin is derived client-side from the MCP URL
    // (aggregatorManagementUrl), and connect validation rejects undeclared
    // connection settings — so enrollment sends no managementUrl here.
    expect(input.configValues).toEqual({});
    expect(toolAccess.finishGalleryAppConnection).toHaveBeenCalledTimes(1);
    expect(toolAccess.checkConnectionHealth).toHaveBeenCalled();
    // The broker admin API was never touched: the fallback works while the
    // automation is stuck waiting for credentials.
    expect(broker.listTokens).not.toHaveBeenCalled();
    expect(broker.createToken).not.toHaveBeenCalled();
    const stored = await row(companyId);
    expect(stored.status).toBe("enrolled");
    expect(stored.connectionId).toBe(snapshot.connectionId);
    expect(stored.brokerMcpUrl).toBe("https://connector.pilibala.in/mcp");
    const operations = stored.metadata.operations as Array<{ operation: string }>;
    expect(operations.at(-1)?.operation).toBe("manual_restore");
    expect(stored.metadata.manualRestore).toBe(true);
  });

  it("points a dev-instance connection at the configured broker via serverUrl only", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    env.PILIBALA_CONNECTOR_BROKER_MCP_URL = "https://connector-clip.nibilu.in/mcp";
    try {
      const companyId = await seedCompany();
      const broker = fakeBroker();
      const { service, toolAccess } = build(companyId, broker);
      const snapshot = await service.ensureEnrollment(companyId, { trigger: "manual" });
      expect(snapshot.state).toBe("enrolled");
      expect(toolAccess.connectGalleryApp).toHaveBeenCalledTimes(1);
      const [, input] = toolAccess.connectGalleryApp.mock.calls[0]!;
      // serverUrl is the special-cased allowlisted override; managementUrl is
      // not a declared connection setting and connect validation rejects it.
      expect(input.configValues).toEqual({ serverUrl: "https://connector-clip.nibilu.in/mcp" });
    } finally {
      delete env.PILIBALA_CONNECTOR_BROKER_MCP_URL;
    }
  });

  it("manual restore repairs an existing gateway connection by rewriting its credential (G6)", async () => {
    const companyId = await seedCompany();
    const connectionId = await seedVerifiedConnection(companyId);
    const broker = fakeBroker();
    const { service, toolAccess } = build(companyId, broker);
    await db.insert(connectorBrokerEnrollments).values({
      companyId,
      status: "error",
      lastError: "stuck automation",
      connectionId,
      brokerMcpUrl: "https://connector.pilibala.in/mcp",
    });
    const snapshot = await service.manualRestore(companyId, { token: "oc_pasted" });
    expect(snapshot.state).toBe("enrolled");
    expect(toolAccess.reconnectGalleryApp).toHaveBeenCalledTimes(1);
    const [reconnectConnectionId, , input] = toolAccess.reconnectGalleryApp.mock.calls[0]!;
    expect(reconnectConnectionId).toBe(connectionId);
    expect(input.credentialValues).toEqual({ "credentials.authorization": "oc_pasted" });
    expect(broker.createToken).not.toHaveBeenCalled();
    const stored = await row(companyId);
    expect(stored.status).toBe("enrolled");
    expect(stored.connectionId).toBe(connectionId);
    expect(stored.lastError).toBeNull();
  });

  it("manual restore rejects a pasted MCP URL outside the app's allowed hosts", async () => {
    const companyId = await seedCompany();
    const broker = fakeBroker();
    const { service, toolAccess } = build(companyId, broker);
    await expect(service.manualRestore(companyId, { token: "oc_pasted", mcpUrl: "https://evil.example.test/mcp" }))
      .rejects.toThrow(/does not match the open-connector app's allowed hosts/);
    expect(toolAccess.connectGalleryApp).not.toHaveBeenCalled();
    // Rejected input leaves the enrollment state untouched.
    expect((await row(companyId)).status).toBe("idle");
  });

  it("a healthy manual restore keeps the enrollment enrolled across read triggers without an admin credential (G6)", async () => {
    const companyId = await seedCompany();
    const connectionId = await seedVerifiedConnection(companyId);
    const broker = fakeBroker();
    const { service, toolAccess } = build(companyId, broker);
    delete env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN;
    await db.insert(connectorBrokerEnrollments).values({
      companyId,
      status: "error",
      connectionId,
      brokerMcpUrl: "https://connector.pilibala.in/mcp",
    });
    await service.manualRestore(companyId, { token: "oc_pasted" });
    const before = toolAccess.connectGalleryApp.mock.calls.length;
    const after = await service.ensureEnrollment(companyId, { trigger: "read" });
    expect(after.state).toBe("enrolled");
    expect(toolAccess.connectGalleryApp).toHaveBeenCalledTimes(before);
    expect(broker.listTokens).not.toHaveBeenCalled();
    const stored = await row(companyId);
    expect(stored.status).toBe("enrolled");
    expect(stored.metadata.manualRestore).toBe(true);
  });

  it("self-heals an authentication failure immediately: rotate, rewrite, recheck", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const connectionId = await seedVerifiedConnection(companyId);
    const broker = fakeBroker();
    const { service, toolAccess } = build(companyId, broker);
    await db.insert(connectorBrokerEnrollments).values({
      companyId,
      status: "enrolled",
      connectionId,
      brokerTokenId: randomUUID(),
      brokerScope: `pilibala-${companyId.slice(0, 8)}`,
    });
    const failure = { code: "mcp_remote_http_error", message: "Broker MCP returned 401 Unauthorized" };
    await service.handleConnectionHealthOutcome({
      connection: { id: connectionId, companyId, config: { sourceTemplateKey: "open-connector" } },
      outcome: "failed",
      failure,
    });
    expect(broker.createToken).toHaveBeenCalledTimes(1);
    expect(broker.revokeToken).toHaveBeenCalledTimes(1);
    expect(toolAccess.reconnectGalleryApp).toHaveBeenCalledTimes(1);
    expect(toolAccess.checkConnectionHealth).toHaveBeenCalledTimes(1);
    const stored = await row(companyId);
    expect(stored.consecutiveHealthFailures).toBe(0);
    expect(stored.status).toBe("enrolled");
    expect(stored.lastRotationAt).toBeTruthy();
    // The recheck confirms health, so the inbox stays quiet.
    expect(stored.escalatedFailureKey).toBeNull();
  });
});
