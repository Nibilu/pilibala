import { z } from "zod";
/**
 * Adapter capability observation contract (SPEC-implementation 11.2).
 * Adapter-specific evidence about what a configured endpoint could do at check
 * time. Never a task status; never a Pilibala run status.
 */
export declare const AGENT_CAPABILITY_OBSERVATION_STATES: readonly ["unknown", "checking", "available", "partially_supported", "unsupported", "stale", "unreachable", "authentication_failed", "protocol_incompatible", "malformed_response"];
export declare const agentCapabilityObservationStateSchema: z.ZodEnum<{
    authentication_failed: "authentication_failed";
    available: "available";
    checking: "checking";
    malformed_response: "malformed_response";
    partially_supported: "partially_supported";
    protocol_incompatible: "protocol_incompatible";
    stale: "stale";
    unknown: "unknown";
    unreachable: "unreachable";
    unsupported: "unsupported";
}>;
export type AgentCapabilityObservationState = (typeof AGENT_CAPABILITY_OBSERVATION_STATES)[number];
/** Operation vocabulary Pilibala admission cares about. */
export declare const AGENT_CAPABILITY_OPERATIONS: readonly ["create", "status", "events", "stop", "approval", "idempotency"];
export declare const agentCapabilityOperationStateSchema: z.ZodObject<{
    supported: z.ZodBoolean;
    endpoint: z.ZodOptional<z.ZodString>;
    detail: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const agentCapabilityObservationErrorSchema: z.ZodObject<{
    code: z.ZodString;
    stage: z.ZodString;
    message: z.ZodOptional<z.ZodString>;
    nextAction: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export declare const agentCapabilityObservationSchema: z.ZodObject<{
    id: z.ZodString;
    companyId: z.ZodString;
    agentId: z.ZodString;
    adapterType: z.ZodString;
    endpointLabel: z.ZodString;
    revision: z.ZodDefault<z.ZodString>;
    protocolVersion: z.ZodOptional<z.ZodString>;
    state: z.ZodEnum<{
        authentication_failed: "authentication_failed";
        available: "available";
        checking: "checking";
        malformed_response: "malformed_response";
        partially_supported: "partially_supported";
        protocol_incompatible: "protocol_incompatible";
        stale: "stale";
        unknown: "unknown";
        unreachable: "unreachable";
        unsupported: "unsupported";
    }>;
    operations: z.ZodRecord<z.ZodString, z.ZodObject<{
        supported: z.ZodBoolean;
        endpoint: z.ZodOptional<z.ZodString>;
        detail: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    error: z.ZodOptional<z.ZodObject<{
        code: z.ZodString;
        stage: z.ZodString;
        message: z.ZodOptional<z.ZodString>;
        nextAction: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    observedExtras: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    checkedAt: z.ZodString;
    freshnessDeadline: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type AgentCapabilityObservation = z.infer<typeof agentCapabilityObservationSchema>;
export type AgentCapabilityOperationState = z.infer<typeof agentCapabilityOperationStateSchema>;
export type AgentCapabilityObservationError = z.infer<typeof agentCapabilityObservationErrorSchema>;
/** Result of comparing a fresh observation against the previous stored one. */
export declare const AGENT_CAPABILITY_DIFF_KINDS: readonly ["added", "removed", "changed", "unchanged"];
export declare const agentCapabilityDiffEntrySchema: z.ZodObject<{
    kind: z.ZodEnum<{
        added: "added";
        changed: "changed";
        removed: "removed";
        unchanged: "unchanged";
    }>;
    scope: z.ZodEnum<{
        endpoint: "endpoint";
        operation: "operation";
        protocol: "protocol";
        revision: "revision";
    }>;
    key: z.ZodString;
    before: z.ZodOptional<z.ZodUnknown>;
    after: z.ZodOptional<z.ZodUnknown>;
    remediation: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type AgentCapabilityDiffEntry = z.infer<typeof agentCapabilityDiffEntrySchema>;
export type AgentCapabilityDiffKind = (typeof AGENT_CAPABILITY_DIFF_KINDS)[number];
/** A capability diff requires development work when anything was added/removed/changed. */
export declare function capabilityDiffRequiresUpgradeTask(diff: AgentCapabilityDiffEntry[]): boolean;
//# sourceMappingURL=agent-capability-observation.d.ts.map