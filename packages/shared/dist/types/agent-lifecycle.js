/** The lifecycle controls admission. Execution status describes current work. */
export const AGENT_LIFECYCLE_STATES = [
    "pending_approval", "preparing", "verifying", "ready", "pausing", "paused",
    "resuming", "terminating", "cleaning_up", "terminated", "rejected",
];
/**
 * Lifecycle holds are the authoritative pause reasons. `pauseReason` is kept
 * for compatibility, but can be stale on older records and must not turn a
 * resumable agent into an unfinished setup draft.
 */
export function hasAgentSetupHold(agent) {
    if (Array.isArray(agent.lifecycleHolds))
        return agent.lifecycleHolds.includes("setup");
    return agent.pauseReason === "setup";
}
//# sourceMappingURL=agent-lifecycle.js.map