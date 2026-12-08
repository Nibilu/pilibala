export declare const DEFAULT_PILIBALA_INSTANCE_ID = "default";
export declare const PILIBALA_CONFIG_BASENAME = "config.json";
export declare const PILIBALA_ENV_FILENAME = ".env";
export declare function expandHomePrefix(value: string): string;
export declare function resolvePilibalaHomeDir(homeOverride?: string): string;
export declare function resolvePilibalaInstanceId(instanceIdOverride?: string): string;
export declare function resolvePilibalaInstanceRoot(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolvePilibalaInstanceConfigPath(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolvePilibalaConfigPathForInstance(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolvePilibalaEnvPathForConfig(configPath: string): string;
export declare function resolveDefaultEmbeddedPostgresDir(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolveDefaultLogsDir(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolveDefaultSecretsKeyFilePath(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolveDefaultStorageDir(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolveDefaultBackupDir(input?: {
    homeDir?: string;
    instanceId?: string;
}): string;
export declare function resolveHomeAwarePath(value: string): string;
//# sourceMappingURL=home-paths.d.ts.map