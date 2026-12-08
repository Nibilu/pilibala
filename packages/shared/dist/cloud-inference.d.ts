import { z } from "zod";
import { type AiAuthMethod, type AiProvider } from "./ai-connections.js";
export declare const CLOUD_TRIAL_EXHAUSTED_ERROR_CODE: "cloud_trial_exhausted";
export declare const CLOUD_TRIAL_WORK_REQUIRES_MODEL_ERROR_CODE: "cloud_trial_work_requires_model";
export declare const CLOUD_TRIAL_DEFAULT_MODEL: "openrouter/openai/gpt-6-luna";
export declare const CLOUD_TRIAL_DEFAULT_LIMIT_USD_CENTS: 100;
export declare const ONBOARDING_FLOW_FLAG_KEY: "onboarding-flow";
export declare const DEFAULT_ONBOARDING_VARIANT: "baseline";
export declare const FREE_INFERENCE_ONBOARDING_VARIANT: "free_inference_1";
export type OnboardingVariant = string;
export declare function normalizeOnboardingVariant(raw?: string | null): OnboardingVariant;
export declare function isFreeInferenceOnboardingVariant(variant?: string | null): boolean;
export declare const CLOUD_TRIAL_GATE_REASONS: readonly ["exhausted", "work_requires_model"];
export type CloudTrialGateReason = (typeof CLOUD_TRIAL_GATE_REASONS)[number];
/**
 * Canonical starter-trial model normalizer used across onboarding seed, UI,
 * and server proxy/key-store so every layer agrees on the `openrouter/` prefix.
 */
export declare function resolveCloudTrialModel(raw?: string | null): string;
export declare const CLOUD_TRIAL_INFERENCE_STATUSES: readonly ["unavailable", "not_issued", "active", "exhausted", "disabled", "ineligible", "migrated"];
export type CloudTrialInferenceState = (typeof CLOUD_TRIAL_INFERENCE_STATUSES)[number];
export interface CloudTrialBlockedRunSummary {
    runId: string;
    agentId: string;
    issueId: string | null;
    failedAt: string;
}
export interface CloudTrialHeldIssueSummary {
    id: string;
    identifier: string | null;
    title: string;
    assigneeAgentId: string | null;
    heldAt: string;
}
export interface CloudTrialInferenceStatus {
    enabled: boolean;
    /** Assigned onboarding experiment variant ("baseline", "free_inference_1", or future variants). */
    onboardingVariant: OnboardingVariant;
    provider: "openrouter";
    status: CloudTrialInferenceState;
    reason?: string;
    /** Active connect-model gate reason, or null when unblocked. */
    gateReason: CloudTrialGateReason | null;
    /** True when trial-only LLM/chat runs are blocked until the user connects a model provider. */
    llmBlocked: boolean;
    /** Issue IDs created while on trial-only inference whose execution is held until model connection. */
    heldIssueIds: string[];
    /** Human-readable summaries of held tasks/subtasks for modal copy. */
    heldIssues: CloudTrialHeldIssueSummary[];
    limitUsdCents: number;
    spentUsdCents: number;
    remainingUsdCents: number;
    defaultModel: string;
    /** Whether the requesting user has permission to migrate all trial agents in this company. */
    canMigrate: boolean;
    /** Non-terminated agents in this company currently configured to use Cloud starter inference. */
    trialAgentIds: string[];
    /** Human-readable summaries of trial-bound agents for modal copy. */
    trialAgents: Array<{
        id: string;
        name: string;
        role: string;
        title: string | null;
    }>;
    /** Most recent run blocked by trial exhaustion, if any. */
    blockedRun: CloudTrialBlockedRunSummary | null;
}
export declare const migrateCloudTrialAgentsSchema: z.ZodObject<{
    connectionId: z.ZodString;
    grantId: z.ZodString;
    provider: z.ZodEnum<{
        anthropic: "anthropic";
        github: "github";
        google: "google";
        openai: "openai";
        openrouter: "openrouter";
        xai: "xai";
    }>;
    method: z.ZodEnum<{
        api_key: "api_key";
        subscription: "subscription";
    }>;
    ownership: z.ZodDefault<z.ZodEnum<{
        personal: "personal";
        shared: "shared";
    }>>;
    model: z.ZodOptional<z.ZodString>;
    agentIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    resumeBlockedWork: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strict>;
export type MigrateCloudTrialAgentsInput = z.infer<typeof migrateCloudTrialAgentsSchema>;
export declare const cloudTrialTelemetryEventSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    event: z.ZodLiteral<"onboarding_exposure">;
    surface: z.ZodDefault<z.ZodEnum<{
        onboarding_seed: "onboarding_seed";
        onboarding_wizard: "onboarding_wizard";
    }>>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"modal_shown">;
    trialAgentCount: z.ZodNumber;
    gateReason: z.ZodOptional<z.ZodEnum<{
        exhausted: "exhausted";
        work_requires_model: "work_requires_model";
    }>>;
}, z.core.$strict>], "event">;
export type CloudTrialTelemetryEventInput = z.infer<typeof cloudTrialTelemetryEventSchema>;
export interface MigratedCloudTrialAgentSummary {
    agentId: string;
    name: string;
    adapterType: string;
    runnerProvider?: string;
    acpxAgent?: string;
    model: string;
}
export interface MigrateCloudTrialAgentsResult {
    migratedCount: number;
    agents: MigratedCloudTrialAgentSummary[];
    resumedRunIds: string[];
    resumedIssueId: string | null;
    resumedIssueIds: string[];
}
export interface CloudTrialMigrationTarget {
    adapterType: string;
    runnerProvider?: string;
    acpxAgent?: string;
    model: string;
}
export type CloudTrialMigrationTargetOverrides = Partial<Record<AiProvider, Partial<CloudTrialMigrationTarget>>>;
/**
 * Parses deployment-owned migration target overrides from a JSON string
 * (e.g. `PILIBALA_CLOUD_TRIAL_MIGRATION_TARGETS`). Fails closed to `{}` on
 * invalid input so a malformed env value never crashes startup.
 */
export declare function parseCloudTrialMigrationTargetsEnv(raw?: string | null): CloudTrialMigrationTargetOverrides;
/**
 * Maps a newly connected user AI provider to the runner harness + model used
 * when migrating agents off starter inference. Deployment repositories may
 * supply `configuredTargets` (via `PILIBALA_CLOUD_TRIAL_MIGRATION_TARGETS`)
 * to override adapter/provider/model defaults without a Core release.
 */
export declare function defaultMigrationTargetForProvider(provider: AiProvider, _method: AiAuthMethod, overrideModel?: string, configuredTargets?: CloudTrialMigrationTargetOverrides): CloudTrialMigrationTarget;
export declare function isAgentUsingCloudTrialInference(runtimeConfig: unknown): boolean;
//# sourceMappingURL=cloud-inference.d.ts.map