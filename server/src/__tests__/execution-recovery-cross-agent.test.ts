import express from "express";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  agents,
  authUsers,
  companies,
  companyMemberships,
  createDb,
  environmentLeases,
  heartbeatRuns,
  issueRecoveryActions,
  issues,
  nativeRunFinalizations,
  type Db,
} from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import {
  deliverReconciledExecutions,
  markExecutionReconciliation,
  validateExecutionReconciliation,
} from "../services/execution-recovery-resolution.js";
import { issueRoutes } from "../routes/issues.js";
import { errorHandler } from "../middleware/error-handler.js";
import { createStorageService } from "../storage/service.js";
import { createLocalDiskStorageProvider } from "../storage/local-disk-provider.js";
import type { ExecutionReconciliation } from "@pilibalaai/shared";

/**
 * AMB-457B (deliberate fork divergence): an operator reconciliation must stay
 * available after a task reassignment. The terminal source run belongs to the
 * agent that owned the task when it failed; the CURRENT assignee is who
 * continues. The validation used to demand `run.agentId === agentId`, which a
 * reassigned task can never satisfy, dead-ending the panel's reconcile leg
 * (AMB-170). These tests pin the accepted cross-ownership path, every retained
 * rejection, the delivery-side reassignment guard, and the route-level reopen
 * flow for settled automatic no-replay holds.
 */

