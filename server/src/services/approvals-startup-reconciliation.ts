import { and, eq, inArray } from "drizzle-orm";
import { approvals, heartbeatRuns, type Db } from "@pilibalaai/db";
import { approvalRecords } from "./approvals.js";

/**
 * AMB-532 R1: startup reconciliation for stranded tool-approval cards.
 *
 * The AMB-528 close-out runs inside `awaitBoardToolApproval`'s wait loop, so a
 * pending card is only cancelled while the waiting process is alive. A server
 * restart (graceful SIGTERM, crash, process_lost) kills that loop with the
 * process and the card lingers in pending forever, inflating the approval
 * badge until a human stumbles over it (2026-12-26 evidence: card bb0c9e12
 * stayed pending twelve minutes past its run's interruption). This sweep runs
 * once per server start and closes every pending tool-approval card whose
 * registered waiters have no live run.
 *
 * Waiter semantics mirror `closeUnresolvedToolApprovalCard` (AMB-455/528):
 * `payload.waiters` when present, else the bound `payload.runId`. Only
 * tool-approval cards are touched — a card carries the gate identity via
 * `payload.gateway` / `payload.requestId`; other request_board_approval rows
 * without that identity keep their own lifecycle. Cancelling through
 * `approvalRecords.cancel` is idempotent (resolvable-status guarded), so a
 * concurrent board decision always wins.
 */

/** Resolvable waiter run ids recorded on a card payload ([] = none recorded). */
export function cardWaiterIds(payload: unknown): string[] {
  const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const registered = Array.isArray(record.waiters)
    ? record.waiters.filter((id): id is string => typeof id === "string")
    : typeof record.runId === "string" ? [record.runId] : [];
  return [...new Set(registered)].filter((id) => id.length > 0);
}

/** Tool-approval identity: only cards the gate parked carry these markers. */
export function isToolApprovalPayload(payload: unknown): boolean {
  const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  return typeof record.gateway === "string" || typeof record.requestId === "string";
}

/** A card can never be answered once none of its waiters' runs is running. */
export function waitersAllDead(waiters: string[], statusOf: (runId: string) => string | undefined): boolean {
  return waiters.length > 0 && !waiters.some((id) => statusOf(id) === "running");
}

export async function closeOrphanedPendingToolApprovalCards(
  db: Db,
): Promise<{ closed: number; scanned: number }> {
  const pending = await db
    .select({ id: approvals.id, payload: approvals.payload })
    .from(approvals)
    .where(and(eq(approvals.type, "request_board_approval"), eq(approvals.status, "pending")));
  let closed = 0;
  for (const card of pending) {
    if (!isToolApprovalPayload(card.payload)) continue;
    const waiters = cardWaiterIds(card.payload);
    if (waiters.length === 0) continue;
    const rows = await db
      .select({ id: heartbeatRuns.id, status: heartbeatRuns.status })
      .from(heartbeatRuns)
      .where(inArray(heartbeatRuns.id, waiters));
    const statusOf = new Map(rows.map((row) => [row.id, row.status]));
    if (!waitersAllDead(waiters, (id) => statusOf.get(id))) continue;
    const summary = waiters.map((id) => statusOf.get(id) ?? "gone").join(", ");
    await approvalRecords(db).cancel(
      card.id,
      `run-ended: startup reconciliation — waiter run(s) ${summary} before a board decision`,
    );
    closed += 1;
  }
  return { closed, scanned: pending.length };
}
