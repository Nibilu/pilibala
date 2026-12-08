import { z } from "zod";
/**
 * Hermes Gateway adapter-specific run evidence (SPEC-implementation 11.2 +
 * AMB-10 analysis). These are adapter-specific evidence states projected onto
 * Pilibala task/run/remote-run records. They are NOT Pilibala task statuses
 * and MUST NOT be confused with the generic run status or the recovery state
 * machine: the control plane keeps its own generic states and only consumes
 * this evidence for display, blockers, and admission explanations.
 *
 * Safety invariants (AGENTS.md):
 * - remote_run_stop_acknowledged is not proof the business effect completed;
 * - unknown-status / unknown-stop / interrupted MUST enter reconciliation;
 * - provider_quota MUST NOT be misread as a Hermes reconciliation case;
 * - fresh_continuation_unsupported only explains a block, never fabricates a
 *   continuation;
 * - no evidence value may unlock AMB-16/AMB-17 holds or replay an uncertain
 *   remote run.
 */
export declare const HERMES_RUN_EVIDENCE_STATES: readonly ["capability_unknown", "capability_unsupported", "remote_run_create_unknown", "remote_run_status_unknown", "remote_run_interrupted", "remote_run_stop_requested", "remote_run_stop_acknowledged", "remote_run_stop_unknown", "approval_waiting", "approval_delivery_pending", "approval_delivery_acknowledged", "approval_delivery_failed", "approval_expired", "provider_quota", "gateway_unavailable", "protocol_incompatible", "fresh_continuation_unsupported"];
export type HermesRunEvidenceState = (typeof HERMES_RUN_EVIDENCE_STATES)[number];
export declare const hermesRunEvidenceStateSchema: z.ZodEnum<{
    approval_delivery_acknowledged: "approval_delivery_acknowledged";
    approval_delivery_failed: "approval_delivery_failed";
    approval_delivery_pending: "approval_delivery_pending";
    approval_expired: "approval_expired";
    approval_waiting: "approval_waiting";
    capability_unknown: "capability_unknown";
    capability_unsupported: "capability_unsupported";
    fresh_continuation_unsupported: "fresh_continuation_unsupported";
    gateway_unavailable: "gateway_unavailable";
    protocol_incompatible: "protocol_incompatible";
    provider_quota: "provider_quota";
    remote_run_create_unknown: "remote_run_create_unknown";
    remote_run_interrupted: "remote_run_interrupted";
    remote_run_status_unknown: "remote_run_status_unknown";
    remote_run_stop_acknowledged: "remote_run_stop_acknowledged";
    remote_run_stop_requested: "remote_run_stop_requested";
    remote_run_stop_unknown: "remote_run_stop_unknown";
}>;
/** The immutable facts a projection must preserve from the adapter. */
export declare const hermesRunEvidenceSchema: z.ZodObject<{
    state: z.ZodEnum<{
        approval_delivery_acknowledged: "approval_delivery_acknowledged";
        approval_delivery_failed: "approval_delivery_failed";
        approval_delivery_pending: "approval_delivery_pending";
        approval_expired: "approval_expired";
        approval_waiting: "approval_waiting";
        capability_unknown: "capability_unknown";
        capability_unsupported: "capability_unsupported";
        fresh_continuation_unsupported: "fresh_continuation_unsupported";
        gateway_unavailable: "gateway_unavailable";
        protocol_incompatible: "protocol_incompatible";
        provider_quota: "provider_quota";
        remote_run_create_unknown: "remote_run_create_unknown";
        remote_run_interrupted: "remote_run_interrupted";
        remote_run_status_unknown: "remote_run_status_unknown";
        remote_run_stop_acknowledged: "remote_run_stop_acknowledged";
        remote_run_stop_requested: "remote_run_stop_requested";
        remote_run_stop_unknown: "remote_run_stop_unknown";
    }>;
    adapterErrorCode: z.ZodOptional<z.ZodString>;
    runId: z.ZodOptional<z.ZodString>;
    remoteRunId: z.ZodOptional<z.ZodString>;
    approvalRequestId: z.ZodOptional<z.ZodString>;
    remoteRunCreated: z.ZodOptional<z.ZodBoolean>;
    stopAcknowledged: z.ZodOptional<z.ZodBoolean>;
    freshContinuationAvailable: z.ZodOptional<z.ZodBoolean>;
    reason: z.ZodOptional<z.ZodString>;
    reconciliationCondition: z.ZodOptional<z.ZodString>;
    nextAction: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type HermesRunEvidence = z.infer<typeof hermesRunEvidenceSchema>;
/** Evidence states that force a reconciliation entry (never auto-retry). */
export declare const HERMES_RECONCILIATION_REQUIRED_STATES: ReadonlySet<HermesRunEvidenceState>;
/** Evidence states that are display-only and must not gate admission. */
export declare const HERMES_DISPLAY_ONLY_STATES: ReadonlySet<HermesRunEvidenceState>;
/**
 * Map a gateway adapter error code (+ resultJson evidence) to a run evidence
 * state. Pure function; the caller decides what to do with the state.
 */
export declare function hermesEvidenceStateFromAdapterError(errorCode: string | null | undefined, resultJson: Record<string, unknown> | null | undefined): HermesRunEvidenceState | null;
/**
 * Project a finished adapter execution result into run evidence. Returns null
 * when the result carries no Hermes-specific evidence worth projecting (the
 * generic control-plane states already describe it).
 */
export declare function projectHermesRunEvidence(input: {
    adapterType: string | null | undefined;
    errorCode: string | null | undefined;
    errorMeta?: Record<string, unknown> | null;
    resultJson?: Record<string, unknown> | null;
}): HermesRunEvidence | null;
//# sourceMappingURL=hermes-run-evidence.d.ts.map