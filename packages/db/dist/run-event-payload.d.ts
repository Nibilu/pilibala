/** Keep JSONB routing fields queryable while retaining JSON strings containing NUL. */
export declare function encodeRunEventPayload(payload: Record<string, unknown>): string;
export declare function decodeRunEventPayload(value: string | Record<string, unknown>): Record<string, unknown>;
export declare const runEventPayload: {
    (): import("drizzle-orm/pg-core").PgCustomColumnBuilder<{
        name: "";
        dataType: 'custom';
        columnType: 'PgCustomColumn';
        data: Record<string, unknown>;
        driverParam: string;
        enumValues: undefined;
    }>;
    <TConfig extends Record<string, any> & unknown>(fieldConfig?: TConfig | undefined): import("drizzle-orm/pg-core").PgCustomColumnBuilder<{
        name: "";
        dataType: 'custom';
        columnType: 'PgCustomColumn';
        data: Record<string, unknown>;
        driverParam: string;
        enumValues: undefined;
    }>;
    <TName extends string>(dbName: TName, fieldConfig?: unknown): import("drizzle-orm/pg-core").PgCustomColumnBuilder<{
        name: TName;
        dataType: 'custom';
        columnType: 'PgCustomColumn';
        data: Record<string, unknown>;
        driverParam: string;
        enumValues: undefined;
    }>;
};
//# sourceMappingURL=run-event-payload.d.ts.map