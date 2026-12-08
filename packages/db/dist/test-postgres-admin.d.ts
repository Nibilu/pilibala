export declare const QUIET_TEST_DATABASE_SQL: (databaseName: string) => string;
export declare function testPostgresAdminUrl(): string | undefined;
export declare function checkTestPostgresAdmin(url: string): Promise<void>;
export declare function startTestPostgresDatabase(adminUrl: string): Promise<{
    connectionString: string;
    cleanup(): Promise<void>;
}>;
//# sourceMappingURL=test-postgres-admin.d.ts.map