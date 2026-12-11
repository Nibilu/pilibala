import { z } from "zod";
/**
 * Canonical onboarding funnel event names.
 *
 * Existing names (`onboarding_opened`, `onboarding_step_viewed`,
 * `onboarding_step_completed`, `onboarding_step_failed`, `onboarding_dismissed`,
 * `agent_chat_message_sent`) are preserved verbatim so existing PostHog
 * insights continue working seamlessly once emitted server-side.
 */
export declare const ONBOARDING_TELEMETRY_EVENTS: {
    readonly workspaceLoaded: "onboarding_workspace_loaded";
    readonly opened: "onboarding_opened";
    readonly stepViewed: "onboarding_step_viewed";
    readonly stepSubmitted: "onboarding_step_submitted";
    readonly stepCompleted: "onboarding_step_completed";
    readonly stepFailed: "onboarding_step_failed";
    readonly stepNavigated: "onboarding_step_navigated";
    readonly dismissed: "onboarding_dismissed";
    readonly mobileHandoffAction: "onboarding_mobile_handoff_action";
    readonly trialCtaClicked: "onboarding_trial_cta_clicked";
    readonly modelSourceSelected: "onboarding_model_source_selected";
    readonly credentialModeSwitched: "onboarding_credential_mode_switched";
    readonly oauthProgress: "onboarding_oauth_progress";
    readonly apiKeySubmitted: "onboarding_api_key_submitted";
    readonly advancedToggled: "onboarding_advanced_toggled";
    readonly launchClicked: "onboarding_launch_clicked";
    readonly chatMessageSent: "agent_chat_message_sent";
};
export declare const ONBOARDING_ANALYTICS_STEPS: readonly ["name_org", "create_agent", "connect_model", "review", "launch"];
export type OnboardingAnalyticsStep = (typeof ONBOARDING_ANALYTICS_STEPS)[number];
export declare const ONBOARDING_ANALYTICS_OUTCOMES: readonly ["subscription", "api_key", "cloud_trial", "succeeded", "failed"];
export type OnboardingAnalyticsOutcome = (typeof ONBOARDING_ANALYTICS_OUTCOMES)[number];
export declare const ONBOARDING_FAILURE_REASONS: readonly ["company_create_failed", "api_key_save_failed", "api_key_rejected", "subscription_login_failed", "environment_test_failed", "agent_create_failed", "cloud_trial_failed", "launch_failed", "greeting_failed"];
export type OnboardingFailureReason = (typeof ONBOARDING_FAILURE_REASONS)[number];
export declare const AGENT_CHAT_SURFACES: readonly ["onboarding_chat", "agent_chat"];
export type AgentChatSurface = (typeof AGENT_CHAT_SURFACES)[number];
export declare const ONBOARDING_CREDENTIAL_MODES: readonly ["subscription", "api_key"];
export type OnboardingCredentialMode = (typeof ONBOARDING_CREDENTIAL_MODES)[number];
export declare const ONBOARDING_OPEN_SOURCES: readonly ["auto_open", "route", "manual", "resume_draft"];
export type OnboardingOpenSource = (typeof ONBOARDING_OPEN_SOURCES)[number];
export declare const ONBOARDING_WORKSPACE_SKIP_REASONS: readonly ["has_agent", "not_home_route", "already_offered", "no_company"];
export type OnboardingWorkspaceSkipReason = (typeof ONBOARDING_WORKSPACE_SKIP_REASONS)[number];
export declare const ONBOARDING_DISMISS_METHODS: readonly ["close_button", "escape", "backdrop", "unmount"];
export type OnboardingDismissMethod = (typeof ONBOARDING_DISMISS_METHODS)[number];
export declare const ONBOARDING_MOBILE_HANDOFF_ACTIONS: readonly ["shown", "expanded", "copy_link", "copy_link_manual", "dismissed"];
export type OnboardingMobileHandoffAction = (typeof ONBOARDING_MOBILE_HANDOFF_ACTIONS)[number];
export declare const ONBOARDING_OAUTH_STAGES: readonly ["started", "auth_link_opened", "code_submitted", "connected", "retried", "abandoned"];
export type OnboardingOAuthStage = (typeof ONBOARDING_OAUTH_STAGES)[number];
export declare const onboardingTelemetryEventSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    event: z.ZodLiteral<"onboarding_workspace_loaded">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    hasCompany: z.ZodBoolean;
    hasAgent: z.ZodBoolean;
    willAutoOpen: z.ZodBoolean;
    skipReason: z.ZodOptional<z.ZodEnum<{
        already_offered: "already_offered";
        has_agent: "has_agent";
        no_company: "no_company";
        not_home_route: "not_home_route";
    }>>;
    isMobile: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_opened">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    step: z.ZodOptional<z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>>;
    source: z.ZodOptional<z.ZodEnum<{
        auto_open: "auto_open";
        manual: "manual";
        resume_draft: "resume_draft";
        route: "route";
    }>>;
    isMobile: z.ZodOptional<z.ZodBoolean>;
    resumedDraft: z.ZodOptional<z.ZodBoolean>;
    hasExistingCompany: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_step_viewed">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    step: z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>;
    cloudTrialAvailable: z.ZodOptional<z.ZodBoolean>;
    mobileHandoffShown: z.ZodOptional<z.ZodBoolean>;
    savedKeysCount: z.ZodOptional<z.ZodNumber>;
    hasExistingSubscription: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_step_submitted">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    step: z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>;
    via: z.ZodOptional<z.ZodEnum<{
        button: "button";
        enter: "enter";
    }>>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_step_completed">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    step: z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>;
    outcome: z.ZodOptional<z.ZodEnum<{
        api_key: "api_key";
        cloud_trial: "cloud_trial";
        failed: "failed";
        subscription: "subscription";
        succeeded: "succeeded";
    }>>;
    provider: z.ZodOptional<z.ZodString>;
    adapterType: z.ZodOptional<z.ZodString>;
    role: z.ZodOptional<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_step_failed">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    step: z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>;
    reason: z.ZodEnum<{
        agent_create_failed: "agent_create_failed";
        api_key_rejected: "api_key_rejected";
        api_key_save_failed: "api_key_save_failed";
        cloud_trial_failed: "cloud_trial_failed";
        company_create_failed: "company_create_failed";
        environment_test_failed: "environment_test_failed";
        greeting_failed: "greeting_failed";
        launch_failed: "launch_failed";
        subscription_login_failed: "subscription_login_failed";
    }>;
    provider: z.ZodOptional<z.ZodString>;
    adapterType: z.ZodOptional<z.ZodString>;
    method: z.ZodOptional<z.ZodEnum<{
        api_key: "api_key";
        subscription: "subscription";
    }>>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_step_navigated">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    fromStep: z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>;
    toStep: z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>;
    direction: z.ZodEnum<{
        back: "back";
        jump: "jump";
    }>;
    via: z.ZodEnum<{
        back_button: "back_button";
        step_indicator: "step_indicator";
    }>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_dismissed">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    step: z.ZodOptional<z.ZodEnum<{
        connect_model: "connect_model";
        create_agent: "create_agent";
        launch: "launch";
        name_org: "name_org";
        review: "review";
    }>>;
    connectPhase: z.ZodOptional<z.ZodString>;
    hadError: z.ZodOptional<z.ZodBoolean>;
    method: z.ZodOptional<z.ZodEnum<{
        backdrop: "backdrop";
        close_button: "close_button";
        escape: "escape";
        unmount: "unmount";
    }>>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_mobile_handoff_action">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    action: z.ZodEnum<{
        copy_link: "copy_link";
        copy_link_manual: "copy_link_manual";
        dismissed: "dismissed";
        expanded: "expanded";
        shown: "shown";
    }>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_trial_cta_clicked">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    surface: z.ZodDefault<z.ZodEnum<{
        onboarding_wizard: "onboarding_wizard";
    }>>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_model_source_selected">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    adapterType: z.ZodString;
    provider: z.ZodOptional<z.ZodString>;
    credentialMode: z.ZodEnum<{
        api_key: "api_key";
        subscription: "subscription";
    }>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_credential_mode_switched">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    fromMode: z.ZodEnum<{
        api_key: "api_key";
        subscription: "subscription";
    }>;
    toMode: z.ZodEnum<{
        api_key: "api_key";
        subscription: "subscription";
    }>;
    adapterType: z.ZodOptional<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_oauth_progress">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    stage: z.ZodEnum<{
        abandoned: "abandoned";
        auth_link_opened: "auth_link_opened";
        code_submitted: "code_submitted";
        connected: "connected";
        retried: "retried";
        started: "started";
    }>;
    provider: z.ZodOptional<z.ZodString>;
    adapterType: z.ZodOptional<z.ZodString>;
    phase: z.ZodOptional<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_api_key_submitted">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    provider: z.ZodOptional<z.ZodString>;
    adapterType: z.ZodOptional<z.ZodString>;
    usedSavedKey: z.ZodBoolean;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_advanced_toggled">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    adapterType: z.ZodOptional<z.ZodString>;
    open: z.ZodBoolean;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"onboarding_launch_clicked">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    adapterType: z.ZodOptional<z.ZodString>;
    provider: z.ZodOptional<z.ZodString>;
    outcome: z.ZodOptional<z.ZodEnum<{
        api_key: "api_key";
        cloud_trial: "cloud_trial";
        failed: "failed";
        subscription: "subscription";
        succeeded: "succeeded";
    }>>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodLiteral<"agent_chat_message_sent">;
    companyId: z.ZodOptional<z.ZodString>;
    occurredAt: z.ZodOptional<z.ZodString>;
    surface: z.ZodEnum<{
        agent_chat: "agent_chat";
        onboarding_chat: "onboarding_chat";
    }>;
    chatId: z.ZodOptional<z.ZodString>;
    messageId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>], "event">;
export type OnboardingTelemetryEventInput = z.infer<typeof onboardingTelemetryEventSchema>;
/**
 * Converts a validated onboarding telemetry payload into flat snake_case
 * PostHog event properties (excluding `event` and `companyId`, which belong
 * to the event name and context respectively).
 */
export declare function onboardingTelemetryEventToPostHogProperties(input: OnboardingTelemetryEventInput): Record<string, string | number | boolean>;
//# sourceMappingURL=onboarding-telemetry.d.ts.map