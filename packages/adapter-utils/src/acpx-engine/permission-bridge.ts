import type { AcpPermissionDecision, AcpPermissionRequest } from "acpx/runtime";

/**
 * Human-in-the-loop bridge for ACP `session/request_permission` (AMB-405,
 * extends the AMB-37 gateway approval-bridge semantics to the legacy acpx
 * engine). The engine's `onPermissionRequest` observes requests without
 * deciding them; this module relays an escalated request to the host's board
 * approval gate (`ctx.onToolApproval`) and maps the resolution back to the
 * exact ACPX decision, blocking the turn inline while the run is parked on
 * the request (the gateway-lane lesson: a side pump loses the race when the
 * resolution and a terminal event arrive in the same buffer flush).
 *
 * Bridging is opt-in by permission mode: `approve-all` and `deny-all` keep
 * their exact previous behavior (the mode resolver decides without the
 * board), so flipping an agent to `approve-reads` is what activates the
 * board gate.
 */

const VALID_OUTCOMES = new Set([
  "allow_once",
  "allow_always",
  "reject_once",
  "reject_always",
]);

const OUTCOME_LABELS: Record<string, string> = {
  allow_once: "Allow once",
  allow_always: "Allow for session",
  reject_once: "Deny once",
  reject_always: "Deny always",
};

export interface AcpxPermissionBridgeInput {
  request: AcpPermissionRequest;
  /** Host approval gate; absent in pure-mode resolution paths. */
  onToolApproval?: (request: {
    toolName: string;
    command: string | null;
    requestId: string | null;
    choices: string[];
    acpSessionId?: string;
    source?: string;
    /** Board-card identity callback (AMB-530); see AdapterExecutionContext. */
    onApprovalCard?: (card: {
      approvalId: string;
      approvalNo: string | null;
      summary: string | null;
    }) => Promise<void>;
  }) => Promise<{ choice: string } | null>;
  /** The engine's resolved permission mode. Bridge only in approve-reads. */
  permissionMode: "approve-all" | "approve-reads" | "deny-all";
  log?: (line: string) => Promise<void>;
  /**
   * Typed transcript event sink (AMB-530): emits the structured
   * `acpx.approval_wait` lines that replace the bare requesting log row as
   * the run flow's "waiting for approval" representation. Absent sinks keep
   * the plain-log-only behavior.
   */
  emitEvent?: (event: Record<string, unknown>) => Promise<void>;
}

function readOptions(request: AcpPermissionRequest): Array<{ kind: string }> {
  const raw = request.raw as {
    options?: Array<{ kind?: unknown; optionId?: unknown; name?: unknown }> | null;
  } | null;
  if (!raw || !Array.isArray(raw.options) || raw.options.length === 0 || raw.options.length > 32) {
    return [];
  }
  const options: Array<{ kind: string }> = [];
  const seenKinds = new Set<string>();
  for (const option of raw.options) {
    if (!option || typeof option.kind !== "string" || !VALID_OUTCOMES.has(option.kind) || seenKinds.has(option.kind)) {
      // ACPX resolves by kind; ambiguous or unknown kinds must fall back to
      // the mode resolver rather than select a different option.
      return [];
    }
    seenKinds.add(option.kind);
    options.push({ kind: option.kind });
  }
  return options;
}

function mapChoiceToOutcome(choice: string, kinds: Set<string>): AcpPermissionDecision | null {
  // Only an outcome the provider actually offered may be selected; ACPX
  // resolves by kind, so an unoffered kind would mis-correlate the response.
  if (kinds.has(choice) && choice !== "selected")
    return { outcome: choice as "allow_once" | "allow_always" | "reject_once" | "reject_always" | "cancel" };
  if (choice === "cancel") return { outcome: "cancel" };
  // Adapter-neutral board vocabulary fallback (gateway-lane parity), only
  // when the corresponding kind was offered.
  const lowered = choice.toLowerCase();
  if (lowered === "once" || lowered === "approve") {
    return kinds.has("allow_once") ? { outcome: "allow_once" } : null;
  }
  if (lowered === "deny" || lowered === "reject") {
    return kinds.has("reject_once") ? { outcome: "reject_once" } : null;
  }
  return null;
}

