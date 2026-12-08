import { type TableSizeEstimate } from "./table-size-estimates.js";
export type MigrationSafetyRule = "loop-mutation-large-table" | "batched-mutation-large-table-missing-index" | "full-table-mutation-large-table" | "large-create-index-not-concurrently";
export type MigrationSafetySeverity = "error" | "warning";
export type MigrationSafetyFinding = {
    readonly id: string;
    readonly rule: MigrationSafetyRule;
    readonly severity: MigrationSafetySeverity;
    readonly migration: string;
    readonly table: string;
    readonly statement: string;
    readonly message: string;
};
export type MigrationSafetyInput = {
    readonly fileName: string;
    readonly sql: string;
};
export type MigrationSafetyResult = {
    readonly findings: readonly MigrationSafetyFinding[];
    readonly newFindings: readonly MigrationSafetyFinding[];
    readonly baselineFindings: readonly MigrationSafetyFinding[];
    readonly staleBaselineIds: readonly string[];
};
export declare function analyzeMigrationSafety(migrations: readonly MigrationSafetyInput[], options?: {
    readonly baselineIds?: readonly string[];
    readonly estimates?: readonly TableSizeEstimate[];
}): MigrationSafetyResult;
//# sourceMappingURL=check-migration-safety.d.ts.map