export type MigrationCompatibility = "online_compatible" | "requires_staging" | "unknown";
export declare const MIGRATION_COMPATIBILITY_VALUES: readonly MigrationCompatibility[];
export declare const MIGRATION_COMPAT_DIRECTIVE = "pilibala:migration-compat";
export declare const MIGRATION_COMPAT_MIN_JUSTIFICATION_LENGTH = 10;
declare const REASONS: {
    readonly create_table: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a table the previous release does not use.";
    };
    readonly create_table_if_not_exists: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a table only when it is missing. It may already exist, so later statements on it are judged as changes to an existing table.";
    };
    readonly create_temp_table: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a temporary table visible only to the migration session.";
    };
    readonly alter_new_table: {
        readonly compatibility: "online_compatible";
        readonly message: "Changes a table created earlier in this migration.";
    };
    readonly create_index_new_table: {
        readonly compatibility: "online_compatible";
        readonly message: "Builds an index on a table created earlier in this migration.";
    };
    readonly create_index_concurrently: {
        readonly compatibility: "online_compatible";
        readonly message: "Builds a non-unique index without blocking writes.";
    };
    readonly add_column: {
        readonly compatibility: "online_compatible";
        readonly message: "Adds a column that is nullable or has a constant default.";
    };
    readonly add_constraint_not_valid: {
        readonly compatibility: "online_compatible";
        readonly message: "Adds a NOT VALID constraint, which does not scan existing rows.";
    };
    readonly drop_not_null: {
        readonly compatibility: "online_compatible";
        readonly message: "Relaxes a NOT NULL column.";
    };
    readonly create_type: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a type the previous release does not use.";
    };
    readonly add_enum_value: {
        readonly compatibility: "online_compatible";
        readonly message: "Adds a value to an enum type.";
    };
    readonly create_sequence: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a sequence the previous release does not use.";
    };
    readonly create_extension: {
        readonly compatibility: "online_compatible";
        readonly message: "Installs an extension.";
    };
    readonly create_function: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a function that did not exist before.";
    };
    readonly create_view: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a view that did not exist before.";
    };
    readonly create_trigger_new_table: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates a trigger on a table created earlier in this migration.";
    };
    readonly comment: {
        readonly compatibility: "online_compatible";
        readonly message: "Sets a catalog comment.";
    };
    readonly create_statistics: {
        readonly compatibility: "online_compatible";
        readonly message: "Creates extended planner statistics without blocking reads or writes.";
    };
    readonly analyze: {
        readonly compatibility: "online_compatible";
        readonly message: "Refreshes planner statistics without blocking reads or writes.";
    };
    readonly no_op: {
        readonly compatibility: "online_compatible";
        readonly message: "Has no effect on the schema or data.";
    };
    readonly seed_new_table: {
        readonly compatibility: "online_compatible";
        readonly message: "Writes rows to a table created earlier in this migration.";
    };
    readonly drop_table: {
        readonly compatibility: "requires_staging";
        readonly message: "Drops a table the previous release may still use.";
    };
    readonly drop_column: {
        readonly compatibility: "requires_staging";
        readonly message: "Drops a column the previous release may still read or write.";
    };
    readonly rename_table: {
        readonly compatibility: "requires_staging";
        readonly message: "Renames a table the previous release still addresses by its old name.";
    };
    readonly rename_column: {
        readonly compatibility: "requires_staging";
        readonly message: "Renames a column the previous release still addresses by its old name.";
    };
    readonly alter_column_type: {
        readonly compatibility: "requires_staging";
        readonly message: "Changes a column type, which rewrites the table and can reject the previous release's values.";
    };
    readonly set_not_null: {
        readonly compatibility: "requires_staging";
        readonly message: "Sets NOT NULL on a column the previous release may still leave empty.";
    };
    readonly add_not_null_column_without_default: {
        readonly compatibility: "requires_staging";
        readonly message: "Adds a NOT NULL column without a default; inserts from the previous release fail.";
    };
    readonly drop_default: {
        readonly compatibility: "requires_staging";
        readonly message: "Drops a default the previous release may rely on when it inserts.";
    };
    readonly add_validated_check: {
        readonly compatibility: "requires_staging";
        readonly message: "Adds a validated CHECK constraint that the previous release's writes could violate.";
    };
    readonly add_unique_constraint: {
        readonly compatibility: "requires_staging";
        readonly message: "Adds a UNIQUE or PRIMARY KEY constraint to an existing table that the previous release's writes could violate.";
    };
    readonly create_unique_index_existing_table: {
        readonly compatibility: "requires_staging";
        readonly message: "Adds a unique index to an existing table that the previous release's writes could violate.";
    };
    readonly drop_type: {
        readonly compatibility: "requires_staging";
        readonly message: "Drops a type the previous release may still use.";
    };
    readonly rename_type: {
        readonly compatibility: "requires_staging";
        readonly message: "Renames a type or enum value the previous release still uses.";
    };
    readonly truncate: {
        readonly compatibility: "requires_staging";
        readonly message: "Truncates a table the previous release is using.";
    };
    readonly delete_rows: {
        readonly compatibility: "requires_staging";
        readonly message: "Deletes rows from a table the previous release is using.";
    };
    readonly lock_hazard_create_index: {
        readonly compatibility: "unknown";
        readonly message: "Builds an index on an existing table without CONCURRENTLY, blocking writes for the whole build.";
    };
    readonly lock_hazard_validated_foreign_key: {
        readonly compatibility: "unknown";
        readonly message: "Adds a validated foreign key to an existing table, scanning it while writes are blocked. Add it NOT VALID instead.";
    };
    readonly lock_hazard_validate_constraint: {
        readonly compatibility: "unknown";
        readonly message: "Validates a constraint by scanning the whole table.";
    };
    readonly lock_hazard_set_not_null: {
        readonly compatibility: "unknown";
        readonly message: "Sets NOT NULL on a column added in this migration, scanning the table under an exclusive lock.";
    };
    readonly lock_hazard_table_rewrite: {
        readonly compatibility: "unknown";
        readonly message: "Adds a column whose default, identity, or generated expression rewrites the whole table under an exclusive lock.";
    };
    readonly lock_hazard_add_column_constraint: {
        readonly compatibility: "unknown";
        readonly message: "Adds a column with an inline constraint, which scans or indexes the table under an exclusive lock.";
    };
    readonly lock_hazard_data_backfill: {
        readonly compatibility: "unknown";
        readonly message: "Rewrites rows of an existing table; duration and row locks grow with table size, and the previous release keeps writing the old shape.";
    };
    readonly lock_hazard_copy_into_new_table: {
        readonly compatibility: "unknown";
        readonly message: "Copies rows from live tables into a new table; duration grows with the source while this migration's locks are held.";
    };
    readonly lock_hazard_lock_table: {
        readonly compatibility: "unknown";
        readonly message: "Takes an explicit table lock.";
    };
    readonly data_change_existing_table: {
        readonly compatibility: "unknown";
        readonly message: "Inserts rows into a table the previous release is using.";
    };
    readonly set_default: {
        readonly compatibility: "unknown";
        readonly message: "Changes the default the previous release receives when it inserts.";
    };
    readonly drop_constraint: {
        readonly compatibility: "unknown";
        readonly message: "Drops a constraint; the previous release may rely on it for upserts or cascades.";
    };
    readonly drop_index: {
        readonly compatibility: "unknown";
        readonly message: "Drops an index; the previous release may rely on it for upserts or for query speed.";
    };
    readonly drop_object: {
        readonly compatibility: "unknown";
        readonly message: "Drops a database object the previous release may depend on.";
    };
    readonly add_constraint_other: {
        readonly compatibility: "unknown";
        readonly message: "Adds a constraint the classifier cannot prove safe.";
    };
    readonly replace_function: {
        readonly compatibility: "unknown";
        readonly message: "Replaces a function, which can change behaviour the previous release depends on.";
    };
    readonly replace_view: {
        readonly compatibility: "unknown";
        readonly message: "Replaces or materializes a view.";
    };
    readonly create_trigger_existing_table: {
        readonly compatibility: "unknown";
        readonly message: "Adds a trigger to an existing table, changing what the previous release's writes do.";
    };
    readonly create_table_as: {
        readonly compatibility: "unknown";
        readonly message: "Creates a table from a query; its duration grows with the source tables.";
    };
    readonly do_block_procedural: {
        readonly compatibility: "unknown";
        readonly message: "Runs a procedural DO block the classifier does not interpret.";
    };
    readonly unrecognized_alter_table_action: {
        readonly compatibility: "unknown";
        readonly message: "Uses an ALTER TABLE action the classifier does not recognize.";
    };
    readonly unrecognized_statement: {
        readonly compatibility: "unknown";
        readonly message: "Uses a statement the classifier does not recognize.";
    };
    readonly no_statements: {
        readonly compatibility: "unknown";
        readonly message: "Contains no SQL statements.";
    };
    readonly invalid_override: {
        readonly compatibility: "unknown";
        readonly message: "Has a malformed migration-compat override.";
    };
};
export type MigrationCompatReasonCode = keyof typeof REASONS;
export declare const MIGRATION_COMPAT_REASON_CODES: MigrationCompatReasonCode[];
export type MigrationCompatReason = {
    readonly code: MigrationCompatReasonCode;
    readonly compatibility: MigrationCompatibility;
    readonly message: string;
    /** 1-based positions of the top-level statements that produced this reason. */
    readonly statements: readonly number[];
};
export type MigrationCompatOverride = {
    readonly compatibility: Exclude<MigrationCompatibility, "unknown">;
    readonly justification: string;
};
export type MigrationCompatResult = {
    /** The verdict a deployer acts on: the override when one is present and valid. */
    readonly compatibility: MigrationCompatibility;
    /** The classifier's own verdict, before any override. */
    readonly classified: MigrationCompatibility;
    readonly reasons: readonly MigrationCompatReason[];
    readonly override: MigrationCompatOverride | null;
    /** Set when the file carries an override directive that cannot be honoured. */
    readonly overrideError: string | null;
    /** True when a statement uses CONCURRENTLY, which cannot run in a transaction. */
    readonly usesConcurrently: boolean;
};
export type MigrationCompatOptions = {
    /**
     * Tables created by the migrations that apply before this one. Without it,
     * CREATE TABLE IF NOT EXISTS is never proof that a table is new.
     */
    readonly existingTables?: ReadonlySet<string>;
};
type OverrideParse = {
    readonly override: MigrationCompatOverride | null;
    readonly error: string | null;
};
/**
 * Reads the override directive from the migration file's leading comment block.
 * Nothing outside the file can supply or change an override.
 */
