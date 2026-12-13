import type { Agent, Approval, ApprovalDecisionChoice } from "@pilibalaai/shared";
import { ApprovalTimelineRow } from "./ApprovalTimelineRow";

/**
 * AMB-462 (revised design): the task's approval operation records — one
 * compact `<number> · <summary> · <status>` row per linked card, each opening
 * the full card in the floating overlay. Shared by the Activity tab strip and
 * the chat-shell task surface, so auto-consented (and gated) approvals stay
 * visible on the issue/chat surface regardless of the interface mode.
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
  if (!approvals.length) return null;
  return (
    <div className="mb-3 space-y-1" data-testid="linked-approvals-strip">
      {approvals.map((approval) => {
        const pending = pendingApprovalAction?.approvalId === approval.id;
        return (
          <ApprovalTimelineRow
            key={approval.id}
            approval={approval}
            requesterAgent={
              approval.requestedByAgentId
                ? agentMap?.get(approval.requestedByAgentId) ?? null
                : null
            }
            onDecide={onDecide ? (choice) => onDecide(approval.id, choice) : undefined}
            decidePending={
              pending && pendingApprovalAction.action === "approve"
                ? pendingApprovalAction.choice ?? null
                : null
            }
            onReject={onReject ? () => onReject(approval.id) : undefined}
            rejectPending={Boolean(pending && pendingApprovalAction.action === "reject")}
          />
        );
      })}
    </div>
  );
}
