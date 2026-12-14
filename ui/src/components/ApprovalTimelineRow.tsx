import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, Clock, XCircle } from "lucide-react";
import type { Agent, Approval, ApprovalDecisionChoice } from "@pilibalaai/shared";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet";
import { ApprovalCard } from "./ApprovalCard";
import { approvalLabel, approvalNumber, approvalSummaryLine } from "./ApprovalPayload";
import { timeAgo } from "../lib/timeAgo";
import { cn } from "../lib/utils";

/**
 * Matches the shared shell's SidebarContext MOBILE_BREAKPOINT. Read directly
 * from the viewport so the row works in both app shells without a context.
 */
const MOBILE_BREAKPOINT = 768;

function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

function statusIcon(status: Approval["status"]) {
  if (status === "approved") return <CheckCircle2 className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />;
  if (status === "rejected") return <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />;
  if (status === "revision_requested") return <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />;
  if (status === "pending") return <Clock className="h-3.5 w-3.5 text-yellow-600 dark:text-yellow-400" />;
  return null;
}

/**
 * AMB-462: the task-timeline approval entry — a compact
 * `<approvalNo> · <summary> · <status>` row that opens the full card in an
 * overlay (desktop: centered Dialog, max-w-md; mobile: bottom Sheet, full
 * width, max-h-[85vh]). Pending cards keep their decision buttons inside the
 * overlay; resolved ones are read-only.
 */
export function ApprovalTimelineRow({
  approval,
  requesterAgent,
  onDecide,
  decidePending = null,
  onReject,
  rejectPending = false,
}: {
  approval: Approval;
  requesterAgent: Agent | null;
  onDecide?: (choice: ApprovalDecisionChoice) => void | Promise<void>;
  decidePending?: ApprovalDecisionChoice | null;
  onReject?: () => void | Promise<void>;
  rejectPending?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobileViewport();
  const payload = approval.payload as Record<string, unknown> | null;
  const number = approvalNumber(payload);
  const summary = approvalSummaryLine(payload);
  const fallbackLabel = approvalLabel(approval.type, payload);
  const pending = approval.status === "pending" || approval.status === "revision_requested";
  // The number renders as its own mono prefix span — the headline body must
  // not repeat it.
  const headline = [number, summary ?? fallbackLabel].filter(Boolean).join(" · ");
  const bodyLine = summary ?? fallbackLabel;

  const card = (
    <ApprovalCard
      approval={approval}
      requesterAgent={requesterAgent}
      onDecide={pending && onDecide ? (choice) => void onDecide(choice) : undefined}
      decidePending={decidePending}
      onReject={pending && onReject ? () => void onReject() : undefined}
      pendingAction={rejectPending ? "reject" : null}
      isPending={Boolean(decidePending) || rejectPending}
    />
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid={`approval-timeline-row-${number ?? approval.id}`}
        className="group flex w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border/60 hover:bg-accent/40 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
        aria-haspopup="dialog"
      >
        <span className="shrink-0">{statusIcon(approval.status)}</span>
        {/* Design rev.2: the record wraps instead of clipping — a long
        toolName+command summary must stay readable at any view width. */}
        <span className="min-w-0 flex-1 whitespace-normal break-words text-sm">
          {number ? (
            <span className="mr-1.5 font-mono text-xs text-muted-foreground">{number}</span>
          ) : null}
          <span className={cn(pending ? "text-foreground" : "text-muted-foreground")}>{bodyLine}</span>
        </span>
        <span className="hidden shrink-0 text-xs capitalize text-muted-foreground sm:inline">
          {approval.status.replace(/_/g, " ")}
        </span>
        <span className="hidden shrink-0 text-xs text-muted-foreground md:inline">
          {timeAgo(approval.updatedAt ?? approval.createdAt)}
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </button>
      {isMobile ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            side="bottom"
            className="w-full max-h-[85vh] overflow-y-auto rounded-t-xl px-4 pb-6"
          >
            <SheetTitle className="sr-only">{headline}</SheetTitle>
            {card}
          </SheetContent>
        </Sheet>
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-md gap-4 overflow-y-auto">
            <DialogTitle className="sr-only">{headline}</DialogTitle>
            {card}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
