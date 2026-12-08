export type AgentRunnerChoice = "auto" | "pilibala" | "legacy";
export type AgentRunner = Exclude<AgentRunnerChoice, "auto">;
export interface AgentRunnerAvailability {
    supportedRunners: AgentRunner[];
    defaultRunner: AgentRunner;
}
export declare function pilibalaRunnerProfileForHarness(harness: string): {
    provider: "codex" | "opencode" | "cursor_cloud";
} | {
    provider: "acpx";
    acpxAgent: "claude" | "pi" | "grok";
} | undefined;
/**
 * The lifecycle a new native agent stores. Codex, OpenCode and Claude store
 * none, so the server applies the product default (warm on a local target for
 * Codex and OpenCode). Other harnesses keep an explicit per_turn.
 */
export declare function pilibalaRunnerCreationLifecycle(profile: NonNullable<ReturnType<typeof pilibalaRunnerProfileForHarness>>): {
    lifecycleMode?: "per_turn";
};
export declare const PILIBALA_RUNNER_MINIMUM_GLIBC_VERSION = "2.39";
/** The Runner's Linux libc floor: glibc at or above the minimum version. */
export declare function supportsLinuxLibc(libc?: "glibc" | "musl" | "unknown", version?: string): boolean;
export declare function pilibalaRunnerSupportsPlatform(harness: string, platform: string, architecture: string, libc?: "glibc" | "musl" | "unknown", glibcVersion?: string): boolean;
export declare function agentHarnessType(adapterType: string, config?: Record<string, unknown>): string;
export declare function agentRunner(adapterType: string): AgentRunner;
/** Product name of the harness an agent runs; reported as telemetry `adapter_type`. */
export declare function agentHarnessName(adapterType: string, config?: Record<string, unknown>): string;
/** Stable configuration group across native and legacy execution backends. */
export declare function agentRuntimeSettingsHarness(adapterType: string, config?: Record<string, unknown>): string;
//# sourceMappingURL=agent-runner.d.ts.map