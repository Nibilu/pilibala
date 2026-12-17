import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, companies, createDb, heartbeatRunEvents, heartbeatRuns, issues } from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "../../__tests__/helpers/embedded-postgres.js";
import { PROCESS_IDENTITY_RECORDED } from "../native-local-process-stop.js";
import { LEGACY_HANDOFF_CLEANUP_INTENT } from "./case-handoff-lifecycle.js";
import {
  persistHeartbeatRunProcessMetadata,
  persistHeartbeatRunProcessMetadataWithCleanupIntent,
  retryTransientRunWrite,
} from "./run-lifecycle.js";

const support = await getEmbeddedPostgresTestSupport();
const companyId = "30000000-0000-4000-8000-000000000001";
const agentId = "30000000-0000-4000-8000-000000000002";
const issueId = "30000000-0000-4000-8000-000000000003";
const predecessorRunId = "30000000-0000-4000-8000-000000000004";
const runId = "30000000-0000-4000-8000-000000000005";
const terminalRunId = "30000000-0000-4000-8000-000000000006";
type Tx = ReturnType<typeof createDb>;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!support.supported)("spawn process identity persistence", () => {
  let temporary: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;
  let other: ReturnType<typeof createDb>;

  beforeAll(async () => {
    temporary = await startEmbeddedPostgresTestDatabase("pilibala-process-identity-");
    db = createDb(temporary.connectionString);
    other = createDb(temporary.connectionString);
    await db.insert(companies).values({ id: companyId, name: "Identity", issuePrefix: "PID" });
    await db.insert(agents).values({ id: agentId, companyId, name: "Identity agent" });
    await db.insert(issues).values({ id: issueId, companyId, title: "Retry me" });
    await db.insert(heartbeatRuns).values([
      { id: predecessorRunId, companyId, agentId, issueId, scopeKind: "issue", status: "failed" },
      { id: runId, companyId, agentId, issueId, scopeKind: "issue", status: "running", retryOfRunId: predecessorRunId,
        runtimeMode: "legacy", controllerBootId: "10000000-0000-4000-8000-00000000b001" },
      { id: terminalRunId, companyId, agentId, issueId, scopeKind: "issue", status: "succeeded",
        runtimeMode: "legacy", controllerBootId: "10000000-0000-4000-8000-00000000b001" },
    ]);
  });

  afterAll(async () => {
    await temporary?.cleanup();
  });

  // A user Retry spawned the provider while another transaction held a parent
  // row (the issue or predecessor run) FOR UPDATE. Writing the identity
  // and then reserving the event sequence updated the run row twice, and the
  // second UPDATE re-checked heartbeat_runs' foreign keys (KEY SHARE on those
  // parents; the event row's own agent/company keys are checked either way). It waited behind the holder and then failed, so the live run
  // ended as native_session_interrupted.
  it.each([
    ["issue", (tx: Tx) => tx.select({ id: issues.id }).from(issues).where(eq(issues.id, issueId))],
    ["predecessor run", (tx: Tx) => tx.select({ id: heartbeatRuns.id }).from(heartbeatRuns).where(eq(heartbeatRuns.id, predecessorRunId))],
  ] as const)("records identity without waiting on a transaction holding the %s FOR UPDATE", async (_label, lockParent) => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let locked!: () => void;
    const holding = new Promise<void>((resolve) => { locked = resolve; });
    const holder = other.transaction(async (tx) => {
      await lockParent(tx as unknown as Tx).for("update");
      locked();
      await released;
    });
    await holding;
    try {
      const pid = 40_000 + Math.floor(Math.random() * 1000);
      const persisted = persistHeartbeatRunProcessMetadata(db, runId, {
        pid, processGroupId: null, startedAt: new Date().toISOString(), targetKind: "remote",
      });
      const outcome = await Promise.race([
        persisted.then((run) => ({ run }), (error: unknown) => ({ error })),
        sleep(3_000).then(() => "blocked" as const),
      ]);
      expect(outcome).not.toBe("blocked");
      expect(outcome).not.toHaveProperty("error");
      const run = (outcome as { run: typeof heartbeatRuns.$inferSelect | null }).run;
      expect(run).toMatchObject({ id: runId, processPid: pid, processHostHash: "remote" });
      // The cases share one run; select this write's event by its reserved sequence.
      const [event] = await db.select().from(heartbeatRunEvents).where(and(
        eq(heartbeatRunEvents.runId, runId),
        eq(heartbeatRunEvents.seq, Number(run!.nextEventSeq) - 1),
      ));
      expect(event).toMatchObject({ eventType: PROCESS_IDENTITY_RECORDED });
      expect(event?.payload).toMatchObject({ processPid: pid, targetKind: "remote" });
    } finally {
      release();
      await holder;
    }
  }, 30_000);
});

