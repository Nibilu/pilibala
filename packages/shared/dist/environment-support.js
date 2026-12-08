import { adapterLoginCommandKey } from "./adapter-login.js";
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
export function resolveDeclaredSandboxCapabilities(driver) {
    const declared = { ...(driver.sandboxCapabilities ?? {}) };
    if (declared.reusableLeases === undefined && driver.supportsReusableLeases !== undefined) {
        declared.reusableLeases = driver.supportsReusableLeases;
    }
    return declared;
}
const REMOTE_MANAGED_ADAPTERS = new Set([
    "claude_local",
    "codex_local",
    "pilibala_runner",
    "cursor",
    "gemini_local",
    "grok_local",
    "kimi_local",
    "opencode_local",
    "pi_local",
]);
export function adapterSupportsRemoteManagedEnvironments(adapterType) {
    return REMOTE_MANAGED_ADAPTERS.has(adapterType);
}
export function supportedEnvironmentDriversForAdapter(adapterType) {
    if (adapterType === "pilibala_runner")
        return ["local", "ssh", "sandbox", "plugin"];
    return adapterSupportsRemoteManagedEnvironments(adapterType)
        ? ["local", "ssh", "sandbox"]
        : ["local"];
}
export function supportedSandboxProvidersForAdapter(adapterType, additionalProviders = []) {
    return adapterSupportsRemoteManagedEnvironments(adapterType)
        ? Array.from(new Set(additionalProviders))
        : [];
}
export function isEnvironmentDriverSupportedForAdapter(adapterType, driver) {
    return supportedEnvironmentDriversForAdapter(adapterType).includes(driver);
}
export function isSandboxProviderSupportedForAdapter(adapterType, provider, additionalProviders = []) {
    if (!provider)
        return false;
    return supportedSandboxProvidersForAdapter(adapterType, additionalProviders).includes(provider);
}
export function getAdapterEnvironmentSupport(adapterType, additionalSandboxProviders = []) {
    const supportedDrivers = new Set(supportedEnvironmentDriversForAdapter(adapterType));
    const supportedProviders = new Set(supportedSandboxProvidersForAdapter(adapterType, additionalSandboxProviders));
    const sandboxProviders = {
        fake: "unsupported",
    };
    for (const provider of additionalSandboxProviders) {
        sandboxProviders[provider] = supportedProviders.has(provider)
            ? "supported"
            : "unsupported";
    }
    return {
        adapterType,
        drivers: {
            local: supportedDrivers.has("local") ? "supported" : "unsupported",
            ssh: supportedDrivers.has("ssh") ? "supported" : "unsupported",
            sandbox: supportedDrivers.has("sandbox") ? "supported" : "unsupported",
            plugin: supportedDrivers.has("plugin") ? "supported" : "unsupported",
        },
        sandboxProviders,
    };
}
export function getEnvironmentCapabilities(adapterTypes, options = {}) {
    const pluginProviderKeys = Object.keys(options.sandboxProviders ?? {});
    const sandboxProviders = {
        fake: {
            status: "unsupported",
            supportsSavedProbe: true,
            supportsUnsavedProbe: true,
            supportsRunExecution: false,
            // The fake provider runtime declares false. The presentation must match
            // it, so execution and presentation agree.
            supportsReusableLeases: false,
            supportsInteractiveSetup: false,
            interactiveSetupConnectionTypes: [],
            supportsTemplateCapture: false,
            supportsTemplateDelete: false,
            supportsLoginPty: false,
            displayName: "Fake",
            source: "builtin",
        },
    };
    for (const [provider, capability] of Object.entries(options.sandboxProviders ?? {})) {
        sandboxProviders[provider] = {
            status: capability.status ?? "supported",
            supportsSavedProbe: capability.supportsSavedProbe ?? true,
            supportsUnsavedProbe: capability.supportsUnsavedProbe ?? true,
            supportsRunExecution: capability.supportsRunExecution ?? true,
            // Default absent to false. A manifest that does not declare reusable
            // leases must present as false, so execution (=== true) agrees.
            supportsReusableLeases: capability.supportsReusableLeases ?? false,
            supportsInteractiveSetup: capability.supportsInteractiveSetup ?? false,
            interactiveSetupConnectionTypes: capability.interactiveSetupConnectionTypes ?? [],
            supportsTemplateCapture: capability.supportsTemplateCapture ?? false,
            templateRefKind: capability.templateRefKind,
            templateConfigBinding: capability.templateConfigBinding,
            supportsTemplateDelete: capability.supportsTemplateDelete ?? false,
            supportsLoginPty: capability.supportsLoginPty ?? false,
            displayName: capability.displayName,
            description: capability.description,
            source: capability.source ?? "plugin",
            pluginKey: capability.pluginKey,
            pluginId: capability.pluginId,
            configSchema: capability.configSchema,
        };
    }
    return {
        adapters: adapterTypes.map((adapterType) => getAdapterEnvironmentSupport(adapterType, pluginProviderKeys)),
        drivers: {
            local: "supported",
            ssh: "supported",
            sandbox: "supported",
            plugin: adapterTypes.includes("pilibala_runner") ? "supported" : "unsupported",
        },
        sandboxProviders,
    };
}
/** Eligible environments of the first usable driver, indexed for environment pickers. */
export function pluginLoginChoices(targets, adapter, computer) {
    const choices = new Set();
    let driver;
    for (const target of targets) {
        if (driver && target.driverKey !== driver)
            break;
        if (!target.loginAdapters.includes(adapter))
            continue;
        if (target.automaticComputerAvailable !== undefined &&
            target.environmentId !== computer?.ownEnvironmentId && (computer?.allowAutomatic === false || !target.automaticComputerAvailable))
            continue;
        driver = target.driverKey;
        choices.add(target.environmentId);
    }
    return choices;
}
/** Resolve only the login transport. Keep the selected environment on ties within one driver. */
export function preferredLoginEnvironmentId(environment, adapter, preferences, computer) {
    if (!environment)
        return null;
    if (environment.driver !== "plugin" || !adapterLoginCommandKey(adapter))
        return environment.id;
    const key = (environment.pluginDriver ?? environment.config)?.pluginKey;
    const targets = typeof key === "string" ? preferences?.[key] : undefined;
    if (!Array.isArray(targets))
        return environment.id;
    const choices = pluginLoginChoices(targets, adapter, computer);
    return choices.has(environment.id) ? environment.id : choices.values().next().value ?? null;
}
export function environmentLoginRequiresAgent(environment, capabilities) {
    if (environment?.driver !== "plugin")
        return false;
    const config = environment.pluginDriver ?? environment.config;
    return capabilities?.loginPtyDrivers?.[`${config?.pluginKey}:${config?.driverKey}`]?.supportsAgentlessLogin !== true;
}
/** Shared presentation rule for both temporary sandboxes and existing computers. */
export function environmentSupportsLoginPty(environment, capabilities, adapterType) {
    if (!environment || !capabilities)
        return false;
    if (environment.driver === "sandbox")
        return typeof environment.config.provider === "string" && capabilities.sandboxProviders[environment.config.provider]?.supportsLoginPty === true;
    if (environment.driver === "plugin") {
        const config = environment.pluginDriver ?? environment.config;
        const driver = capabilities.loginPtyDrivers?.[`${config.pluginKey}:${config.driverKey}`];
        return driver?.supportsLoginPty === true
            && (adapterType === undefined ? driver.loginAdapters.length > 0 : driver.loginAdapters.includes(adapterType));
    }
    return false;
}
//# sourceMappingURL=environment-support.js.map