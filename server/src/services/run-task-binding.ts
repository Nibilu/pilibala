import { sql } from "drizzle-orm";
import { heartbeatRuns } from "@pilibalaai/db";

export const runTaskContextColumn = sql<Record<string, unknown>>`jsonb_build_object(
  'issueId', ${heartbeatRuns.contextSnapshot}->'issueId',
  'taskId', ${heartbeatRuns.contextSnapshot}->'taskId',
  'issueIds', ${heartbeatRuns.contextSnapshot}->'issueIds'
)`;

type RunTaskBinding = {
  nativeIssueId?: string | null;
  issueId?: string | null;
  contextSnapshot?: Record<string, unknown> | null;
};

export function boundRunIssueId(run: RunTaskBinding): string | null {
  const values = [run.nativeIssueId, run.issueId, run.contextSnapshot?.issueId, run.contextSnapshot?.taskId];
  return values.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim() ?? null;
}

/**
 * AMB-553 (R1): the issue set a run may address with task-context writes —
 * its own bound task plus the wake payload's linked issues (a decision wake
 * legitimately carries multi-issue context). One rule, one place: the set
 * derives from the run row itself, never from request input.
 */
export function boundRunIssueScope(run: RunTaskBinding): Set<string> {
  const scope = new Set<string>();
  const bound = boundRunIssueId(run);
  if (bound) scope.add(bound);
  const linked = run.contextSnapshot?.issueIds;
  if (Array.isArray(linked)) {
    for (const id of linked) {
      if (typeof id === "string" && id.trim().length > 0) scope.add(id.trim());
    }
  }
  return scope;
}

export function boundRunIssueIdSql() {
  return sql<string | null>`coalesce(${heartbeatRuns.nativeIssueId}::text, ${heartbeatRuns.issueId}::text,
    case when jsonb_typeof(${heartbeatRuns.contextSnapshot}->'issueId') = 'string'
      then nullif(btrim(${heartbeatRuns.contextSnapshot}->>'issueId'), '') end,
    case when jsonb_typeof(${heartbeatRuns.contextSnapshot}->'taskId') = 'string'
      then nullif(btrim(${heartbeatRuns.contextSnapshot}->>'taskId'), '') end)`;
}
