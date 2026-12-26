import { UserPlus, Lightbulb, ShieldAlert, ShieldCheck } from "lucide-react";
import type { ApprovalDecisionChoice } from "@pilibalaai/shared";
import { MarkdownBody } from "./MarkdownBody";
import { formatCents } from "../lib/utils";
import { timeAgo } from "../lib/timeAgo";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";

export const typeLabel: Record<string, string> = {
  hire_agent: "Hire Agent",
  approve_ceo_strategy: "CEO Strategy",
  budget_override_required: "Budget Override",
  request_board_approval: "Board Approval",
};

function firstNonEmptyString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}

export function approvalSubject(payload?: Record<string, unknown> | null): string | null {
  return firstNonEmptyString(
    payload?.title,
    payload?.name,
    payload?.summary,
    payload?.recommendedAction,
  );
}

/** Build a contextual label for an approval, e.g. "Hire Agent: Designer" */
export function approvalLabel(type: string, payload?: Record<string, unknown> | null): string {
  const base = typeLabel[type] ?? type;
  const subject = approvalSubject(payload);
  if (subject) {
    return `${base}: ${subject}`;
  }
  return base;
}

/**
 * AMB-462: the explicit decision scope the board may choose. Three levels when
 * the provider offered its session outcome (`allow_always`), otherwise only
 * the single-shot choice.
 */
export function approvalDecisionOptions(payload?: Record<string, unknown> | null): ApprovalDecisionChoice[] {
  // Cards whose provider did not advertise choices (one-shot approvals like
  // hires) keep the legacy single-shot decision.
  const choices = Array.isArray(payload?.choices)
    ? (payload?.choices as unknown[]).filter((value): value is string => typeof value === "string")
    : [];
  if (!choices.length) return ["once"];
  // AMB-516: lanes name the persistent scopes differently — the acpx bridge
  // forwards provider verbs ("allow_always"), the hermes gateway lane sends
  // its own vocabulary ("always" / "session"). Recognize both, otherwise the
  // hermes cards silently collapse to Allow once (+Deny).
  const hasAlways = choices.includes("allow_always") || choices.includes("always");
  const hasSession = choices.includes("this_session") || choices.includes("session");
  if (hasAlways) return ["once", "this_session", "allow_always"];
  if (hasSession) return ["once", "this_session"];
  return ["once"];
}

export const approvalDecisionChoiceLabel: Record<ApprovalDecisionChoice, string> = {
  once: "Allow once",
  this_session: "This session",
  allow_always: "Always",
};

/** AMB-462: the stable task-scoped card number, e.g. "AMB-455_3". */
export function approvalNumber(payload?: Record<string, unknown> | null): string | null {
  return firstNonEmptyString(payload?.approvalNo);
}

/** AMB-462: the ≤30-char distillation of toolName + command written by the server. */
export function approvalSummaryLine(payload?: Record<string, unknown> | null): string | null {
  return firstNonEmptyString(payload?.summary);
}