export async function bridgeAcpxPermissionRequest(
  input: AcpxPermissionBridgeInput,
): Promise<AcpPermissionDecision | undefined> {
  // approve-all / deny-all decide without the board — preserve their exact
  // previous behavior so only approve-reads turns the bridge on.
  if (input.permissionMode !== "approve-reads") return undefined;
  const options = readOptions(input.request);
  if (options.length === 0) return undefined;
  if (!input.onToolApproval) return undefined;

  const toolCall = (input.request.raw as { toolCall?: { toolCallId?: unknown; title?: unknown; name?: unknown } } | null | undefined)?.toolCall ?? {};
  const toolCallId = typeof toolCall.toolCallId === "string" ? toolCall.toolCallId : "";
  const toolName =
    (typeof toolCall.title === "string" && toolCall.title.trim()) ||
    (typeof toolCall.name === "string" && toolCall.name.trim()) ||
    "provider operation";
  const requestId = toolCallId ? `acpx:${toolCallId}` : null;
  const kinds = new Set(options.map((option) => option.kind));
  const choices = [...kinds, "cancel"];

  // AMB-530: the typed run-flow representation of this wait. The bare
  // requesting log row folds into "N system messages" and the board reads like
  // an error; the structured `acpx.approval_wait` lines render as a
  // pending/decided row linked to the approval card. Sinks are presentation
  // data: a failed emit never fails the gate.
  const emitEvent = async (event: Record<string, unknown>) => {
    try {
      await input.emitEvent?.(event);
    } catch {
      // Identity/link emission is best-effort by contract.
    }
  };
  // Set once the host reports the parked card; only then is a waiting event
  // emitted (a gate that resolves from an existing grant without a card never
  // shows one), and the matching resolved event is emitted on every exit path.
  let card: { approvalId: string; approvalNo: string | null; summary: string | null } | null = null;
  let waitingEmitted = false;
  const emitResolved = async (outcome: "approved" | "denied" | "cancelled") => {
    if (!waitingEmitted) return;
    await emitEvent({
      type: "acpx.approval_wait",
      phase: "resolved",
      toolName,
      approvalId: card?.approvalId,
      approvalNo: card?.approvalNo,
      summary: card?.summary,
      outcome,
    });
  };

  await input.log?.(
    `[pilibala] permission bridge: requesting board approval for "${toolName}" (choices: ${choices.join(", ")})\n`,
  );
  let resolution: { choice: string } | null;
  try {
    resolution = await input.onToolApproval({
      toolName,
      command: null,
      requestId,
      choices,
      acpSessionId: input.request.sessionId,
      source: "acpx",
      onApprovalCard: async (reported) => {
        card = reported;
        await emitEvent({
          type: "acpx.approval_wait",
          phase: "waiting",
          toolName,
          approvalId: reported.approvalId,
          approvalNo: reported.approvalNo,
          summary: reported.summary,
        });
        waitingEmitted = true;
      },
    });
  } catch (error) {
    await emitResolved("cancelled");
    await input.log?.(
      `[pilibala] permission bridge: approval gate failed (${error instanceof Error ? error.message : String(error)}); deferring to the mode resolver\n`,
    );
    return undefined;
  }
  if (!resolution) {
    // The run ended before a decision arrived — settle the parked request.
    await emitResolved("cancelled");
    await input.log?.("[pilibala] permission bridge: run ended before a decision; cancelling the request\n");
    return { outcome: "cancel" };
  }
  const decision = mapChoiceToOutcome(resolution.choice, kinds);
  if (!decision) {
    await emitResolved("cancelled");
    await input.log?.(
      `[pilibala] permission bridge: unrecognized choice "${resolution.choice}"; cancelling the request\n`,
    );
    return { outcome: "cancel" };
  }
  await emitResolved(
    decision.outcome === "cancel"
      ? "cancelled"
      : decision.outcome === "allow_once" || decision.outcome === "allow_always"
        ? "approved"
        : "denied",
  );
  await input.log?.(
    `[pilibala] permission bridge: board chose "${resolution.choice}" -> ${decision.outcome}\n`,
  );
  return decision;
}
