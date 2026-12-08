import { ownTestPostgres, type TestPostgresInstance } from "./test-postgres-owner.js";
export declare const EMBEDDED_POSTGRES_TEST_TIMEOUT_MS = 90000;
type EmbeddedPostgresInstance = ReturnType<typeof ownTestPostgres>;
type EmbeddedPostgresCtor = new (opts: {
    databaseDir: string;
    user: string;
    password: string;
    port: number;
    persistent: boolean;
    initdbFlags?: string[];
    onLog?: (message: unknown) => void;
    onError?: (message: unknown) => void;
}) => TestPostgresInstance;
export type EmbeddedPostgresTestSupport = {
    supported: boolean;
    reason?: string;
};
export type EmbeddedPostgresTestDatabase = {
    connectionString: string;
    cleanup(): Promise<void>;
};
type EmbeddedPostgresCtorProvider = () => Promise<EmbeddedPostgresCtor>;
export declare function __setEmbeddedPostgresCtorProviderForTests(provider: EmbeddedPostgresCtorProvider | null): void;
export type EmbeddedPostgresTestDatabaseOptions = {
    maxConnections?: number;
    localOnly?: boolean;
};
declare function startEmbeddedPostgresWithRetry(tempDirPrefix: string, options?: EmbeddedPostgresTestDatabaseOptions): Promise<{
    port: number;
    dataDir: string;
    instance: EmbeddedPostgresInstance;
}>;
export type EmbeddedPostgresStartMode = "template" | "fresh";
export declare function computeEmbeddedPostgresTemplateKey(migrationsDir?: string, input?: {
    packageVersion?: string;
    initdbFlags?: string[];
    user?: string;
}): string;
declare function templateRootDir(): string;
declare function isUsableTemplate(dir: string): boolean;
export declare const __startEmbeddedPostgresWithRetryForTests: typeof startEmbeddedPostgresWithRetry;
export declare const __embeddedPostgresStartMaxAttemptsForTests = 5;
export declare const __embeddedPostgresTemplateRootDirForTests: typeof templateRootDir;
export declare const __isUsableEmbeddedPostgresTemplateForTests: typeof isUsableTemplate;
export declare function __lastEmbeddedPostgresStartModeForTests(): EmbeddedPostgresStartMode | null;
export declare function __resetEmbeddedPostgresTemplateStateForTests(): void;
export declare function getEmbeddedPostgresTestSupport({ localOnly }?: Pick<EmbeddedPostgresTestDatabaseOptions, "localOnly">): Promise<EmbeddedPostgresTestSupport>;
export declare function startEmbeddedPostgresTestDatabase(tempDirPrefix: string, options?: EmbeddedPostgresTestDatabaseOptions): Promise<EmbeddedPostgresTestDatabase>;
export {};
//# sourceMappingURL=test-embedded-postgres.d.ts.map