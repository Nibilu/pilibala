type Listener = (event: "intent" | "settled", hints?: ReadonlySet<string>) => void;
type Connection = {
    transaction: (...args: any[]) => Promise<any>;
    execute: (...args: any[]) => Promise<any>;
};
/** Installed once by createDb; dedicated child pools share their owner's scope. */
export declare function installDatabaseWorkSignals<T extends Connection>(db: T, owner?: object): T;
/** Await BEFORE the queue write, on its transaction. Nested transactions work. */
export declare function signalDatabaseWork(connection: object, topic: string, hint?: string): Promise<void>;
export declare function primeDatabaseWorkTransactionId(connection: object, xid: string): void;
export declare const DATABASE_WORK_NOTIFICATION_MAX_BYTES = 1024;
export declare const DATABASE_WORK_TOPIC_NOTIFICATIONS_MAX_BYTES = 7000;
export declare const DATABASE_WORK_CHANNEL = "pilibala_work_v1";
export declare function enableDatabaseWorkNotifications(owner: object): void;
/**
 * A commit-bound hint to other server processes, sent on the transaction's own connection. Unlike
 * signalDatabaseWork it registers no local intent, so a failed transaction leaves nothing to reconcile
 * on another pool. For writers whose correctness never depends on this hint (best-effort wakes).
 */
export declare function notifyDatabaseWorkOnCommit(connection: object, topic: string): Promise<void>;
export declare function databaseWorkCommitNotification(owner: object, topic: string): string | null;
export declare function publishDatabaseWorkSettled(owner: object, topic: string, hint?: string): void;
/** A post-commit invalidation hint, for already-persisted live UI state. */
export declare function publishDatabaseWorkHint(owner: object, topic: string): Promise<void>;
export declare function receiveDatabaseWorkNotification(owner: object, payload: string): void;
/** Reconnect can lose hints. Reconstruct existing durable queues once; no poll. */
export declare function reconcileDatabaseWorkNotifications(owner: object): void;
/**
 * The hint a topic receives when the notification connection opens or
 * reconnects, instead of an unscoped reload. Only a hint lost from another
 * server is missing, so a queue that can find those writes from its own rows
 * declares how to look. Process-local; never sent to another server.
 */
export declare function setDatabaseWorkReconnectHint(owner: object, topic: string, hint: string): void;
export declare function databaseWorkPending(owner: object, topic: string): boolean;
/** Resolve only failed transactions, on a fresh root-pool statement. Call
 * BEFORE the queue scan so rows from a newly confirmed commit are visible.
 * NULL means the XID aged out; it can no longer be in progress, so scanning
 * the durable queue is sufficient even though its outcome is unavailable.
 */
export declare function reconcileDatabaseWork(owner: object, topic: string): Promise<void>;
/** Includes intent, outer settlement, and uncertainty-resolution changes. */
export declare function subscribeDatabaseWork(owner: object, topic: string, listener: Listener): () => void;
export declare function databaseWorkScopeKey(connection: object): object;
export {};
//# sourceMappingURL=work-signals.d.ts.map