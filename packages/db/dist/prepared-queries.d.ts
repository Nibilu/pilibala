export declare const PREPARED_QUERY_TEXT_LIMIT = 1000;
export declare const PREPARED_QUERY_TEXT_MAX_LENGTH = 8192;
export type PreparedQueryStats = {
    texts: number;
    unprepared: number;
    demoted: number;
    retried: number;
    restartedTransactions: number;
};
export type PreparedQueryState = {
    limit: number;
    maxLength: number;
    texts: Set<string>;
    demoted: Set<string>;
    stats: Omit<PreparedQueryStats, "texts">;
};
export declare function createPreparedQueryState(options?: {
    limit?: number;
    maxLength?: number;
}): PreparedQueryState;
export declare function preparedQueryStats(state: PreparedQueryState): PreparedQueryStats;
export declare function isPreparedStatementFailure(error: unknown): boolean;
export declare function installPreparedQueries(client: unknown, state?: PreparedQueryState): void;
//# sourceMappingURL=prepared-queries.d.ts.map