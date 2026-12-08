const LOGIN_COMMAND_KEY_BY_ADAPTER_TYPE = {
    claude_local: "claude",
    codex_local: "codex",
    grok_local: "grok",
};
export const ADAPTER_LOGIN_CREDENTIAL_SOURCE = {
    claude: "terminal",
    codex: "file",
    grok: "file",
};
export function adapterLoginCommandKey(adapterType) {
    return Object.hasOwn(LOGIN_COMMAND_KEY_BY_ADAPTER_TYPE, adapterType)
        ? LOGIN_COMMAND_KEY_BY_ADAPTER_TYPE[adapterType]
        : undefined;
}
export function isAdapterLoginCommandKey(value) {
    return typeof value === "string" && Object.hasOwn(ADAPTER_LOGIN_CREDENTIAL_SOURCE, value);
}
export function adapterLoginTypes() {
    return Object.keys(LOGIN_COMMAND_KEY_BY_ADAPTER_TYPE).sort();
}
//# sourceMappingURL=adapter-login.js.map