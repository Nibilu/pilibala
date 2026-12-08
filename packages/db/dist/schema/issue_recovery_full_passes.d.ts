/**
 * When a task recovery queue last finished checking every task of a company.
 * Any server writes it and every server reads it, so a replaced or overlapping
 * server keeps the hourly full pass on schedule instead of starting a new one
 * at boot. A row missing or older than an hour means a full pass is due.
 */
export declare const issueRecoveryFullPasses: import("drizzle-orm/pg-core").PgTableWithColumns<{
    name: "issue_recovery_full_passes";
    schema: undefined;
    columns: {
        companyId: import("drizzle-orm/pg-core").PgColumn<{
            name: "company_id";
            tableName: "issue_recovery_full_passes";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        queue: import("drizzle-orm/pg-core").PgColumn<{
            name: "queue";
            tableName: "issue_recovery_full_passes";
            dataType: "string";
            columnType: "PgText";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: [string, ...string[]];
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        startedAt: import("drizzle-orm/pg-core").PgColumn<{
            name: "started_at";
            tableName: "issue_recovery_full_passes";
            dataType: "date";
            columnType: "PgTimestamp";
            data: Date;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
    };
    dialect: 'pg';
}>;
/**
 * A task whose recovery check deferred itself to a later deadline (a grace
 * period, a back-off, a live owner's lease). The row exists while a deferral
 * is pending, so the successor of a replaced or crashed server re-checks these
 * tasks at boot and keeps their deadlines without re-checking every task.
 * The boot check computes the deadline again from current state.
 */
export declare const issueRecoveryDeferrals: import("drizzle-orm/pg-core").PgTableWithColumns<{
    name: "issue_recovery_deferrals";
    schema: undefined;
    columns: {
        queue: import("drizzle-orm/pg-core").PgColumn<{
            name: "queue";
            tableName: "issue_recovery_deferrals";
            dataType: "string";
            columnType: "PgText";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: [string, ...string[]];
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        issueId: import("drizzle-orm/pg-core").PgColumn<{
            name: "issue_id";
            tableName: "issue_recovery_deferrals";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        companyId: import("drizzle-orm/pg-core").PgColumn<{
            name: "company_id";
            tableName: "issue_recovery_deferrals";
            dataType: "string";
            columnType: "PgUUID";
            data: string;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
        dueAt: import("drizzle-orm/pg-core").PgColumn<{
            name: "due_at";
            tableName: "issue_recovery_deferrals";
            dataType: "date";
            columnType: "PgTimestamp";
            data: Date;
            driverParam: string;
            notNull: true;
            hasDefault: false;
            isPrimaryKey: false;
            isAutoincrement: false;
            hasRuntimeDefault: false;
            enumValues: undefined;
            baseColumn: never;
            identity: undefined;
            generated: undefined;
        }, {}, {}>;
    };
    dialect: 'pg';
}>;
//# sourceMappingURL=issue_recovery_full_passes.d.ts.map