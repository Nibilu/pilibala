/**
 * Google Antigravity model identity. A model id is `<family>-<level>`: the
 * family is the base model and the level is its thinking level. The ACP
 * server spells levels `minimal, low, medium, high, extra_high`. A Google
 * account's catalog uses the Antigravity CLI's spellings instead: `xhigh` for
 * extra high, plus `max`, and a few legacy ids that do not encode their level.
 * Ids round-trip exactly: formatting a parsed id restores its own spelling.
 */
export declare const ANTIGRAVITY_THINKING_LEVELS: readonly ["minimal", "low", "medium", "high", "extra_high"];
export type AntigravityThinkingLevel = (typeof ANTIGRAVITY_THINKING_LEVELS)[number];
/** `max` exists only in Google account catalogs; the server has no equivalent. */
export type AntigravityModelLevel = AntigravityThinkingLevel | "max";
export type AntigravityLevelSpelling = "server" | "account" | "legacy";
export interface AntigravityModelVariant {
    familyId: string;
    level: AntigravityModelLevel;
    spelling: AntigravityLevelSpelling;
    /** Present when the account id ends in `-effort`, which formatting keeps. */
    effortSuffix?: true;
}
/** Parses a model id from any Antigravity catalog, or null when it has no level. */
export declare function parseAntigravityModelId(id: string, options?: {
    catalog?: "server" | "account";
}): AntigravityModelVariant | null;
/** The exact inverse of `parseAntigravityModelId` for the same spelling. */
export declare function formatAntigravityModelId(variant: AntigravityModelVariant): string;
/** Converts an account-catalog level to the server's enum; `max` has none. */
export declare function antigravityServerThinkingLevel(level: string): AntigravityThinkingLevel | null;
export declare function antigravityThinkingLevelLabel(level: AntigravityModelLevel): string;
export interface AntigravityModelChoice {
    familyId: string;
    familyLabel: string;
    level: AntigravityModelLevel;
    levelLabel: string;
}
/** Family and level for a picker. The family label comes from the catalog, or
 * from the provider's own label with its level parenthetical removed. */
export declare function antigravityModelChoice(model: {
    id: string;
    label?: string;
}, options?: {
    catalog?: "server" | "account";
}): AntigravityModelChoice | null;
/** Gemini 4 families need a Gemini API plan with Gemini 4 quota when used with
 * an API key (the free tier has none). */
export declare function antigravityModelNeedsPaidGeminiApiPlan(id: string): boolean;
export declare const ANTIGRAVITY_PAID_PLAN_NOTE = "needs a paid Gemini API plan";
/** Model suggestions for a Google API-key connection, generated from the pinned
 * runtime. These are suggestions, not an allowlist: an explicit id stays
 * accepted and native admission decides. */
export declare function antigravityApiKeyModels(): Array<{
    id: string;
    label: string;
}>;
export declare const ANTIGRAVITY_API_KEY_DEFAULT_MODEL: "gemini-3.1-pro-low";
export declare const ANTIGRAVITY_RUNTIME_CATALOG_VERSION: "1.5.19";
/** Every server-catalog id of one family, in the server's priority order. */
export declare function antigravityFamilyModelIds(familyId: string): string[];
export type AntigravityAuthRoute = "api_key" | "subscription";
/** Plain-language reason and fix when Google refuses a model for a connection.
 * Names only the model; never a provider code. */
export declare function antigravityModelRefusalMessage(modelId: string, route: AntigravityAuthRoute): string;
//# sourceMappingURL=antigravity-models.d.ts.map