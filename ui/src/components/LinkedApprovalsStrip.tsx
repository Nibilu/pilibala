import type { Agent, Approval, ApprovalDecisionChoice } from "@pilibalaai/shared";
import { ACTIONABLE_APPROVAL_STATUSES } from "../lib/inbox";
import { ApprovalTimelineRow } from "./ApprovalTimelineRow";

/**
 * AMB-462 (design rev.2): the issue/chat task page surfaces only the approval
 * operation records that need a person — pending / revision_requested cards
 * render as forced tool-operation rows (`<approvalNo> · <summary> · <status>`)
 * regardless of the run's quiet/verbose output settings, and clicking a row
 * opens the full card in the floating overlay. Auto-consented (and otherwise
 * resolved) cards never occupy the record strip; they live in the approvals
 * history instead. The strip sits outside the thread component on purpose, so
 * no output-verbosity filter can gate it.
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
  const actionable = approvals.filter((approval) => ACTIONABLE_APPROVAL_STATUSES.has(approval.status));
  if (!actionable.length) return null;
  return (
    <div className="mb-3 space-y-1" data-testid="linked-approvals-strip">
      {actionable.map((approval) => {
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
