export declare const PILIBALA_EVAL_KERNEL_COMPATIBILITY: Readonly<{
    schema: "pilibala.eval-kernel.compatibility.v1";
    packageName: "@pilibalaai/pilibala-eval-kernel";
    packageVersion: "0.1.0";
    apiVersion: 1;
}>;
export interface PilibalaEvalScenario<TInput = unknown> {
    readonly id: string;
    readonly input: TInput;
}
export interface PilibalaEvalCandidate<TCandidate = unknown> {
    readonly id: string;
    readonly config: TCandidate;
    /** Fail-closed runner/catalog/provider compatibility check. */
    readonly preflight?: () => void | Promise<void>;
}
export interface PilibalaEvalResult<TOutput = unknown, TScore = unknown> {
    readonly scenarioId: string;
    readonly candidateId: string;
    readonly output: TOutput;
    readonly score: TScore;
}
export declare class PilibalaEvalKernelConfigurationError extends Error {
    readonly code: "pilibala_eval_kernel_configuration_invalid";
    constructor(message: string);
}
/**
 * Generic deterministic matrix orchestration. Scenario definitions, provider
 * configuration, scorers, reports, and persistence remain caller-owned.
 */
export declare function runPilibalaEvalMatrix<TInput, TCandidate, TOutput, TScore>(input: {
    readonly scenarios: readonly PilibalaEvalScenario<TInput>[];
    readonly candidates: readonly PilibalaEvalCandidate<TCandidate>[];
    readonly execute: (context: {
        readonly scenario: PilibalaEvalScenario<TInput>;
        readonly candidate: PilibalaEvalCandidate<TCandidate>;
    }) => Promise<TOutput>;
    readonly score: (context: {
        readonly scenario: PilibalaEvalScenario<TInput>;
        readonly candidate: PilibalaEvalCandidate<TCandidate>;
        readonly output: TOutput;
    }) => Promise<TScore> | TScore;
}): Promise<readonly PilibalaEvalResult<TOutput, TScore>[]>;
//# sourceMappingURL=index.d.ts.map