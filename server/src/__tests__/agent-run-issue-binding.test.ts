import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  activityLog,
  agents,
  companies,
  createDb,
  EMBEDDED_POSTGRES_TEST_TIMEOUT_MS,
  heartbeatRuns,
  issues,
  type Db,
} from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { actorMiddleware } from "../middleware/auth.js";
import { errorHandler } from "../middleware/error-handler.js";
import { createLocalAgentJwt } from "../agent-auth-jwt.js";

const support = await getEmbeddedPostgresTestSupport();

describe.skipIf(!support.supported)("agent run ↔ issue task-context write binding (AMB-553 R1)", () => {
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: Db;
  beforeAll(async () => {
    vi.stubEnv("PILIBALA_AGENT_JWT_SECRET", "test-run-issue-binding-secret");
    database = await startEmbeddedPostgresTestDatabase("pilibala-run-issue-binding");
    db = createDb(database.connectionString);
    await db.execute(sql`set client_min_messages = warning`);
  }, EMBEDDED_POSTGRES_TEST_TIMEOUT_MS);
  afterAll(async () => {
    vi.unstubAllEnvs();
    await db?.$client.end();
    await database?.cleanup();
  });
  beforeEach(async () => {
    await db.execute(sql`truncate table companies restart identity cascade`);
  });

  // Probe app: the binding check lives in the actor boundary, so it fires
  // BEFORE these routes; reaching a probe means the write was allowed.
  function probeApp() {
    const app = express();
    app.use(express.json());
    app.use(actorMiddleware(db, { deploymentMode: "authenticated", resolveSession: async () => null }));
    app.patch("/api/issues/:id", (_req, res) => res.json({ ok: true }));
    app.post("/api/issues/:id/comments", (_req, res) => res.status(201).json({ ok: true }));
    app.put("/api/issues/:id/documents/:key", (_req, res) => res.json({ ok: true }));
    app.post("/api/issues/:id/blocked-by", (_req, res) => res.status(201).json({ ok: true }));
    app.use(errorHandler);
    return app;
  }

  async function seedWithRun(contextSnapshot: Record<string, unknown> | null) {
    const [company] = await db.insert(companies).values({ name: "Binding", issuePrefix: "BND" }).returning();
    const [agent] = await db.insert(agents).values({ companyId: company.id, name: "Bound agent", adapterType: "hermes_local", status: "running" }).returning();
    const [issueA] = await db.insert(issues).values({ companyId: company.id, title: "Own task", issueNumber: 1, identifier: "BND-1" }).returning();
    const [issueB] = await db.insert(issues).values({ companyId: company.id, title: "Other task", issueNumber: 2, identifier: "BND-2" }).returning();
    const [run] = await db.insert(heartbeatRuns).values({
      companyId: company.id, agentId: agent.id, issueId: issueA.id,
      status: "running", runtimeMode: "legacy", contextSnapshot,
    }).returning();
    const token = createLocalAgentJwt(agent.id, company.id, "hermes_local", run.id, null)!;
    return { company, agent, issueA, issueB, run, token };
  }

  it("rejects a cross-issue task-context write from a run bound to another issue", async () => {
    const { issueA, issueB, token } = await seedWithRun(null);
    await request(probeApp()).patch(`/api/issues/${issueB.id}`).set("Authorization", `Bearer ${token}`).expect(403);
    await request(probeApp()).post(`/api/issues/${issueB.id}/comments`)
      .set("Authorization", `Bearer ${token}`).send({ body: "misdelivered report" }).expect(403);
    await request(probeApp()).put(`/api/issues/${issueB.id}/documents/plan`)
      .set("Authorization", `Bearer ${token}`).send({ body: "x" }).expect(403);
    // The run's own task keeps working…
    await request(probeApp()).patch(`/api/issues/${issueA.id}`).set("Authorization", `Bearer ${token}`).expect(200);
    await request(probeApp()).post(`/api/issues/${issueA.id}/comments`)
      .set("Authorization", `Bearer ${token}`).send({ body: "own task" }).expect(201);
    // …and relation surfaces stay unbound: authorized cross-task ops keep working.
    await request(probeApp()).post(`/api/issues/${issueB.id}/blocked-by`)
      .set("Authorization", `Bearer ${token}`).expect(201);
    // Every rejection is auditable against the exact target.
    const rows = await db.select().from(activityLog).where(eq(activityLog.action, "auth.agent_run_issue_mismatch"));
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.details).toMatchObject({ targetIssueId: issueB.id });
  });

  it("does not bind a run that carries linked issues but no bound task", async () => {
    const { company, agent, issueB } = await seedWithRun(null);
    // A run whose wake context carries only linked issues (no bound task) is
    // not task-bound: previous behavior applies.
    const [linkedRun] = await db.insert(heartbeatRuns).values({
      companyId: company.id, agentId: agent.id, status: "running", runtimeMode: "legacy",
      contextSnapshot: { issueIds: [randomUUID(), "not-a-uuid"] },
    }).returning();
    const linkedToken = createLocalAgentJwt(agent.id, company.id, "hermes_local", linkedRun.id, null)!;
    await request(probeApp()).patch(`/api/issues/${issueB.id}`).set("Authorization", `Bearer ${linkedToken}`).expect(200);
  });

  it("exempts the wake context's linked issues and rejects anything outside the scope", async () => {
    const { company, agent, issueA, issueB, run, token } = await seedWithRun(null);
    const [issueC] = await db.insert(issues).values({ companyId: company.id, title: "Third task", issueNumber: 3, identifier: "BND-3" }).returning();
    await db.update(heartbeatRuns).set({ contextSnapshot: { issueId: issueA.id, issueIds: [issueA.id, issueB.id] } }).where(eq(heartbeatRuns.id, run.id));
    // Linked wake issues are writable…
    await request(probeApp()).post(`/api/issues/${issueB.id}/comments`)
      .set("Authorization", `Bearer ${token}`).send({ body: "linked issue" }).expect(201);
    await request(probeApp()).patch(`/api/issues/${issueA.id}`).set("Authorization", `Bearer ${token}`).expect(200);
    // …but anything outside bound + linked is not.
    await request(probeApp()).post(`/api/issues/${issueC.id}/comments`)
      .set("Authorization", `Bearer ${token}`).send({ body: "x" }).expect(403);
  });

  it("leaves runs without a bound task unscoped (conversation runs)", async () => {
    const { company, agent, issueB } = await seedWithRun(null);
    const [freeRun] = await db.insert(heartbeatRuns).values({
      companyId: company.id, agentId: agent.id, status: "running", runtimeMode: "legacy",
    }).returning();
    const freeToken = createLocalAgentJwt(agent.id, company.id, "hermes_local", freeRun.id, null)!;
    await request(probeApp()).patch(`/api/issues/${issueB.id}`).set("Authorization", `Bearer ${freeToken}`).expect(200);
    await request(probeApp()).post(`/api/issues/${issueB.id}/comments`)
      .set("Authorization", `Bearer ${freeToken}`).send({ body: "x" }).expect(201);
  });

  it("never binds reads", async () => {
    const { issueB, token } = await seedWithRun(null);
    const app = express();
    app.use(express.json());
    app.use(actorMiddleware(db, { deploymentMode: "authenticated", resolveSession: async () => null }));
    app.get("/api/issues/:id/comments", (_req, res) => res.json({ ok: true }));
    app.use(errorHandler);
    await request(app).get(`/api/issues/${issueB.id}/comments`).set("Authorization", `Bearer ${token}`).expect(200);
  });
});
