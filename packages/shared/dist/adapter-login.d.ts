export type AdapterLoginCommandKey = "claude" | "codex" | "grok";
export declare const ADAPTER_LOGIN_CREDENTIAL_SOURCE: Readonly<Record<AdapterLoginCommandKey, "terminal" | "file">>;
export declare function adapterLoginCommandKey(adapterType: string): AdapterLoginCommandKey | undefined;
export declare function isAdapterLoginCommandKey(value: unknown): value is AdapterLoginCommandKey;
export declare function adapterLoginTypes(): string[];
//# sourceMappingURL=adapter-login.d.ts.map