export declare function parseMigrationCompatOverride(sql: string): OverrideParse;
/**
 * Decides whether a migration can be applied while the previous release's app
 * code is still reading and writing the database, without breaking that code
 * and without long blocking locks. Anything the classifier does not positively
 * recognize is `unknown`.
 */
export declare function classifyMigrationSql(sql: string, options?: MigrationCompatOptions): MigrationCompatResult;
/** Names of the tables a migration creates or renames to, including inside DO blocks. */
export declare function collectCreatedTables(sql: string): string[];
/**
 * Classifies migrations in apply order. Each one is judged knowing the tables
 * that `priorSql` and the earlier entries of `sqls` created.
 */
export declare function classifyMigrationSequence(sqls: readonly string[], priorSql?: readonly string[]): MigrationCompatResult[];
/**
 * Reads, from the source of packages/db/src/client.ts, the migration files the
 * migrator runs outside a transaction. Returns null when the list is not found.
 */
export declare function parseNonTransactionalMigrations(executorSource: string): Set<string> | null;
export type MigrationCompatInput = {
    readonly fileName: string;
    readonly sql: string;
};
export type MigrationCompatGuardResult = {
    readonly passed: boolean;
    /** One entry per migration that blocks the pull request. */
    readonly errors: readonly string[];
    /** Informational lines: staged migrations and accepted overrides. */
    readonly notices: readonly string[];
    readonly results: readonly {
        readonly fileName: string;
        readonly result: MigrationCompatResult;
    }[];
};
export type MigrationCompatGuardOptions = {
    /**
     * SQL of every migration that applies before the new ones. Without it,
     * CREATE TABLE IF NOT EXISTS never counts as creating a new table.
     */
    readonly priorMigrationSql?: readonly string[];
    /**
     * File names the migrator runs outside a transaction (see
     * parseNonTransactionalMigrations). When given, a new migration that uses
     * CONCURRENTLY must be in it.
     */
    readonly nonTransactionalMigrations?: ReadonlySet<string>;
};
/**
 * The pull-request guard for migrations a change adds, in apply order.
 * `unknown` or `requires_staging` without a valid override fails.
 */
export declare function checkNewMigrationCompatibility(migrations: readonly MigrationCompatInput[], options?: MigrationCompatGuardOptions): MigrationCompatGuardResult;
export type MigrationCompatSummary = {
    readonly total: number;
    readonly byCompatibility: Record<MigrationCompatibility, number>;
    readonly overrides: number;
    /** Migrations per blocking reason code, most frequent first. */
    readonly blockingReasons: readonly {
        readonly code: MigrationCompatReasonCode;
        readonly compatibility: MigrationCompatibility;
        readonly migrations: number;
    }[];
};
export declare function summarizeMigrationCompatibility(results: readonly MigrationCompatResult[]): MigrationCompatSummary;
export {};
//# sourceMappingURL=migration-compatibility.d.ts.map