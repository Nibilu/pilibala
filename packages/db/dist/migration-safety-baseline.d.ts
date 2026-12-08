export type MigrationSafetyBaselineEntry = {
    readonly id: string;
    readonly rule: string;
    readonly migration: string;
    readonly table: string;
    readonly reason: string;
};
export declare const MIGRATION_SAFETY_BASELINE: readonly [{
    readonly id: "2cfa16c89e561306";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0000_mature_masked_marvel.sql";
    readonly table: "activity_log";
    readonly reason: "Initial schema history predates the migration-safety guard.";
}, {
    readonly id: "2e21c87a27d0ecf3";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0000_mature_masked_marvel.sql";
    readonly table: "issue_comments";
    readonly reason: "Initial schema history predates the migration-safety guard.";
}, {
    readonly id: "3fa7b338f437c89d";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0000_mature_masked_marvel.sql";
    readonly table: "issue_comments";
    readonly reason: "Initial schema history predates the migration-safety guard.";
}, {
    readonly id: "26bf13d0e36e3bd0";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0001_fast_northstar.sql";
    readonly table: "agent_wakeup_requests";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "da73c844de91f262";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0001_fast_northstar.sql";
    readonly table: "agent_wakeup_requests";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "b86e70ea500d5d9e";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0001_fast_northstar.sql";
    readonly table: "agent_wakeup_requests";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "d12aeab5a11d37fe";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0001_fast_northstar.sql";
    readonly table: "heartbeat_run_events";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "80d2cc53747b47bc";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0001_fast_northstar.sql";
    readonly table: "heartbeat_run_events";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "8985fd1ec26c0449";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0001_fast_northstar.sql";
    readonly table: "heartbeat_run_events";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "06065c3f2e8bca76";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0003_shallow_quentin_quire.sql";
    readonly table: "activity_log";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "d0cb536e5b329013";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0003_shallow_quentin_quire.sql";
    readonly table: "activity_log";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "b84802ae05be9943";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0024_far_beast.sql";
    readonly table: "issue_comments";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "3eaba6ddfa29a678";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0024_far_beast.sql";
    readonly table: "issue_comments";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "2874b94c3f294f53";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0051_young_korg.sql";
    readonly table: "issue_comments";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "f0a44a3401b28d62";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0060_orange_annihilus.sql";
    readonly table: "issue_reference_mentions";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "f1fbb786a033df8d";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0060_orange_annihilus.sql";
    readonly table: "issue_reference_mentions";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "f74aa7dfb0152788";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0060_orange_annihilus.sql";
    readonly table: "issue_reference_mentions";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "3c1237481d6ee00d";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0060_orange_annihilus.sql";
    readonly table: "issue_reference_mentions";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "21cf0a7bb66a4058";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0060_orange_annihilus.sql";
    readonly table: "issue_reference_mentions";
    readonly reason: "Historical migration predates the migration-safety guard.";
}, {
    readonly id: "567b97176f9f06c3";
    readonly rule: "large-create-index-not-concurrently";
    readonly migration: "0132_issue_comment_derived_attribution_fast.sql";
    readonly table: "issue_comments";
    readonly reason: "Existing issue-attribution backfill branch uses a temporary support index before this guard landed.";
}, {
    readonly id: "38d8055cc228913d";
    readonly rule: "full-table-mutation-large-table";
    readonly migration: "0132_issue_comment_derived_attribution_fast.sql";
    readonly table: "issue_comments";
    readonly reason: "Batched DO-loop backfill with keyset pagination (LIMIT 5000 per batch); reviewed and approved as part of PAP-1505 fix. Already merged to master before this guard landed.";
}];
//# sourceMappingURL=migration-safety-baseline.d.ts.map