import { z } from "zod";
/**
 * HG-A5 (SPEC-implementation 11.2): submission of an adapter capability-gap
 * upgrade task. The upgrade task is an ordinary Pilibala task; the capability
 * provenance below is immutable creation metadata, and the pre-dispatch user
 * confirmation gate (HG-A6) is admission metadata, not a task status.
 */
export const createCapabilityUpgradeTaskSchema = z
    .object({
    agentId: z.string().guid(),
    /** Agent selected to perform the upgrade work; must be assignable in the company. */
    upgradeAgentId: z.string().guid(),
    /** The manual-check observation the gap was detected in. */
    observationId: z.string().guid(),
})
    .strict();
export const CAPABILITY_UPGRADE_ADMISSION_GATE_REASON = "capability_upgrade_awaiting_user_confirmation";
//# sourceMappingURL=agent-capability-upgrade-task.js.map