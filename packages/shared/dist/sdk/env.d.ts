export interface StoredProfileConfig {
    apiKey?: string;
    agent_api_key?: string;
    agentApiKey?: string;
    token?: string;
    apiBase?: string;
    companyId?: string;
}
export interface StoredContextConfig {
    apiBase?: string;
    apiUrl?: string;
    apiKey?: string;
    token?: string;
    companyId?: string;
    defaultCompanyId?: string;
    profile?: string;
    fromRepoLocal?: boolean;
}
export declare function sameOriginUrl(a?: string, b?: string): boolean;
export interface NodeRuntimeEnv {
    apiBase?: string;
    apiKey?: string;
    company?: string;
    profile?: string;
}
export declare function isNodeRuntime(): boolean;
export declare function readTrustedContext(homeDirOverride?: string): StoredContextConfig | null;
export declare function readStoredBoardAuthToken(apiBase: string, homeDirOverride?: string): string | undefined;
export declare function readStoredContext(homeDirOverride?: string): StoredContextConfig | null;
export declare function readStoredProfile(profile: string, homeDirOverride?: string): StoredProfileConfig | null;
export declare function extractProfileApiKey(cfg: StoredProfileConfig | null): string | undefined;
export declare function readNodeEnv(): NodeRuntimeEnv;
//# sourceMappingURL=env.d.ts.map