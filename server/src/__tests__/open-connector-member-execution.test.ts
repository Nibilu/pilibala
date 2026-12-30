import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { agents, companies, companyMemberships, createDb, heartbeatRuns, issues, toolConnections } from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { toolAccessService } from "../services/tool-access.js";
import { createToolGatewayService } from "../services/tool-gateway.js";

const support = await getEmbeddedPostgresTestSupport();
const actor = { actorType: "user" as const, actorId: "oc-member-user", actorSource: "local_implicit" as const };
const tool = (name: string) => ({ name, description: name, inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } });

/**
 * AMB-561 — an agent's OpenConnector broker call carries its responsible
 * user's broker token only when the member-authorization resolver grants it;
 * otherwise the company credential (shared accounts only) is kept.
 */
(support.supported ? describe : describe.skip)("OpenConnector broker member execution through the gateway", () => {
  let fixture: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;
  let keyDir: string;
  beforeAll(async () => {
    keyDir = await mkdtemp(join(tmpdir(), "oc-member-secrets-"));
    vi.stubEnv("PILIBALA_SECRETS_MASTER_KEY_FILE", join(keyDir, "key"));
    fixture = await startEmbeddedPostgresTestDatabase("oc-member-exec-");
    db = createDb(fixture.connectionString);
  }, 30000);
  afterAll(async () => {
    await db?.$client.end();
    await fixture?.cleanup();
    vi.unstubAllEnvs();
    if (keyDir) await rm(keyDir, { recursive: true, force: true });
  });

  it("swaps in the member token for authorized calls and keeps the company token otherwise", async () => {
    const [org] = await db.insert(companies).values({ name: `OC ${randomUUID()}`, issuePrefix: `O${randomUUID().slice(0, 5)}` }).returning();
    await db.insert(companyMemberships).values({ companyId: org.id, principalType: "user", principalId: actor.actorId, status: "active", membershipRole: "admin" });
    const calls: Array<{ authorization: string | null; arguments: unknown }> = [];
    const send = async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.method === "initialize") return Response.json({ id: body.id, result: { protocolVersion: "2025-06-18" } }, { headers: { "Mcp-Session-Id": `s-${randomUUID()}` } });
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (body.method === "tools/call") calls.push({ authorization: new Headers(init.headers).get("authorization"), arguments: body.params?.arguments });
      return Response.json({ id: body.id, result: body.method === "tools/list" ? { tools: [tool("execute_action"), tool("list_apps")] } : { content: [{ type: "text", text: "ok" }] } });
    };
    const service = toolAccessService(db, { deploymentMode: "local_trusted", deploymentExposure: "private", remoteHttpEndpointLookup: async () => [{ address: "8.8.8.8", family: 4 }], remoteHttpRequest: send });
    const connected = await service.connectGalleryApp(org.id, { galleryKey: "executor", connectionMethodKey: "mcp", link: "https://broker.example.test/mcp", authMode: "bearer", credentialValues: { "credentials.authorization": "company-key" } }, actor);
    await service.finishGalleryAppConnection(org.id, connected.connectionId, { enabledCatalogEntryIds: connected.catalog.map((entry) => entry.id), askFirstCatalogEntryIds: [], access: "all_agents" }, actor);
    const [row] = await db.select().from(toolConnections).where(eq(toolConnections.id, connected.connectionId));
    await db.update(toolConnections).set({ config: { ...row.config, sourceTemplateKey: "open-connector" } })
      .where(and(eq(toolConnections.id, connected.connectionId), eq(toolConnections.companyId, org.id)));

    const [agent] = await db.insert(agents).values({ companyId: org.id, name: "Mailer", role: "engineer", adapterType: "process", adapterConfig: {}, runtimeConfig: {} }).returning();
    const [issue] = await db.insert(issues).values({ companyId: org.id, title: "Send mail", assigneeAgentId: agent.id }).returning();
    const [run] = await db.insert(heartbeatRuns).values({ companyId: org.id, agentId: agent.id, issueId: issue.id, scopeKind: "issue", invocationSource: "on_demand", status: "running", responsibleUserId: actor.actorId, contextSnapshot: { issueId: issue.id } }).returning();

    const resolver = vi.fn(async (input: { agentId: string | null | undefined; responsibleUserId: string | null | undefined; toolName: string; parameters: unknown }) => {
      const actionId = (input.parameters as { actionId?: string } | null)?.actionId ?? "";
      return input.agentId === agent.id && input.responsibleUserId === actor.actorId && actionId.startsWith("gmail.") ? "Bearer member-key" : null;
    });
    const gateway = createToolGatewayService(db, { deploymentMode: "local_trusted", deploymentExposure: "private", remoteHttpRequest: send, brokerMemberAuthorization: resolver });
    const session = await gateway.createSession({ companyId: org.id, agentId: agent.id, runId: run.id, issueId: issue.id });
    const tools = await gateway.listToolsForSession(session.token);
    const execute = tools.find((entry) => entry.upstreamToolName === "execute_action")!;
    expect(execute).toBeTruthy();
    const call = (parameters: unknown) => gateway.executeTool({ sessionToken: session.token, tool: execute.name, parameters, idempotencyKey: randomUUID() });

    await call({ actionId: "gmail.send_email", input: {} });
    await call({ actionId: "tavily.search", input: {} });
    expect(calls.map((entry) => entry.authorization)).toEqual(["Bearer member-key", "Bearer company-key"]);
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ agentId: agent.id, responsibleUserId: actor.actorId, toolName: "execute_action" }));

    // A non-broker connection never consults the member resolver.
    resolver.mockClear();
    await db.update(toolConnections).set({ config: { ...row.config, sourceTemplateKey: "executor" } })
      .where(and(eq(toolConnections.id, connected.connectionId), eq(toolConnections.companyId, org.id)));
    await call({ actionId: "gmail.send_email", input: {} });
    expect(resolver).not.toHaveBeenCalled();
    expect(calls.at(-1)?.authorization).toBe("Bearer company-key");
  }, 60000);
});