describe.skipIf(!support.supported)("legacy spawn identity with same-commit cleanup intent", () => {
  let temporary: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;
  let other: ReturnType<typeof createDb>;

  beforeAll(async () => {
    temporary = await startEmbeddedPostgresTestDatabase("pilibala-process-identity-");
    db = createDb(temporary.connectionString);
    other = createDb(temporary.connectionString);
    await db.insert(companies).values({ id: companyId, name: "Identity", issuePrefix: "PID" });
    await db.insert(agents).values({ id: agentId, companyId, name: "Identity agent" });
    await db.insert(issues).values({ id: issueId, companyId, title: "Retry me" });
    await db.insert(heartbeatRuns).values([
      { id: runId, companyId, agentId, issueId, scopeKind: "issue", status: "running",
        runtimeMode: "legacy", controllerBootId: "10000000-0000-4000-8000-00000000b001" },
      { id: terminalRunId, companyId, agentId, issueId, scopeKind: "issue", status: "succeeded",
        runtimeMode: "legacy", controllerBootId: "10000000-0000-4000-8000-00000000b001" },
    ]);
  });

  afterAll(async () => {
    await temporary?.cleanup();
  });

  // The fork's legacy local dispatch commits the case-handoff cleanup intent
  // in the same transaction as the spawn identity. Reserving each event
  // sequence with its own UPDATE made the second UPDATE re-check the run
  // row's foreign keys (KEY SHARE on the issue row). While the first AMB-477
  // progress publication's supersession snapshot held that issue row FOR
  // UPDATE and then waited for the run row, the two transactions formed a
  // cycle and PostgreSQL killed the publication worker; the unknown-delivery
  // state then head-of-line blocked the whole DM lane. One run-row UPDATE
  // reserves both sequences, so the write never needs the issue row's lock.
  it("commits identity and cleanup intent without waiting on the issue FOR UPDATE", async () => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let locked!: () => void;
    const holding = new Promise<void>((resolve) => { locked = resolve; });
    const holder = other.transaction(async (tx) => {
      await tx.select({ id: issues.id }).from(issues).where(eq(issues.id, issueId)).for("update");
      locked();
      await released;
    });
    await holding;
    try {
      const pid = 45_000 + Math.floor(Math.random() * 1000);
      const persisted = persistHeartbeatRunProcessMetadataWithCleanupIntent(db, {
        runId, issueId, controllerBootId: "10000000-0000-4000-8000-00000000b001", scratch: null,
        meta: { pid, processGroupId: pid + 1, startedAt: new Date().toISOString(), targetKind: "remote" },
      });
      const outcome = await Promise.race([
        persisted.then((run) => ({ run }), (error: unknown) => ({ error })),
        sleep(3_000).then(() => "blocked" as const),
      ]);
      expect(outcome).not.toBe("blocked");
      expect(outcome).not.toHaveProperty("error");
      const run = (outcome as { run: typeof heartbeatRuns.$inferSelect | null }).run;
      expect(run).toMatchObject({ id: runId, processPid: pid, processGroupId: pid + 1, processHostHash: "remote" });
      // Both events share the one UPDATE: contiguous sequences, identity first.
      const events = await db.select().from(heartbeatRunEvents)
        .where(and(eq(heartbeatRunEvents.runId, runId)))
        .then((rows) => rows.sort((a, b) => a.seq - b.seq));
      const identity = events.find((event) => event.eventType === PROCESS_IDENTITY_RECORDED);
      const intent = events.find((event) => event.eventType === LEGACY_HANDOFF_CLEANUP_INTENT);
      expect(identity).toBeDefined();
      expect(intent).toBeDefined();
      expect(intent!.seq).toBe(identity!.seq + 1);
      expect(identity!.payload).toMatchObject({ processPid: pid, targetKind: "remote" });
      expect(intent!.payload).toMatchObject({
        issueId, controllerBootId: "10000000-0000-4000-8000-00000000b001", processPid: pid, processGroupId: pid + 1,
      });
      expect(intent!.payload).toMatchObject({ schema: "pilibala.legacy-case-handoff-cleanup-intent.v1" });
    } finally {
      release();
      await holder;
    }
  }, 30_000);

  it("still records the identity without the cleanup intent when the run cannot qualify", async () => {
    const pid = 46_000 + Math.floor(Math.random() * 1000);
    const run = await persistHeartbeatRunProcessMetadataWithCleanupIntent(db, {
      runId: terminalRunId, issueId, controllerBootId: "10000000-0000-4000-8000-00000000b001", scratch: null,
      meta: { pid, processGroupId: null, startedAt: new Date().toISOString(), targetKind: "remote" },
    });
    expect(run).toMatchObject({ id: terminalRunId, processPid: pid });
    const events = await db.select().from(heartbeatRunEvents)
      .where(and(eq(heartbeatRunEvents.runId, terminalRunId)))
      .then((rows) => rows.sort((a, b) => a.seq - b.seq));
    expect(events.at(-1)).toMatchObject({ eventType: PROCESS_IDENTITY_RECORDED });
    expect(events.some((event) => event.eventType === LEGACY_HANDOFF_CLEANUP_INTENT)).toBe(false);
  });
});

describe("transient run write retry", () => {
  it("retries a deadlock victim and rethrows other failures", async () => {
    let calls = 0;
    await expect(retryTransientRunWrite(async () => {
      calls += 1;
      if (calls < 3) throw Object.assign(new Error("Failed query"), { cause: { code: "40P01" } });
      return "persisted";
    })).resolves.toBe("persisted");
    expect(calls).toBe(3);
    await expect(retryTransientRunWrite(async () => {
      throw Object.assign(new Error("Failed query"), { cause: { code: "23505" } });
    })).rejects.toThrow("Failed query");
  });
});
