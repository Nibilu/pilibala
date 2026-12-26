import { useState } from "react";
import type { Agent, Approval, ApprovalDecisionChoice } from "@pilibalaai/shared";
import { ACTIONABLE_APPROVAL_STATUSES } from "../lib/inbox";
import { ApprovalCard } from "./ApprovalCard";

/**
 * AMB-462 (design rev.3): the issue/chat task page surfaces the approval
 * operation records that need a person as /approvals-consistent notification
 * cards — newest expanded with the four explicit scope buttons
 * (once / this_session / allow_always / deny), older ones collapsed behind a
 * counter. Cards cap at 75% of the chat/issue view width and wrap long
 * summaries; auto-consented and resolved cards never occupy the strip (they
 * live in the approvals history). The strip sits outside the thread component
 * on purpose, so no output-verbosity filter (quiet/verbose) can gate it.
 */
export function LinkedApprovalsStrip({
  approvals,
  agentMap,
  onDecide,
  onReject,
  pendingApprovalAction = null,
}: {
  approvals: Approval[];
  agentMap: Map<string, Agent> | null;
  onDecide?: (approvalId: string, choice: ApprovalDecisionChoice) => void;
  onReject?: (approvalId: string) => void;
  pendingApprovalAction?: {
    approvalId: string;
    action: "approve" | "reject";
    choice?: ApprovalDecisionChoice;
  } | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const actionable = approvals
    .filter((approval) => ACTIONABLE_APPROVAL_STATUSES.has(approval.status))
    .slice()
    .sort((a, b) => (b.updatedAt ?? b.createdAt).getTime() - (a.updatedAt ?? a.createdAt).getTime());
  if (!actionable.length) return null;
  const [newest, ...older] = actionable;

  const cardProps = (approval: Approval) => {
    const pending = pendingApprovalAction?.approvalId === approval.id;
    return {
      approval,
      requesterAgent:
        approval.requestedByAgentId
          ? agentMap?.get(approval.requestedByAgentId) ?? null
          : null,
      onDecide: onDecide ? (choice: ApprovalDecisionChoice) => onDecide(approval.id, choice) : undefined,
      decidePending:
        pending && pendingApprovalAction.action === "approve"
          ? pendingApprovalAction.choice ?? null
          : null,
      onReject: onReject ? () => onReject(approval.id) : undefined,
      pendingAction: pending && pendingApprovalAction.action === "reject" ? ("reject" as const) : null,
      isPending: Boolean(pending),
      // User ruling 2026-12-26: the task-flow card carries the same
      // bottom-right "View details" link as the /approvals card.
      detailLink: `/approvals/${approval.id}`,
    };
  };

  return (
    /* User ruling 2026-12-26 (AMB-516): the task-flow strip reuses the
    /approvals pending layout (full-width card grid) instead of the
    chat-bubble 75% cap, so a card looks and behaves the same in both
    surfaces — approve from either and it leaves immediately. */
    <div className="mb-3 grid gap-3" data-testid="linked-approvals-strip">
      <ApprovalCard {...cardProps(newest)} />
      {older.length > 0 && !expanded && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          data-testid="linked-approvals-expand"
          className="text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          另有 {older.length} 张更早的待审批 · 展开 ▾
        </button>
      )}
      {expanded && older.map((approval) => <ApprovalCard key={approval.id} {...cardProps(approval)} />)}
    </div>
  );
}
