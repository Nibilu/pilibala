const PILIBALA_NAMESPACE = "pilibala";
export function createBridgeCallPairing() {
    const executions = new Set();
    const inFlight = new Map();
    const paired = new Map();
    const nameOf = new Map();
    const remove = (executionId) => {
        const name = nameOf.get(executionId);
        const queue = name === undefined ? undefined : inFlight.get(name);
        if (queue)
            inFlight.set(name, queue.filter((id) => id !== executionId));
    };
    return {
        execution(eventType, payload) {
            const executionId = typeof payload.executionId === "string" ? payload.executionId : "";
            const name = typeof payload.name === "string" ? payload.name : "";
            if (!executionId)
                return;
            const first = !executions.has(executionId);
            executions.add(executionId);
            if (eventType === "tool.execution.completed") {
                remove(executionId);
                return;
            }
            if (!first || payload.namespace !== PILIBALA_NAMESPACE || !name)
                return;
            nameOf.set(executionId, name);
            inFlight.set(name, [...(inFlight.get(name) ?? []), executionId]);
        },
        bridgeCall(callId, toolName) {
            if (paired.has(callId))
                return paired.get(callId);
            if (executions.has(callId)) {
                remove(callId);
                return undefined;
            }
            if (!toolName)
                return undefined;
            const executionId = inFlight.get(toolName)?.[0];
            if (!executionId)
                return undefined;
            paired.set(callId, executionId);
            remove(executionId);
            return executionId;
        },
        pairedExecution(callId) {
            return paired.get(callId);
        },
    };
}
//# sourceMappingURL=bridge-call-pairing.js.map