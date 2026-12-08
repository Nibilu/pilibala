import { type PreparedQueryStats } from "./prepared-queries.js";
import * as schema from "./schema/index.js";
/**
 * Ends every live client `createDb` handed out for the given URL's host and
 * port, then forgets them. Call this before stopping a Postgres cluster: a
 * client that outlives the cluster it points at can crash the process (a
 * reserved connection's deferred write firing after the socket is gone).
 * Swallows individual `end()` errors so one bad client cannot block the rest.
 * An owned database on a shared test host must select database scope instead;
 * its teardown cannot close another fixture's clients on that host.
 */
export declare function closeRegisteredClients(url: string, options?: {
    scope: "database";
}): Promise<void>;
export type MigrationState = {
    status: "upToDate";
    tableCount: number;
    availableMigrations: string[];
    appliedMigrations: string[];
    journalEntryCount: number;
} | {
    status: "needsMigrations";
    tableCount: number;
    availableMigrations: string[];
    appliedMigrations: string[];
    pendingMigrations: string[];
    journalEntryCount: number;
    reason: "no-migration-journal-empty-db" | "no-migration-journal-non-empty-db" | "pending-migrations";
};
export interface DatabaseClientOptions {
    prepare?: boolean;
    /** postgres.js `max` — connection pool size (driver default: 10). */
    maxConnections?: number;
    /** postgres.js `idle_timeout` in seconds (driver default: disabled). */
    idleTimeoutSeconds?: number;
    /** postgres.js `connect_timeout` in seconds (driver default: 30). */
    connectTimeoutSeconds?: number;
    /**
     * Time in milliseconds that one connection attempt gives each address of the
     * database host before it tries the next one (Node's
     * `autoSelectFamilyAttemptTimeout`, default 250). The whole attempt is still
     * bounded by `connectTimeoutSeconds`.
     */
    connectAttemptTimeoutMs?: number;
    /**
     * postgres.js `max_lifetime` in seconds. Bounds how long one pooled
     * connection is reused before the client replaces it (driver default: a
     * random value between 30 and 60 minutes).
     */
    maxLifetimeSeconds?: number;
    /**
     * postgres.js `connection.application_name`, shown in
     * `pg_stat_activity.application_name`. Lets an operator tell Pilibala's
     * pool apart from other clients of the same database (driver default:
     * `postgres.js`).
     */
    applicationName?: string;
    /**
     * Connection-level `statement_timeout` in milliseconds, sent as a startup
     * parameter (no extra round trip). For dedicated single-purpose pools only.
     */
    statementTimeoutMs?: number;
    dedicatedConnectionMax?: number;
    dedicatedConnectionWaitMs?: number;
}
/**
 * Idle pooled connections close after this many seconds unless
 * `DATABASE_IDLE_TIMEOUT_SECONDS` says otherwise. The driver default keeps an
 * idle connection open forever, so a process that stops issuing queries still
 * holds every backend it ever opened. Set `DATABASE_IDLE_TIMEOUT_SECONDS=0`
 * to restore the driver default.
 */
export declare const DEFAULT_DATABASE_IDLE_TIMEOUT_SECONDS = 60;
/** `application_name` reported to PostgreSQL unless `DATABASE_APPLICATION_NAME` overrides it. */
export declare const DEFAULT_DATABASE_APPLICATION_NAME = "pilibala";
/**
 * Each address of the database host gets this many milliseconds unless
 * `DATABASE_CONNECT_ATTEMPT_TIMEOUT_MS` says otherwise. Node's own default of
 * 250 ms is shorter than the first SYN retransmission (1 s on Linux). When the
 * host name also has AAAA records and this machine has no IPv6 route, the last
 * address fails at once, so a connection failed after about 750 ms when one
 * packet was dropped, long before `connect_timeout`. 2 s lets each address
 * answer a retransmitted SYN.
 */
export declare const DEFAULT_DATABASE_CONNECT_ATTEMPT_TIMEOUT_MS = 2000;
/**
 * Database client tuning from the environment, so hosted deployments can
 * adapt to their connection topology (pooled endpoints, network latency)
 * without editing source. Every variable is optional. This function returns
 * only the values the environment sets; `resolveDatabaseClientOptions` adds
 * Pilibala's own defaults on top, and the driver defaults apply to the rest
 * — self-hosted setups need none of these.
 */
export declare function databaseClientOptionsFromEnv(env?: NodeJS.ProcessEnv): DatabaseClientOptions;
/**
 * Fills in Pilibala's defaults for the options the caller left unset: idle
 * connections are reaped after `DEFAULT_DATABASE_IDLE_TIMEOUT_SECONDS`, each
 * address of the database host gets `DEFAULT_DATABASE_CONNECT_ATTEMPT_TIMEOUT_MS`,
 * and the pool identifies itself as `DEFAULT_DATABASE_APPLICATION_NAME`.
 * Everything else stays at the driver default. An explicit value (including
 * `idleTimeoutSeconds: 0`) always wins over the default.
 */
