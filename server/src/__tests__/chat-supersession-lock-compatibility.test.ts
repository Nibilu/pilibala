import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, chatPublications, companies, createDb, heartbeatRuns, issues } from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { createChatPublicationReplacement } from "../services/chat-channels/publication-replacement.js";

const support = await getEmbeddedPostgresTestSupport();
const companyId = "31000000-0000-4000-8000-000000000001";
const agentId = "31000000-0000-4000-8000-000000000002";
const issueId = "31000000-0000-4000-8000-000000000003";
const endpointId = "31000000-0000-4000-8000-000000000004";
const conversationId = "31000000-0000-4000-8000-000000000005";
const runId = "31000000-0000-4000-8000-000000000006";
const terminalRunId = "31000000-0000-4000-8000-00000000000a";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The transaction handle `db.transaction` hands its callback, not the full pool client. */
type Tx = Parameters<Parameters<ReturnType<typeof createDb>["transaction"]>[0]>[0];

describe.skipIf(!support.supported)("run ownership milestone supersession lock compatibility", () => {
  let temporary: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;
  let other: ReturnType<typeof createDb>;

  const publication = (progressState: "queued" | "working", run = runId) =>
    ({
      id: "31000000-0000-4000-8000-000000000007",
      companyId,
      endpointId,
      conversationId,
      issueId,
      commentId: null,
      idempotencyKey: `run:${run}:${progressState}:${endpointId}`,
      payload: { progressState },
      state: "streaming",
      attempts: 1,
    }) as unknown as typeof chatPublications.$inferSelect;

  const supersessionReasonFor = async (progressState: "queued" | "working", run = runId) => {
    const { runOwnershipMilestoneSupersessionReason } = createChatPublicationReplacement(db, {
      endpointRecord: async () => null,
      authorizeRetainedChatSourcePublication: async () => true,
    });
    return runOwnershipMilestoneSupersessionReason(publication(progressState, run));
  };

  beforeAll(async () => {
    temporary = await startEmbeddedPostgresTestDatabase("pilibala-supersession-locks-");
    db = createDb(temporary.connectionString);
    other = createDb(temporary.connectionString);
    await db.insert(companies).values({ id: companyId, name: "Supersession", issuePrefix: "SUP" });
    await db.insert(agents).values({ id: agentId, companyId, name: "Supersession agent" });
    await db.insert(issues).values({ id: issueId, companyId, title: "Supersession locks" });
    await db.insert(heartbeatRuns).values([
      { id: runId, companyId, agentId, issueId, scopeKind: "issue", status: "running", contextSnapshot: { issueId } },
      { id: terminalRunId, companyId, agentId, issueId, scopeKind: "issue", status: "succeeded", contextSnapshot: { issueId } },
    ]);
  });

  afterAll(async () => {
    await temporary?.cleanup();
  });

  it("keeps suppressing an obsolete progress update for a terminal run", async () => {
    expect(await supersessionReasonFor("queued", terminalRunId))
      .toBe("Run reached a terminal state before progress delivery");
  });

  // A second UPDATE of the run row in one transaction re-checks the row's
  // foreign keys (KEY SHARE on the issue row). The supersession snapshot must
  // hold that issue row with FOR NO KEY UPDATE: a plain FOR UPDATE deadlocked
  // with exactly that re-check while the re-checking transaction held the run
  // row the snapshot was waiting for (AMB-477, 2026-12-16 14:54:27).
  it("does not deadlock with a transaction updating the run row twice", async () => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let runLocked!: () => void;
    const runLockHeld = new Promise<void>((resolve) => { runLocked = resolve; });
    let requestSecondUpdate!: (secondUpdate: (tx: Tx) => Promise<void>) => void;
    const secondUpdateGate = new Promise<(tx: Tx) => Promise<void>>((resolve) => {
      requestSecondUpdate = resolve;
    });
    let holderError: unknown = null;
    const holder = other.transaction(async (tx) => {
      // The first UPDATE of the run row takes its row lock without any parent
      // foreign-key re-check.
      await tx.update(heartbeatRuns).set({ updatedAt: new Date() }).where(eq(heartbeatRuns.id, runId));
      runLocked();
      const secondUpdate = await secondUpdateGate;
      await secondUpdate(tx);
      await released;
    }).catch((error: unknown) => { holderError = error; });
    await runLockHeld;

    // The snapshot takes the issue row (NO KEY UPDATE) and then waits for the
    // run row this holder transaction is holding.
    const snapshotOutcome = supersessionReasonFor("queued").then(
      (reason) => ({ reason }),
      (error: unknown) => ({ error }),
    );
    // Let the snapshot reach its run-row lock wait.
    await sleep(500);
    // The second UPDATE re-checks the issue-row foreign key (KEY SHARE): with
    // the snapshot's FOR NO KEY UPDATE this is granted; a plain FOR UPDATE
    // would deadlock the pair instead.
    await requestSecondUpdate(async (tx) => {
      await tx.update(heartbeatRuns).set({ updatedAt: new Date() }).where(eq(heartbeatRuns.id, runId));
    });
    // Releasing the holder commits its transaction and frees the run row, so
    // the snapshot completes.
    release();
    const outcome = await Promise.race([
      snapshotOutcome,
      sleep(5_000).then(() => "blocked" as const),
    ]);
    await holder;
    expect(holderError).toBeNull();
    expect(outcome).not.toBe("blocked");
    expect(outcome).not.toHaveProperty("error");
    expect((outcome as { reason: string | null }).reason).toBeNull();
  }, 30_000);
});
