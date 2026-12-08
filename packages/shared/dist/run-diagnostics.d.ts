/**
 * Closed vocabulary of platform-owned runtime diagnostic codes observed inside
 * agent runs, including runs whose outer process still exited 0 ("succeeded").
 *
 * Privacy boundary: these codes are fixed, low-cardinality platform identifiers.
 * Never add customer text, paths, commands, or arbitrary error messages here.
 */
export declare const RUN_PLATFORM_DIAGNOSTIC_CODES: readonly ["git_storage_guard_unavailable", "git_storage_limit", "github_capability_missing", "github_capability_rejected", "github_broker_unavailable", "sandbox_disk_full"];
export type RunPlatformDiagnosticCode = (typeof RUN_PLATFORM_DIAGNOSTIC_CODES)[number];
export declare function isRunPlatformDiagnosticCode(value: unknown): value is RunPlatformDiagnosticCode;
/**
 * Classify known platform guard/launcher diagnostic messages from run text.
 * Pure and deterministic; returns sorted unique diagnostic codes.
 */
export declare function detectRunPlatformDiagnostics(text: string): RunPlatformDiagnosticCode[];
//# sourceMappingURL=run-diagnostics.d.ts.map