export declare function resolveDatabaseClientOptions(options: DatabaseClientOptions): DatabaseClientOptions;
export declare function postgresJsOptions(options: DatabaseClientOptions): Record<string, unknown>;
export declare const DEDICATED_CONNECTION_IDLE_MAX = 4;
export declare const DEFAULT_DEDICATED_CONNECTION_MAX = 24;
export declare const DEFAULT_DEDICATED_CONNECTION_WAIT_MS = 30000;
export type DedicatedDbConnectionStats = {
    limit: number;
    inUse: number;
    peakInUse: number;
    waiting: number;
    queued: number;
    overLimit: number;
    nestedOverLimit: number;
};
export declare function afterTransactionCommit(callback: () => void): void;
export declare const DRIVER_DEFAULT_POOL_MAX_CONNECTIONS = 10;
export declare const PRIVATE_POOL_MAX_CONNECTIONS: {
    readonly liveness: 2;
    readonly legacyControllerLease: 1;
    readonly controllerInstanceLease: 1;
    readonly checkpoint: 3;
    readonly fileStorage: 2;
};
export declare const DATABASE_LISTENER_CONNECTIONS = 2;
export declare function databaseConnectionBudget(options?: DatabaseClientOptions): {
    main: number;
    privatePools: number;
    listeners: number;
    dedicatedLimit: number;
    dedicated: number;
    total: number;
};
export declare function preparedStatementStats(db: Db): PreparedQueryStats | null;
export declare function dedicatedDbConnectionStats(db: Db): DedicatedDbConnectionStats | null;
export declare function closeDedicatedDbConnections(db: Db, timeoutSeconds: number): Promise<void>;
export interface OwnedDatabaseListener {
    listen: Db["$client"]["listen"];
    close(): Promise<void>;
}
export declare function createOwnedDatabaseListener(db: Db): OwnedDatabaseListener;
export type DedicatedDbConnectionOptions = {
    admitWithoutWaiting?: boolean;
};
export declare function withDedicatedDbConnection<T>(db: Db, action: (dedicated: Db) => Promise<T>, options?: DedicatedDbConnectionOptions): Promise<T>;
/** The private liveness pool for a `createDb` client; other clients (test
 * doubles, transactions) are returned unchanged. */
export declare function livenessDb(db: Db): Db;
export declare function controllerLeaseDb(db: Db): Db;
/** One private connection for the server's controller-instance lease, so its
 * renewal never waits behind request or worker traffic on the main pool.
 * `statementTimeoutMs` (first call wins) is a connection-level
 * `statement_timeout`: the server cancels a slow renewal, so it never holds the
 * single connection that the next renewal needs, at no extra round trip. */
export declare function controllerInstanceLeaseDb(db: Db, options?: {
    statementTimeoutMs?: number | null;
}): Db;
/** Replaces the lease connection with one that sends no `statement_timeout`
 * startup parameter, for a connection pooler that refuses it. */
export declare function controllerInstanceLeaseDbWithoutStatementTimeout(db: Db): Db;
/** Ends the liveness pool if one was created. The ended pool stays cached, so
 * a late renewal fails like a query on the ended primary pool. */
export declare function closeLivenessDb(db: Db, timeoutSeconds: number): Promise<void>;
/** The bounded controller checkpoint pool; transactions and test doubles keep
 * their existing database when they have no owning client factory. */
export declare function checkpointDb(db: Db): Db;
/** Fence lazy creation immediately, and keep any ended pool cached. */
export declare function closeCheckpointDb(db: Db, timeoutSeconds: number): Promise<void>;
export declare function fileStorageDb(db: Db): Db;
export declare function closeFileStorageDb(db: Db, timeoutSeconds: number): Promise<void>;
export declare function createDb(url: string, options?: DatabaseClientOptions): import("drizzle-orm/postgres-js").PostgresJsDatabase<typeof schema> & {
    $client: import("postgres").Sql<{}>;
};
export declare function getPostgresDataDirectory(url: string): Promise<string | null>;
export type MigrationHistoryReconcileResult = {
    repairedMigrations: string[];
    remainingMigrations: string[];
};
export declare function reconcilePendingMigrationHistory(url: string): Promise<MigrationHistoryReconcileResult>;
export declare function inspectMigrations(url: string): Promise<MigrationState>;
export declare function applyPendingMigrations(url: string): Promise<void>;
export type MigrationBootstrapResult = {
    migrated: true;
    reason: "migrated-empty-db";
    tableCount: 0;
} | {
    migrated: false;
    reason: "already-migrated";
    tableCount: number;
} | {
    migrated: false;
    reason: "not-empty-no-migration-journal";
    tableCount: number;
};
export declare function migratePostgresIfEmpty(url: string): Promise<MigrationBootstrapResult>;
export declare function ensurePostgresDatabase(url: string, databaseName: string): Promise<"created" | "exists">;
export declare function resetPostgresDatabase(url: string, databaseName: string): Promise<"reset">;
export type Db = ReturnType<typeof createDb>;
//# sourceMappingURL=client.d.ts.map