const support = await getEmbeddedPostgresTestSupport();
(support.supported ? describe : describe.skip)("cross-agent execution reconciliation (AMB-457B)", () => {
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: Db;
  let storageRoot: string;
  const companyId = randomUUID();
  const oldAgentId = randomUUID();
  const newAgentId = randomUUID();
  const userId = randomUUID();

  const seedBase = async () => {
    await db.insert(companies).values({ id: companyId, name: "Cross agent reconcile", issuePrefix: "XAR" })
      .onConflictDoNothing();
    await db.insert(agents).values([
      { id: oldAgentId, companyId, name: "Previous owner", role: "engineer", status: "active", adapterType: "pilibala_runner" },
      { id: newAgentId, companyId, name: "Current assignee", role: "engineer", status: "active", adapterType: "pilibala_runner" },
    ]).onConflictDoNothing();
  };

  type TaskFixture = Awaited<ReturnType<typeof seedReconciledTask>>;
  const seedReconciledTask = async (label: string): Promise<{
    issueId: string; runId: string; action: typeof issueRecoveryActions.$inferSelect;
  }> => {
    await seedBase();
    const issueId = randomUUID();
    const runId = randomUUID();
    await db.insert(issues).values({
      id: issueId, companyId, identifier: `XAR-${label}`, title: `Reconcile ${label}`,
      status: "todo", priority: "high", workMode: "standard", assigneeAgentId: newAgentId,
    });
    // The stopped source run belongs to the PREVIOUS owner; the task has since
    // been reassigned to the current assignee.
    await db.insert(heartbeatRuns).values({
      id: runId, companyId, agentId: oldAgentId, status: "failed", runtimeMode: "legacy",
      issueId, nativeIssueId: issueId, invocationSource: "assignment", triggerDetail: "system",
      contextSnapshot: { issueId }, finishedAt: new Date(), processPid: null, processGroupId: null,
    });
    const [action] = await db.insert(issueRecoveryActions).values({
      companyId, sourceIssueId: issueId, kind: "active_run_watchdog", status: "active",
      ownerType: "board", cause: "legacy_execution_requires_reconciliation",
      fingerprint: `legacy-execution:${runId}`, evidence: { runId },
      nextAction: "Inspect the stopped run before continuing.", returnOwnerAgentId: oldAgentId,
    }).returning();
    return { issueId, runId, action: action! };
  };

  const decision = (runId: string): ExecutionReconciliation => ({
    runId, providerStopped: true, actionOutcome: "not_performed",
    outcomeEvidence: "Verified the provider stopped; no external action was started.",
  });

  const wakeCalls: Array<{ agentId: string; input: Record<string, unknown> }> = [];
  // The stub records the wake request and returns a minimal run receipt; the
  // structural cast at the deliverReconciledExecutions call sites mirrors the
  // wake-recording pattern used in completed-turn-cleanup-hold-settle.test.ts.
  const wakeStub = vi.fn(async (agentId: string, input: Record<string, unknown>) => {
    wakeCalls.push({ agentId, input });
    return { id: randomUUID() };
  });

  const settleAsResolved = async (fixture: TaskFixture) => {
    await db.update(issueRecoveryActions).set({
      status: "resolved", outcome: "restored", resolvedAt: new Date(), updatedAt: new Date(),
    }).where(eq(issueRecoveryActions.id, fixture.action.id));
  };

  const seedOperator = async () => {
    // authUsers outlives the per-test companies truncate; make it idempotent.
    await db.insert(authUsers).values({ id: userId, name: "Operator", email: `${userId}@example.invalid`,
      createdAt: new Date(), updatedAt: new Date() }).onConflictDoNothing();
    await db.insert(companyMemberships).values({ companyId, principalType: "user",
      principalId: userId, membershipRole: "owner" }).onConflictDoNothing();
  };

  const boardApp = () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.actor = { type: "board", userId, source: "session", companyIds: [companyId],
        memberships: [{ companyId, membershipRole: "owner", status: "active" }] };
      next();
    });
    app.use("/api", issueRoutes(db, createStorageService(createLocalDiskStorageProvider(storageRoot))));
    app.use(errorHandler);
    return app;
  };

  beforeAll(async () => {
    database = await startEmbeddedPostgresTestDatabase("execution-recovery-cross-agent-");
    db = createDb(database.connectionString);
    storageRoot = join(tmpdir(), `pilibala-cross-agent-${randomUUID().slice(0, 8)}`);
  }, 60_000);

  afterEach(async () => {
    await db.execute("TRUNCATE companies CASCADE");
    wakeCalls.length = 0;
  });

  afterAll(async () => {
    await db.$client.end({ timeout: 1 });
    await database?.cleanup();
    await rm(storageRoot, { recursive: true, force: true }).catch(() => undefined);
  });

  it("accepts a cross-ownership reconcile: validation passes, evidence lands, the continuation follows the current assignee", async () => {
    const f = await seedReconciledTask("ACCEPT");
    // run.agentId (previous owner) != agentId (current assignee): accepted.
    const run = await validateExecutionReconciliation({
      db, companyId, issueId: f.issueId, agentId: newAgentId,
      sourceRunId: f.runId, decision: decision(f.runId),
    });
    expect(run?.id).toBe(f.runId);

    await markExecutionReconciliation(db, f.action, decision(f.runId), "operator-1",
      undefined, { continuationOwnerAgentId: newAgentId });

    const [recorded] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    expect(recorded!.status).toBe("active");
    expect(recorded!.evidence.executionReconciliation).toMatchObject({
      runId: f.runId, actionOutcome: "not_performed", actorId: "operator-1",
    });
    expect(recorded!.evidence.continuationDelivery).toBe("pending");
    // The pending continuation is rebound to the CURRENT task owner.
    expect(recorded!.returnOwnerAgentId).toBe(newAgentId);

    await settleAsResolved(f);
    await deliverReconciledExecutions(db, wakeStub as unknown as Parameters<typeof deliverReconciledExecutions>[1]);
    expect(wakeStub).toHaveBeenCalledTimes(1);
    expect(wakeCalls[0]!.agentId).toBe(newAgentId);
    expect(wakeCalls[0]!.input).toMatchObject({
      source: "automation",
      contextSnapshot: {
        issueId: f.issueId,
        recoveryActionId: f.action.id,
        previousRunId: f.runId,
        retryOfRunId: f.runId,
        forceFreshSession: true,
        source: "execution.reconciled",
      },
    });
    const [delivered] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    expect(delivered!.evidence.continuationDelivery).toBe("delivered");
    expect(delivered!.evidence.continuationRunId).toEqual(expect.any(String));
  });

  it("still rejects a source run that belongs to another issue", async () => {
    const f = await seedReconciledTask("FOREIGN-RUN");
    const otherIssueId = randomUUID();
    await db.insert(issues).values({
      id: otherIssueId, companyId, identifier: "XAR-OTHER", title: "Other task",
      status: "todo", priority: "high", workMode: "standard", assigneeAgentId: newAgentId,
    });
    await expect(validateExecutionReconciliation({
      db, companyId, issueId: otherIssueId, agentId: newAgentId,
      sourceRunId: f.runId, decision: decision(f.runId),
    })).rejects.toThrow(/recovery source or task owner changed/);
  });

  it("still rejects while a live coordinator owns the run", async () => {
    const f = await seedReconciledTask("LIVE-COORDINATOR");
    await db.insert(nativeRunFinalizations).values({
      companyId, issueId: f.issueId, runId: f.runId, phase: "observed", attempt: 1,
      leaseOwner: "live-owner", leaseExpiresAt: new Date(Date.now() + 60_000),
    });
    await expect(validateExecutionReconciliation({
      db, companyId, issueId: f.issueId, agentId: newAgentId,
      sourceRunId: f.runId, decision: decision(f.runId),
    })).rejects.toThrow(/coordinator or a linked continuation/);
  });

  it("still rejects while the source execution's environment lease is unreleased", async () => {
    const f = await seedReconciledTask("LIVE-LEASE");
    await db.insert(environmentLeases).values({
      companyId, heartbeatRunId: f.runId, status: "active", leasePolicy: "ephemeral",
      provider: "daytona", providerLeaseId: "pl-live",
    });
    await expect(validateExecutionReconciliation({
      db, companyId, issueId: f.issueId, agentId: newAgentId,
      sourceRunId: f.runId, decision: decision(f.runId),
    })).rejects.toThrow(/has not finished releasing its authority/);
  });

  it.each(["done", "cancelled"] as const)("invalidates the pending continuation when the task is %s", async (status) => {
    const f = await seedReconciledTask(`TERMINAL-${status.toUpperCase()}`);
    await markExecutionReconciliation(db, f.action, decision(f.runId), "operator-1",
      undefined, { continuationOwnerAgentId: newAgentId });
    await settleAsResolved(f);
    await db.update(issues).set({ status }).where(eq(issues.id, f.issueId));

    await deliverReconciledExecutions(db, wakeStub as unknown as Parameters<typeof deliverReconciledExecutions>[1]);
    expect(wakeStub).not.toHaveBeenCalled();
    const [invalidated] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    expect(invalidated!.evidence.continuationDelivery).toBe("invalidated");
  });

  it("keeps the reassignment guard: a task reassigned again after the resolve invalidates the pending continuation", async () => {
    const f = await seedReconciledTask("REASSIGNED-AGAIN");
    await markExecutionReconciliation(db, f.action, decision(f.runId), "operator-1",
      undefined, { continuationOwnerAgentId: newAgentId });
    await settleAsResolved(f);
    // A new reassignment moves the task away from the rebound owner.
    const thirdAgentId = randomUUID();
    await db.insert(agents).values({ id: thirdAgentId, companyId, name: "Third owner",
      role: "engineer", status: "active", adapterType: "pilibala_runner" });
    await db.update(issues).set({ assigneeAgentId: thirdAgentId }).where(eq(issues.id, f.issueId));

    await deliverReconciledExecutions(db, wakeStub as unknown as Parameters<typeof deliverReconciledExecutions>[1]);
    expect(wakeStub).not.toHaveBeenCalled();
    const [invalidated] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    expect(invalidated!.evidence.continuationDelivery).toBe("invalidated");
  });

  it("reconciles a settled automatic no-replay hold after the route's reopen across agents", async () => {
    // Mirrors routes/issues.ts: a settled action carrying
    // automaticRecovery.replay = "blocked" is reopened to active by the resolve
    // route, then flows through the same reconciliation validate/mark path —
    // now also cross-agent.
    const f = await seedReconciledTask("REOPEN");
    await db.update(issueRecoveryActions).set({
      status: "resolved", outcome: "restored", resolvedAt: new Date(), updatedAt: new Date(),
      evidence: { runId: f.runId, automaticRecovery: { replay: "blocked" } },
    }).where(eq(issueRecoveryActions.id, f.action.id));
    await seedOperator();

    const response = await request(boardApp())
      .post(`/api/issues/${f.issueId}/recovery-actions/resolve`)
      .send({
        actionId: f.action.id, outcome: "restored", sourceIssueStatus: "todo",
        executionReconciliation: decision(f.runId),
      });
    expect(response.status).toBe(200);

    const [reconciled] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    expect(reconciled!.status).toBe("resolved");
    expect(reconciled!.evidence.executionReconciliation).toMatchObject({ runId: f.runId, actionOutcome: "not_performed" });
    expect(reconciled!.evidence.continuationDelivery).toBe("pending");
    expect(reconciled!.returnOwnerAgentId).toBe(newAgentId);

    await deliverReconciledExecutions(db, wakeStub as unknown as Parameters<typeof deliverReconciledExecutions>[1]);
    expect(wakeCalls[0]?.agentId).toBe(newAgentId);
  });

  it("records cross-ownership workspace repair evidence without authorizing a continuation", async () => {
    const f = await seedReconciledTask("REPAIR-ONLY");
    const leaseId = randomUUID();
    // A legacy succeeded run that retained a workspace after an unsafe export.
    await db.update(heartbeatRuns).set({
      status: "succeeded", finishedAt: new Date(),
      resultJson: {
        workspaceRestoreFailure: "restore_unsafe_archive",
        workspaceRestoreRecovery: { schema: "pilibala.workspace-restore-recovery.v1", leaseIds: [leaseId] },
      },
    }).where(eq(heartbeatRuns.id, f.runId));
    await db.update(issueRecoveryActions).set({
      evidence: {
        runId: f.runId,
        workspaceRestoreFailure: "restore_unsafe_archive",
        workspaceRestoreRecovery: { schema: "pilibala.workspace-restore-recovery.v1", leaseIds: [leaseId] },
      },
    }).where(eq(issueRecoveryActions.id, f.action.id));
    // markExecutionReconciliation reads the action's CURRENT evidence.
    const [retainedAction] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    // The retained remote lease has acknowledged its termination.
    await db.insert(environmentLeases).values({
      id: leaseId, companyId, heartbeatRunId: f.runId, status: "released", leasePolicy: "retain_on_failure",
      provider: "daytona", providerLeaseId: "pl-1", releasedAt: new Date(), cleanupStatus: "success",
      metadata: { remoteExecutionTermination: {
        schema: "pilibala.remote-termination.v1", companyId, runId: f.runId, leaseId,
        provider: "daytona", providerLeaseId: "pl-1", state: "destroyed",
      } },
    });

    const repairDecision: ExecutionReconciliation = {
      ...decision(f.runId), actionOutcome: "mixed",
      workspaceRepairEvidence: "Verified the retained workspace files are safely staged.",
    };
    // Cross-ownership: the run belongs to the previous owner, the repair is
    // recorded by the current assignee, and no continuation is authorized.
    const run = await validateExecutionReconciliation({
      db, companyId, issueId: f.issueId, agentId: newAgentId,
      sourceRunId: f.runId, decision: repairDecision, workspaceRepairOnly: true,
    });
    expect(run?.id).toBe(f.runId);

    await markExecutionReconciliation(db, retainedAction!, repairDecision, "operator-1",
      undefined, { workspaceRepairOnly: true });

    const [recorded] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    expect(recorded!.evidence.executionReconciliation).toMatchObject({ runId: f.runId, actorId: "operator-1" });
    expect(recorded!.evidence.continuationDelivery).toBe("not_requested");
    // Repair records evidence only: the recorded owner is untouched.
    expect(recorded!.returnOwnerAgentId).toBe(oldAgentId);

    await deliverReconciledExecutions(db, wakeStub as unknown as Parameters<typeof deliverReconciledExecutions>[1]);
    expect(wakeStub).not.toHaveBeenCalled();
  });

  it("delivers the reconciled continuation through the resolve route end-to-end", async () => {
    const f = await seedReconciledTask("ROUTE-E2E");
    await seedOperator();

    const response = await request(boardApp())
      .post(`/api/issues/${f.issueId}/recovery-actions/resolve`)
      .send({
        actionId: f.action.id, outcome: "restored", sourceIssueStatus: "todo",
        executionReconciliation: decision(f.runId),
      });
    expect(response.status).toBe(200);

    const [recorded] = await db.select().from(issueRecoveryActions).where(eq(issueRecoveryActions.id, f.action.id));
    expect(recorded!.status).toBe("resolved");
    expect(recorded!.evidence.executionReconciliation).toMatchObject({ runId: f.runId });
    expect(recorded!.evidence.continuationDelivery).toBe("pending");
    expect(recorded!.returnOwnerAgentId).toBe(newAgentId);

    await deliverReconciledExecutions(db, wakeStub as unknown as Parameters<typeof deliverReconciledExecutions>[1]);
    expect(wakeCalls[0]?.agentId).toBe(newAgentId);
    expect(wakeCalls[0]?.input).toMatchObject({
      contextSnapshot: { recoveryActionId: f.action.id, forceFreshSession: true },
    });
  });
});
