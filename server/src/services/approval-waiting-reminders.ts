import { and, eq, lte, sql } from "drizzle-orm";
import { approvals, issueApprovals, type Db } from "@pilibalaai/db";
import { logActivity } from "./activity-log.js";
import type { createDeliveryWorkCoordinator } from "./delivery-work-coordinator.js";
import { registerDeadlineWork } from "./deadline-work.js";
import { DELIVERY_QUEUES } from "./delivery-work-notifications.js";

export const APPROVAL_REMINDER_AFTER_MS = 10 * 60_000;
const SWEEP_EVERY_MS = 60_000;

/**
 * AMB-547: pending tool cards are otherwise silent until provider timeout.
 * Change the payload fingerprint and `updatedAt` (which re-arms a user's
 * dismissed attention row), then publish a live activity signal. The one-shot
 * reminder does not change approval status or grant semantics.
 */
export function approvalWaitingReminderService(db: Db) {
  async function sweepWaitingReminders(now = new Date()): Promise<{ scanned: number; reminded: number }> {
    const cutoff = new Date(now.getTime() - APPROVAL_REMINDER_AFTER_MS);
    const rows = await db
      .select({
        id: approvals.id,
        companyId: approvals.companyId,
        payload: approvals.payload,
      })
      .from(approvals)
      .where(and(
        eq(approvals.status, "pending"),
        eq(approvals.type, "request_board_approval"),
        lte(approvals.createdAt, cutoff),
        sql`(${approvals.payload}->>'remindedAt') is null`,
      ))
      .limit(100);
    let reminded = 0;
    for (const row of rows) {
      const stamp = now.toISOString();
      const updated = await db.update(approvals).set({
        payload: { ...(row.payload as Record<string, unknown>), remindedAt: stamp },
        updatedAt: now,
      }).where(and(
        eq(approvals.id, row.id),
        eq(approvals.status, "pending"),
        sql`(${approvals.payload}->>'remindedAt') is null`,
      )).returning({ id: approvals.id });
      if (!updated.length) continue;
      const [issueLink] = await db.select({ issueId: issueApprovals.issueId }).from(issueApprovals)
        .where(eq(issueApprovals.approvalId, row.id)).limit(1);
      await logActivity(db, {
        companyId: row.companyId,
        actorType: "system",
        actorId: "approval-waiting-reminders",
        action: "approval.waiting_reminder",
        entityType: "approval",
        entityId: row.id,
        issueId: issueLink?.issueId ?? null,
        details: {
          thresholdMs: APPROVAL_REMINDER_AFTER_MS,
          message: "Approval is still waiting for a decision.",
        },
      });
      reminded += 1;
    }
    return { scanned: rows.length, reminded };
  }
  return { sweepWaitingReminders };
}

export function registerApprovalWaitingReminderWork(
  coordinator: ReturnType<typeof createDeliveryWorkCoordinator>,
  service: ReturnType<typeof approvalWaitingReminderService>,
  canRun: () => boolean,
) {
  return registerDeadlineWork(coordinator, DELIVERY_QUEUES.approvalWaitingReminders, {
    run: () => service.sweepWaitingReminders(),
    next: () => Promise.resolve(Date.now() + SWEEP_EVERY_MS),
    canRun,
    retryMs: SWEEP_EVERY_MS,
    notificationCoalesceMs: SWEEP_EVERY_MS,
  });
}
