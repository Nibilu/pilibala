export const PILIBALA_EVAL_KERNEL_COMPATIBILITY = Object.freeze({
    schema: "pilibala.eval-kernel.compatibility.v1",
    packageName: "@pilibalaai/pilibala-eval-kernel",
    packageVersion: "0.1.0",
    apiVersion: 1,
});
export class PilibalaEvalKernelConfigurationError extends Error {
    code = "pilibala_eval_kernel_configuration_invalid";
    constructor(message) {
        super(message);
        this.name = "PilibalaEvalKernelConfigurationError";
    }
}
/**
 * Generic deterministic matrix orchestration. Scenario definitions, provider
 * configuration, scorers, reports, and persistence remain caller-owned.
 */
export async function runPilibalaEvalMatrix(input) {
    assertUniqueNonEmptyIds("scenario", input.scenarios);
    assertUniqueNonEmptyIds("candidate", input.candidates);
    for (const candidate of input.candidates) {
        await candidate.preflight?.();
    }
    const results = [];
    for (const scenario of input.scenarios) {
        for (const candidate of input.candidates) {
            const output = await input.execute({ scenario, candidate });
            const score = await input.score({ scenario, candidate, output });
            results.push(Object.freeze({
                scenarioId: scenario.id,
                candidateId: candidate.id,
                output,
                score,
            }));
        }
    }
    return Object.freeze(results);
}
function assertUniqueNonEmptyIds(kind, values) {
    if (values.length === 0) {
        throw new PilibalaEvalKernelConfigurationError(`${kind} list must not be empty`);
    }
    const ids = new Set();
    for (const value of values) {
        if (value.id.trim().length === 0) {
            throw new PilibalaEvalKernelConfigurationError(`${kind} id must not be empty`);
        }
        if (ids.has(value.id)) {
            throw new PilibalaEvalKernelConfigurationError(`duplicate ${kind} id: ${value.id}`);
        }
        ids.add(value.id);
    }
}
//# sourceMappingURL=index.js.map