/** AMB-531: how many requests have reused this card (absent/0 = first request). */
export function approvalReuseCount(payload?: Record<string, unknown> | null): number | null {
  const value = payload?.reuseCount;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * AMB-531: when the card was most recently requested (server-written ISO
 * string). Rejects non-dates so timeAgo never renders "NaNmo ago".
 */
export function approvalLastRequestedAt(payload?: Record<string, unknown> | null): string | null {
  const value = payload?.lastRequestedAt;
  if (typeof value !== "string" || !Number.isFinite(new Date(value).getTime())) return null;
  return value;
}

/**
 * AMB-531: one-line reuse visibility, e.g. "reused 2 times · last requested 5m
 * ago". Shared by the Approvals card, the Inbox row and the detail page so the
 * "same card, many requests" story reads identically everywhere.
 */
export function approvalReuseSummary(payload?: Record<string, unknown> | null): string | null {
  const count = approvalReuseCount(payload);
  const lastRequestedAt = approvalLastRequestedAt(payload);
  const parts: string[] = [];
  if (count !== null) parts.push(`reused ${count} ${count === 1 ? "time" : "times"}`);
  if (lastRequestedAt) parts.push(`last requested ${timeAgo(lastRequestedAt)}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export const typeIcon: Record<string, typeof UserPlus> = {
  hire_agent: UserPlus,
  approve_ceo_strategy: Lightbulb,
  budget_override_required: ShieldAlert,
  request_board_approval: ShieldCheck,
};

export const defaultTypeIcon = ShieldCheck;

function PayloadField({ label, value }: { label: string; value: unknown }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground w-20 sm:w-24 shrink-0 text-xs">{label}</span>
      <span className={ANALYTICS_MASK_CLASS}>{String(value)}</span>
    </div>
  );
}

function SkillList({ values }: { values: unknown }) {
  if (!Array.isArray(values)) return null;
  const items = values
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
  if (items.length === 0) return null;

  return (
    <div className="flex items-start gap-2">
      <span className="text-muted-foreground w-20 sm:w-24 shrink-0 text-xs pt-0.5">Skills</span>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <span
            key={item}
            className="rounded bg-muted px-1.5 py-0.5 font-mono text-(length:--text-micro) text-muted-foreground"
          >
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

export function HireAgentPayload({ payload }: { payload: Record<string, unknown> }) {
  return (
    <div className="mt-3 space-y-1.5 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground w-20 sm:w-24 shrink-0 text-xs">Name</span>
        <span className="font-medium">{String(payload.name ?? "—")}</span>
      </div>
      <PayloadField label="Role" value={payload.role} />
      <PayloadField label="Title" value={payload.title} />
      <PayloadField label="Icon" value={payload.icon} />
      {!!payload.capabilities && (
        <div className="flex items-start gap-2">
          <span className="text-muted-foreground w-20 sm:w-24 shrink-0 text-xs pt-0.5">Capabilities</span>
          <span className="text-muted-foreground">{String(payload.capabilities)}</span>
        </div>
      )}
      {!!payload.adapterType && (
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground w-20 sm:w-24 shrink-0 text-xs">Adapter</span>
          <span className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">
            {String(payload.adapterType)}
          </span>
        </div>
      )}
      <SkillList values={payload.desiredSkills} />
    </div>
  );
}

export function CeoStrategyPayload({ payload }: { payload: Record<string, unknown> }) {
  const plan = payload.plan ?? payload.description ?? payload.strategy ?? payload.text;
  return (
    <div className="mt-3 space-y-1.5 text-sm">
      <PayloadField label="Title" value={payload.title} />
      {!!plan && (
        <div className={cn("mt-2 rounded-md bg-muted/40 px-3 py-2 text-sm text-muted-foreground whitespace-pre-wrap font-mono text-xs max-h-48 overflow-y-auto", ANALYTICS_MASK_CLASS)}>
          {String(plan)}
        </div>
      )}
      {!plan && (
        <pre className={cn("mt-2 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground overflow-x-auto max-h-48", ANALYTICS_MASK_CLASS)}>
          {JSON.stringify(payload, null, 2)}
        </pre>
      )}
    </div>
  );
}

export function BudgetOverridePayload({ payload }: { payload: Record<string, unknown> }) {
  const budgetAmount = typeof payload.budgetAmount === "number" ? payload.budgetAmount : null;
  const observedAmount = typeof payload.observedAmount === "number" ? payload.observedAmount : null;
  return (
    <div className="mt-3 space-y-1.5 text-sm">
      <PayloadField label="Scope" value={payload.scopeName ?? payload.scopeType} />
      <PayloadField label="Window" value={payload.windowKind} />
      <PayloadField label="Metric" value={payload.metric} />
      {(budgetAmount !== null || observedAmount !== null) ? (
        <div className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Limit {budgetAmount !== null ? formatCents(budgetAmount) : "—"} · Observed {observedAmount !== null ? formatCents(observedAmount) : "—"}
        </div>
      ) : null}
      {!!payload.guidance && (
        <p className={cn("text-muted-foreground", ANALYTICS_MASK_CLASS)}>{String(payload.guidance)}</p>
      )}
    </div>
  );
}

export function BoardApprovalPayload({
  payload,
  hideTitle = false,
}: {
  payload: Record<string, unknown>;
  hideTitle?: boolean;
}) {
  const nextPayload = hideTitle ? { ...payload, title: undefined } : payload;
  return (
    <BoardApprovalPayloadContent payload={nextPayload} />
  );
}

/**
 * Risks render inside a custom bullet row, so a leading markdown list marker
 * would nest a second bullet inside the first. Strip one leading marker.
 */
function stripLeadingListMarker(value: string): string {
  return value.replace(/^(?:[-*•]|\d+[.)])\s+/, "");
}

function BoardApprovalPayloadContent({ payload }: { payload: Record<string, unknown> }) {
  const risks = Array.isArray(payload.risks)
    ? payload.risks
        .filter((value): value is string => typeof value === "string")
        .map((value) => stripLeadingListMarker(value.trim()))
        .filter(Boolean)
    : [];
  const title = firstNonEmptyString(payload.title);
  const summary = firstNonEmptyString(payload.summary);
  // AMB-532 R0: the classifier names why the card needs a person and, on a
  // matched risk pattern, what made it dangerous.
  const riskNote = firstNonEmptyString(payload.riskNote);
  const classifierReason = firstNonEmptyString(payload.classifierReason);
  // AMB-533: untracked-file cards tell the person how to convert the target
  // into a traceable (auto-approvable) one instead of repeating the card.
  const traceHint = firstNonEmptyString(payload.traceHint);
  const recommendedAction = firstNonEmptyString(payload.recommendedAction);
  const nextActionOnApproval = firstNonEmptyString(payload.nextActionOnApproval);
  const proposedComment = firstNonEmptyString(payload.proposedComment);

  return (
    <div className="mt-4 space-y-3.5 text-sm">
      {title && (
        <div className="min-w-0 space-y-1">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-muted-foreground">Title</p>
          {/* wrap-anywhere: tool-approval titles embed file paths — contain long
          unbreakable tokens instead of overflowing (AMB-516 evidence). */}
          <p className="wrap-anywhere font-medium leading-6 text-foreground">{title}</p>
        </div>
      )}
      {summary && (
        <div className="space-y-1">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-muted-foreground">Summary</p>
          <MarkdownBody className="leading-6 text-foreground/90">{summary}</MarkdownBody>
        </div>
      )}
      {riskNote && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3.5 py-3">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-amber-700 dark:text-amber-300">
            Risk
          </p>
          <p className={cn("mt-1 leading-6 text-foreground", ANALYTICS_MASK_CLASS)}>{riskNote}</p>
        </div>
      )}
      {classifierReason && classifierReason !== "reversible_edit" && !riskNote && (
        <p className="text-xs text-muted-foreground">
          Why a person decides this: <span className="font-mono">{classifierReason}</span>
        </p>
      )}
      {traceHint && (
        <div className="rounded-lg border border-border/60 bg-background/60 px-3.5 py-3">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-muted-foreground">Untracked file</p>
          <MarkdownBody className="mt-1 leading-6 text-foreground">{traceHint}</MarkdownBody>
        </div>
      )}
      {recommendedAction && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3.5 py-3">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-amber-700 dark:text-amber-300">
            Recommended action
          </p>
          <MarkdownBody className="mt-1 leading-6 text-foreground">{recommendedAction}</MarkdownBody>
        </div>
      )}
      {nextActionOnApproval && (
        <div className="rounded-lg border border-border/60 bg-background/60 px-3.5 py-3">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-muted-foreground">On approval</p>
          <MarkdownBody className="mt-1 leading-6 text-foreground">{nextActionOnApproval}</MarkdownBody>
        </div>
      )}
      {risks.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-muted-foreground">Risks</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {risks.map((risk, index) => (
              <li key={`${index}-${risk}`} className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
                <MarkdownBody className="leading-6">{risk}</MarkdownBody>
              </li>
            ))}
          </ul>
        </div>
      )}
      {proposedComment && (
        <div className="space-y-1.5">
          <p className="text-(length:--text-micro) font-medium uppercase tracking-(--tracking-label) text-muted-foreground">
            Proposed comment
          </p>
          <pre className={cn("max-h-48 overflow-auto rounded-lg border border-border/60 bg-muted/50 px-3.5 py-3 font-mono text-xs leading-5 text-muted-foreground whitespace-pre-wrap", ANALYTICS_MASK_CLASS)}>
            {proposedComment}
          </pre>
        </div>
      )}
    </div>
  );
}

export function ApprovalPayloadRenderer({
  type,
  payload,
  hidePrimaryTitle = false,
}: {
  type: string;
  payload: Record<string, unknown>;
  hidePrimaryTitle?: boolean;
}) {
  if (type === "hire_agent") return <HireAgentPayload payload={payload} />;
  if (type === "budget_override_required") return <BudgetOverridePayload payload={payload} />;
  if (type === "request_board_approval") {
    return <BoardApprovalPayload payload={payload} hideTitle={hidePrimaryTitle} />;
  }
  return <CeoStrategyPayload payload={payload} />;
}
