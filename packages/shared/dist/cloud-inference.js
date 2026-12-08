import { z } from "zod";
import { AI_PROVIDERS } from "./ai-connections.js";
const CLOUD_TRIAL_AUTH_METHODS = ["subscription", "api_key"];
export const CLOUD_TRIAL_EXHAUSTED_ERROR_CODE = "cloud_trial_exhausted";
export const CLOUD_TRIAL_WORK_REQUIRES_MODEL_ERROR_CODE = "cloud_trial_work_requires_model";
export const CLOUD_TRIAL_DEFAULT_MODEL = "openrouter/openai/gpt-6-luna";
export const CLOUD_TRIAL_DEFAULT_LIMIT_USD_CENTS = 100;
export const ONBOARDING_FLOW_FLAG_KEY = "onboarding-flow";
export const DEFAULT_ONBOARDING_VARIANT = "baseline";
export const FREE_INFERENCE_ONBOARDING_VARIANT = "free_inference_1";
export function normalizeOnboardingVariant(raw) {
    const trimmed = raw?.trim();
    return trimmed ? trimmed : DEFAULT_ONBOARDING_VARIANT;
}
export function isFreeInferenceOnboardingVariant(variant) {
    return normalizeOnboardingVariant(variant) === FREE_INFERENCE_ONBOARDING_VARIANT;
}
export const CLOUD_TRIAL_GATE_REASONS = ["exhausted", "work_requires_model"];
/**
 * Canonical starter-trial model normalizer used across onboarding seed, UI,
 * and server proxy/key-store so every layer agrees on the `openrouter/` prefix.
 */
export function resolveCloudTrialModel(raw) {
    const trimmed = raw?.trim();
    if (!trimmed)
        return CLOUD_TRIAL_DEFAULT_MODEL;
    return trimmed.startsWith("openrouter/") ? trimmed : `openrouter/${trimmed}`;
}
export const CLOUD_TRIAL_INFERENCE_STATUSES = [
    "unavailable",
    "not_issued",
    "active",
    "exhausted",
    "disabled",
    "ineligible",
    "migrated",
];
export const migrateCloudTrialAgentsSchema = z
    .object({
    connectionId: z.string().uuid(),
    grantId: z.string().uuid(),
    provider: z.enum(AI_PROVIDERS),
    method: z.enum(CLOUD_TRIAL_AUTH_METHODS),
    ownership: z.enum(["personal", "shared"]).default("personal"),
    model: z.string().trim().min(1).max(200).optional(),
    agentIds: z.array(z.string().uuid()).max(200).optional(),
    resumeBlockedWork: z.boolean().default(true),
})
    .strict();
export const cloudTrialTelemetryEventSchema = z.discriminatedUnion("event", [
    z.object({
        event: z.literal("onboarding_exposure"),
        surface: z.enum(["onboarding_wizard", "onboarding_seed"]).default("onboarding_wizard"),
    }).strict(),
    z.object({
        event: z.literal("modal_shown"),
        trialAgentCount: z.number().int().nonnegative().max(1000),
        gateReason: z.enum(CLOUD_TRIAL_GATE_REASONS).optional(),
    }).strict(),
]);
const cloudTrialMigrationTargetOverrideSchema = z
    .object({
    adapterType: z.string().trim().min(1).max(100).optional(),
    runnerProvider: z.string().trim().min(1).max(100).optional(),
    acpxAgent: z.string().trim().min(1).max(100).optional(),
    model: z.string().trim().min(1).max(200).optional(),
})
    .strict();
/**
 * Parses deployment-owned migration target overrides from a JSON string
 * (e.g. `PILIBALA_CLOUD_TRIAL_MIGRATION_TARGETS`). Fails closed to `{}` on
 * invalid input so a malformed env value never crashes startup.
 */
export function parseCloudTrialMigrationTargetsEnv(raw) {
    const trimmed = raw?.trim();
    if (!trimmed)
        return {};
    try {
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            return {};
        const result = {};
        for (const provider of AI_PROVIDERS) {
            const candidate = parsed[provider];
            if (!candidate)
                continue;
            const validated = cloudTrialMigrationTargetOverrideSchema.safeParse(candidate);
            if (validated.success) {
                result[provider] = validated.data;
            }
        }
        return result;
    }
    catch {
        return {};
    }
}
/**
 * Maps a newly connected user AI provider to the runner harness + model used
 * when migrating agents off starter inference. Deployment repositories may
 * supply `configuredTargets` (via `PILIBALA_CLOUD_TRIAL_MIGRATION_TARGETS`)
 * to override adapter/provider/model defaults without a Core release.
 */
export function defaultMigrationTargetForProvider(provider, _method, overrideModel, configuredTargets) {
    const customModel = overrideModel?.trim() || undefined;
    const configured = configuredTargets?.[provider];
    let base;
    switch (provider) {
        case "openai":
            base = {
                adapterType: "pilibala_runner",
                runnerProvider: "codex",
                model: "gpt-6-luna",
            };
            break;
        case "anthropic":
            base = {
                adapterType: "pilibala_runner",
                runnerProvider: "claude",
                model: "claude-sonnet-4-6",
            };
            break;
        case "google":
            base = {
                adapterType: "pilibala_runner",
                runnerProvider: "acpx",
                acpxAgent: "antigravity",
                model: "gemini-2.5-pro",
            };
            break;
        case "xai":
            base = {
                adapterType: "grok_local",
                model: "grok-4",
            };
            break;
        case "openrouter":
            base = {
                adapterType: "pilibala_runner",
                runnerProvider: "opencode",
                model: CLOUD_TRIAL_DEFAULT_MODEL,
            };
            break;
        case "github":
            base = {
                adapterType: "pilibala_runner",
                runnerProvider: "acpx",
                acpxAgent: "copilot",
                model: "gpt-5.6-luna",
            };
            break;
    }
    const merged = {
        adapterType: configured?.adapterType ?? base.adapterType,
        ...(configured?.runnerProvider !== undefined
            ? { runnerProvider: configured.runnerProvider }
            : base.runnerProvider !== undefined
                ? { runnerProvider: base.runnerProvider }
                : {}),
        ...(configured?.acpxAgent !== undefined
            ? { acpxAgent: configured.acpxAgent }
            : base.acpxAgent !== undefined
                ? { acpxAgent: base.acpxAgent }
                : {}),
        model: customModel ?? configured?.model ?? base.model,
    };
    return merged;
}
export function isAgentUsingCloudTrialInference(runtimeConfig) {
    if (!runtimeConfig || typeof runtimeConfig !== "object" || Array.isArray(runtimeConfig)) {
        return false;
    }
    return runtimeConfig.cloudTrialInference === true;
}
//# sourceMappingURL=cloud-inference.js.map