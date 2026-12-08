import { z } from "zod";
/**
 * HG-A5 (SPEC-implementation 11.2): submission of an adapter capability-gap
 * upgrade task. The upgrade task is an ordinary Pilibala task; the capability
 * provenance below is immutable creation metadata, and the pre-dispatch user
 * confirmation gate (HG-A6) is admission metadata, not a task status.
 */
export declare const createCapabilityUpgradeTaskSchema: z.ZodObject<{
    agentId: z.ZodString;
    upgradeAgentId: z.ZodString;
    observationId: z.ZodString;
}, z.core.$strict>;
export type CreateCapabilityUpgradeTaskInput = z.infer<typeof createCapabilityUpgradeTaskSchema>;
/** Immutable provenance embedded in the created task's description metadata block. */
export type CapabilityUpgradeTaskProvenance = {
    /** The manual-check observation whose diff spawned this upgrade task (A7 traceability). */
    observationId: string;
    sourceAgentId: string;
    sourceAdapterType: string;
    endpointLabel: string;
    capabilityRevision: string | null;
    protocolVersion: string | null;
    diff: Array<{
        kind: string;
        scope: string;
        key: string;
        before?: unknown;
        after?: unknown;
        remediation?: string;
    }>;
    requestedByUserId: string | null;
};
export declare const CAPABILITY_UPGRADE_ADMISSION_GATE_REASON = "capability_upgrade_awaiting_user_confirmation";
//# sourceMappingURL=agent-capability-upgrade-task.d.ts.map