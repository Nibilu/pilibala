/**
 * A Pilibala tool call can reach a run record twice: once as the provider's
 * own tool lifecycle (`tool.execution.*`, namespace `pilibala`) and once as
 * the Pilibala bridge's call (`item.*` tool_use/tool_result, with the
 * arguments). Claude passes its tool-use id to the bridge, so both share one
 * id and already show as one row. A provider that passes none (Antigravity)
 * gets a separate bridge id. This pairs such a bridge call with the provider
 * call of the same Pilibala tool that is in flight when it starts, so the
 * thread shows one row with the arguments. Display only.
 */
export interface BridgeCallPairing {
    /** Record one `tool.execution.*` payload, in run order. */
    execution(eventType: string, payload: Record<string, unknown>): void;
    /** The provider execution a new bridge call belongs to, if one is in flight. */
    bridgeCall(callId: string, toolName: string | null | undefined): string | undefined;
    /** The provider execution an already paired bridge call belongs to. */
    pairedExecution(callId: string): string | undefined;
}
export declare function createBridgeCallPairing(): BridgeCallPairing;
//# sourceMappingURL=bridge-call-pairing.d.ts.map