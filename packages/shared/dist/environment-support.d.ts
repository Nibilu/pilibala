import type { AgentAdapterType, EnvironmentDriver } from "./constants.js";
import type { Environment, SandboxEnvironmentProvider } from "./types/environment.js";
import type { JsonSchema, PluginEnvironmentTemplateConfigBinding, SandboxProviderCapabilities } from "./types/plugin.js";
/**
 * Resolve the DECLARED sandbox capabilities of a provider driver, with the
 * legacy `supportsReusableLeases` flag folded in for compatibility.
 *
 * The result is a partial: a key is present only when the driver declared it,
 * so a caller can tell a declared `false` from an absent key. The nested
 * `sandboxCapabilities.reusableLeases` wins over the legacy flag when both are
 * present. This is the DECLARATION only; the runtime still intersects it with
 * the verified worker methods and any narrowing before it grants a capability.
 */
export declare function resolveDeclaredSandboxCapabilities(driver: {
    supportsReusableLeases?: boolean;
    sandboxCapabilities?: SandboxProviderCapabilities;
}): SandboxProviderCapabilities;
export type EnvironmentSupportStatus = "supported" | "unsupported";
export interface AdapterEnvironmentSupport {
    adapterType: AgentAdapterType;
    drivers: Record<EnvironmentDriver, EnvironmentSupportStatus>;
    sandboxProviders: Record<SandboxEnvironmentProvider, EnvironmentSupportStatus>;
}
export interface EnvironmentProviderCapability {
    status: EnvironmentSupportStatus;
    supportsSavedProbe: boolean;
    supportsUnsavedProbe: boolean;
    supportsRunExecution: boolean;
    supportsReusableLeases: boolean;
    supportsInteractiveSetup: boolean;
    interactiveSetupConnectionTypes: string[];
    supportsTemplateCapture: boolean;
    templateRefKind?: string;
    templateConfigBinding?: PluginEnvironmentTemplateConfigBinding;
    supportsTemplateDelete: boolean;
    supportsLoginPty: boolean;
    displayName?: string;
    description?: string;
    source?: "builtin" | "plugin";
    pluginKey?: string;
    pluginId?: string;
    configSchema?: JsonSchema;
}
export interface PluginLoginTarget {
    environmentId: string;
    /** Present only for computer targets. Direct sign-in can instead use the agent's own environment. */
    automaticComputerAvailable?: boolean;
    driverKey: string;
    loginAdapters: string[];
}
export interface EnvironmentCapabilities {
    /** Company-visible login environments in manifest preference order, keyed by plugin. */
    pluginLoginTargets?: Record<string, PluginLoginTarget[]>;
    /** Namespaced plugin driver keys that can host a login on a saved agent. */
    loginPtyDrivers?: Record<string, {
        supportsLoginPty: boolean;
        supportsAgentlessLogin?: boolean;
        loginAdapters: string[];
    }>;
    adapters: AdapterEnvironmentSupport[];
    drivers: Record<EnvironmentDriver, EnvironmentSupportStatus>;
    sandboxProviders: Record<SandboxEnvironmentProvider, EnvironmentProviderCapability>;
}
export declare function adapterSupportsRemoteManagedEnvironments(adapterType: string): boolean;
export declare function supportedEnvironmentDriversForAdapter(adapterType: string): EnvironmentDriver[];
export declare function supportedSandboxProvidersForAdapter(adapterType: string, additionalProviders?: readonly string[]): SandboxEnvironmentProvider[];
export declare function isEnvironmentDriverSupportedForAdapter(adapterType: string, driver: string): boolean;
export declare function isSandboxProviderSupportedForAdapter(adapterType: string, provider: string | null | undefined, additionalProviders?: readonly string[]): boolean;
export declare function getAdapterEnvironmentSupport(adapterType: AgentAdapterType, additionalSandboxProviders?: readonly string[]): AdapterEnvironmentSupport;
export declare function getEnvironmentCapabilities(adapterTypes: readonly AgentAdapterType[], options?: {
    sandboxProviders?: Record<string, Partial<EnvironmentProviderCapability>>;
}): EnvironmentCapabilities;
type LoginComputerChoice = {
    ownEnvironmentId?: string | null;
    allowAutomatic?: boolean;
};
/** Eligible environments of the first usable driver, indexed for environment pickers. */
export declare function pluginLoginChoices(targets: PluginLoginTarget[], adapter: string, computer?: LoginComputerChoice): Set<string>;
/** Resolve only the login transport. Keep the selected environment on ties within one driver. */
export declare function preferredLoginEnvironmentId(environment: ({
    id: string;
    driver: string;
    config: Record<string, unknown>;
} & Pick<Environment, "pluginDriver">) | null | undefined, adapter: string, preferences?: EnvironmentCapabilities["pluginLoginTargets"], computer?: LoginComputerChoice): string | null;
export declare function environmentLoginRequiresAgent(environment: {
    driver: string;
    config?: Record<string, unknown> | null;
    pluginDriver?: Environment["pluginDriver"];
} | null | undefined, capabilities?: EnvironmentCapabilities | null): boolean;
/** Shared presentation rule for both temporary sandboxes and existing computers. */
export declare function environmentSupportsLoginPty(environment: {
    driver: string;
    config: Record<string, unknown>;
    pluginDriver?: Environment["pluginDriver"];
} | null | undefined, capabilities: EnvironmentCapabilities | null | undefined, adapterType?: string): boolean;
export {};
//# sourceMappingURL=environment-support.d.ts.map