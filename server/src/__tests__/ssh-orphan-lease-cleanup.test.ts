import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { agents, companies, createDb, environmentLeases, environments, heartbeatRuns, issues } from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

const sshCalls = vi.hoisted(() => ({ scripts: [] as string[], stdout: "pilibala-ssh-run-stop matched=0 remaining=0\n" }));
vi.mock("@pilibalaai/adapter-utils/ssh", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pilibalaai/adapter-utils/ssh")>();
  return {
    ...actual,
    runSshCommand: vi.fn(async (_config: unknown, script: string) => {
      sshCalls.scripts.push(script);
      return { stdout: sshCalls.stdout, stderr: "" };
    }),
  };
});

const { getConversationOwnershipBlocker } = await import("../services/conversation-continuation.js");
const { heartbeatService } = await import("../services/heartbeat.js");

const support = await getEmbeddedPostgresTestSupport();
const suite = support.supported ? describe : describe.skip;

// AMB-564: a remote (SSH) run was cancelled after a server restart. Recovery
// moved its SSH lease to `pending_cleanup`, but the SSH driver had no cleanup,
// so every sweep failed, the lease never settled, and the task's continuation
// stayed blocked with "execution_owner_active" and no recovery action.
suite("orphaned SSH run lease cleanup", () => {
  let db!: ReturnType<typeof createDb>;
  let temporary: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  const companyId = randomUUID();
  const agentId = randomUUID();
  const environmentId = randomUUID();
  const sshConfig = { host: "192.0.2.10", port: 22, username: "amber", remoteWorkspacePath: "/home/amber/.claude",
    privateKey: null, knownHosts: null, strictHostKeyChecking: false, useHostAuth: true };

  beforeAll(async () => {
    temporary = await startEmbeddedPostgresTestDatabase("pilibala-ssh-orphan-lease-cleanup-");
    db = createDb(temporary.connectionString);
    await db.insert(companies).values({ id: companyId, name: "Pilibala", issuePrefix: "SSH",
      requireBoardApprovalForNewAgents: false });
    await db.insert(agents).values({ id: agentId, companyId, name: "Remote", role: "engineer", status: "idle",
      adapterType: "claude_local", adapterConfig: {}, runtimeConfig: {}, permissions: {} });
    await db.insert(environments).values({ id: environmentId, name: "M600", driver: "ssh", status: "active",
      config: sshConfig });
  }, 60_000);

  beforeEach(async () => {
    sshCalls.scripts.length = 0;
    sshCalls.stdout = "pilibala-ssh-run-stop matched=0 remaining=0\n";
    await db.delete(environmentLeases);
    await db.delete(heartbeatRuns);
    await db.delete(issues);
  });

  afterAll(async () => {
    await temporary?.cleanup();
  });

  /** The stored state of AMB-564: a cancelled remote run whose SSH lease is
   * stuck in `pending_cleanup` with its retry attempts used up. */
  async function seedStuckRemoteRun() {
    const issueId = randomUUID();
    await db.insert(issues).values({ id: issueId, companyId, title: "Remote task" });
    const runId = randomUUID();
    await db.insert(heartbeatRuns).values({ id: runId, companyId, agentId, invocationSource: "on_demand",
      status: "cancelled", runtimeMode: "legacy", nextEventSeq: 1, finishedAt: new Date(),
      processHostHash: "remote", contextSnapshot: { issueId },
      runnerProfileJson: { adapterDispatch: { adapterType: "claude_local" } } });
    const leaseId = randomUUID();
    const providerLeaseId = `ssh://amber@${sshConfig.host}:22/home/amber/.claude`;
    await db.insert(environmentLeases).values({ id: leaseId, companyId, environmentId, heartbeatRunId: runId,
      status: "pending_cleanup", cleanupStatus: "failed", failureReason: "pending_cleanup_retry", releasedAt: new Date(),
      leasePolicy: "ephemeral", provider: "ssh", providerLeaseId,
      metadata: { driver: "ssh", host: sshConfig.host, port: 22, username: "amber",
        remoteCwd: "/home/amber/.claude", remoteWorkspacePath: "/home/amber/.claude",
        pendingCleanupRetryAttempts: 6, pendingCleanupRetryCapWarned: true, pendingCleanupRetryAfterMs: 0,
        pendingCleanupInFlight: false } });
    return { issueId, runId, leaseId, providerLeaseId };
  }

  async function lease(id: string) {
    const [row] = await db.select().from(environmentLeases).where(eq(environmentLeases.id, id));
    return row!;
  }

  it("settles the stuck lease with a stop receipt and unblocks the task, deleting nothing", async () => {
    const { issueId, runId, leaseId, providerLeaseId } = await seedStuckRemoteRun();
    expect(await getConversationOwnershipBlocker(db, companyId, issueId)).toMatchObject({
      runId, cause: "execution_owner_active" });

    await heartbeatService(db).sweepPendingCleanupLeases();

    expect(sshCalls.scripts).toHaveLength(1);
    expect(sshCalls.scripts[0]).toContain(`rid='${runId}'`);
    expect(sshCalls.scripts[0]).not.toMatch(/\brm\b/);
    const settled = await lease(leaseId);
    expect(settled).toMatchObject({ status: "expired", cleanupStatus: "success" });
    expect(settled.metadata?.remoteExecutionTermination).toMatchObject({
      schema: "pilibala.remote-termination.v1", runId, leaseId, provider: "ssh", providerLeaseId, state: "stopped" });
    expect(await getConversationOwnershipBlocker(db, companyId, issueId)).toBeNull();
  });

  it("keeps the lease and the block when the remote host cannot prove the run stopped", async () => {
    const { issueId, runId, leaseId } = await seedStuckRemoteRun();
    sshCalls.stdout = "pilibala-ssh-run-stop matched=1 remaining=1\n";

    await heartbeatService(db).sweepPendingCleanupLeases();

    expect(await lease(leaseId)).toMatchObject({ status: "pending_cleanup", cleanupStatus: "failed" });
    expect(await getConversationOwnershipBlocker(db, companyId, issueId)).toMatchObject({ runId });
  });

  it("refuses to stop anything when the environment now points at another host", async () => {
    const { leaseId } = await seedStuckRemoteRun();
    await db.update(environmentLeases).set({ metadata: { driver: "ssh", host: "192.0.2.99", port: 22, username: "amber",
      pendingCleanupRetryAfterMs: 0, pendingCleanupInFlight: false } }).where(eq(environmentLeases.id, leaseId));

    await heartbeatService(db).sweepPendingCleanupLeases();

    expect(sshCalls.scripts).toHaveLength(0);
    expect((await lease(leaseId)).status).toBe("pending_cleanup");
  });
});
