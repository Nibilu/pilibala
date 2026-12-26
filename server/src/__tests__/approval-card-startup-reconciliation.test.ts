import { resolveExternalTestDatabaseUrl } from "./helpers/external-test-database.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, approvals, companies, createDb, heartbeatRuns, authUsers } from "@pilibalaai/db";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./helpers/embedded-postgres.js";
import {
  cardWaiterIds,
  closeOrphanedPendingToolApprovalCards,
  isToolApprovalPayload,
  waitersAllDead,
} from "../services/approvals-startup-reconciliation.js";

// AMB-532 R1: a restart kills the in-process tool-approval wait loop, so the
// AMB-528 close-out cannot fire; the startup sweep closes what it left behind.
const support = await getEmbeddedPostgresTestSupport();
const suite = support.supported ? describe : describe.skip;

suite("approval card startup reconciliation (AMB-532 R1)", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  let companyId = "", agentId = "", userId = "";
  let deadRunId = "", runningRunId = "";

  const toolPayload = (extra: Record<string, unknown> = {}) => ({
    gateway: "acpx", requestId: `acpx:edit-approval-${Math.floor(Math.random() * 1e6)}`, ...extra,
  });

  async function insertCard(payload: Record<string, unknown>) {
    const [row] = await db.insert(approvals).values({
      companyId, type: "request_board_approval", status: "pending", payload,
    } as typeof approvals.$inferInsert).returning();
    return row!;
  }

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("pilibala-approval-reconcile-");
    db = createDb(resolveExternalTestDatabaseUrl("PILIBALA_APPROVAL_RECONCILE_TEST_DATABASE_URL") ?? tempDb.connectionString);
    companyId = randomUUID(); agentId = randomUUID(); userId = randomUUID();
    await db.insert(authUsers).values({ id: userId, name: "Board", email: `${userId}@example.test`,
      emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await db.insert(companies).values({ id: companyId, name: "Pilibala", issuePrefix: "APR",
      requireBoardApprovalForNewAgents: false, defaultResponsibleUserId: userId });
    await db.insert(agents).values({ id: agentId, companyId, name: "Coder", role: "engineer", status: "idle",
      adapterType: "pilibala_runner", adapterConfig: {}, runtimeConfig: { heartbeat: { maxConcurrentRuns: 1 } }, permissions: {} });
    deadRunId = randomUUID();
    runningRunId = randomUUID();
    await db.insert(heartbeatRuns).values([
      { id: deadRunId, companyId, agentId, status: "interrupted" },
      { id: runningRunId, companyId, agentId, status: "running" },
    ]);
  }, 60_000);

  afterAll(async () => { await db?.$client.end({ timeout: 1 }); await tempDb?.cleanup(); });

  it("closes tool cards whose waiters are all dead, spares live/ambiguous ones", async () => {
    const closedDead = await insertCard(toolPayload({ waiters: [deadRunId] }));
    const sparedRunning = await insertCard(toolPayload({ waiters: [runningRunId] }));
    const closedGone = await insertCard(toolPayload({ waiters: [randomUUID()] }));
    const sparedNonTool = await insertCard({ runId: deadRunId });
    const sparedNoWaiter = await insertCard(toolPayload());
    const closedLegacy = await insertCard(toolPayload({ runId: deadRunId }));
    delete (closedLegacy.payload as Record<string, unknown>).waiters;

    const result = await closeOrphanedPendingToolApprovalCards(db);
    expect(result.closed).toBe(3);

    const statusOf = async (id: string) =>
      (await db.select({ status: approvals.status, decisionNote: approvals.decisionNote })
        .from(approvals).where(eq(approvals.id, id)))[0];

    const deadRow = await statusOf(closedDead.id);
    expect(deadRow?.status).toBe("cancelled");
    expect(deadRow?.decisionNote).toContain("startup reconciliation");
    expect((await statusOf(sparedRunning.id))?.status).toBe("pending");
    expect((await statusOf(closedGone.id))?.status).toBe("cancelled");
    expect((await statusOf(sparedNonTool.id))?.status).toBe("pending");
    expect((await statusOf(sparedNoWaiter.id))?.status).toBe("pending");
    expect((await statusOf(closedLegacy.id))?.status).toBe("cancelled");

    // Idempotent: a second pass closes nothing further.
    expect((await closeOrphanedPendingToolApprovalCards(db)).closed).toBe(0);
  }, 60_000);

  it("pure helpers: waiter extraction, tool identity, dead-waiter rule", () => {
    expect(cardWaiterIds({ waiters: ["a", "a", "b"] })).toEqual(["a", "b"]);
    expect(cardWaiterIds({ runId: "r1" })).toEqual(["r1"]);
    expect(cardWaiterIds({})).toEqual([]);
    expect(cardWaiterIds({ waiters: ["", 42, "c"] })).toEqual(["c"]);
    expect(isToolApprovalPayload({ gateway: "acpx" })).toBe(true);
    expect(isToolApprovalPayload({ requestId: "r" })).toBe(true);
    expect(isToolApprovalPayload({ runId: "r" })).toBe(false);
    expect(waitersAllDead([], () => "running")).toBe(false);
    expect(waitersAllDead(["x"], () => undefined)).toBe(true);
    expect(waitersAllDead(["x", "y"], (id) => (id === "y" ? "running" : "failed"))).toBe(false);
    expect(waitersAllDead(["x", "y"], () => "cancelled")).toBe(true);
  });
});
