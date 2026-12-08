export type TableSizeBucket = "large" | "medium" | "small";
export type LocalTableRowCount = {
    readonly table: string;
    readonly localRows: number;
};
export type TableSizeEstimate = LocalTableRowCount & {
    readonly estimateFactor: number;
    readonly estimatedRows: number;
    readonly bucket: TableSizeBucket;
};
export declare const TABLE_SIZE_ESTIMATE_SOURCE: {
    readonly collectedAt: "2026-07-06";
    readonly database: "default local dev embedded Postgres";
    readonly method: "SELECT count(*) in a read-only transaction";
};
export declare const TABLE_SIZE_ESTIMATE_FACTOR = 250;
export declare const TABLE_SIZE_BUCKET_THRESHOLDS: {
    readonly largeRows: 1000000;
    readonly mediumRows: 100000;
};
export declare const LOCAL_TABLE_ROW_COUNTS: readonly [{
    readonly table: "agent_wakeup_requests";
    readonly localRows: 52791;
}, {
    readonly table: "activity_log";
    readonly localRows: 22930;
}, {
    readonly table: "issue_reference_mentions";
    readonly localRows: 13218;
}, {
    readonly table: "heartbeat_run_events";
    readonly localRows: 10833;
}, {
    readonly table: "issue_comments";
    readonly localRows: 5034;
}, {
    readonly table: "document_revisions";
    readonly localRows: 3906;
}, {
    readonly table: "heartbeat_runs";
    readonly localRows: 3620;
}, {
    readonly table: "workspace_operations";
    readonly localRows: 3600;
}, {
    readonly table: "environment_leases";
    readonly localRows: 3492;
}, {
    readonly table: "cost_events";
    readonly localRows: 3330;
}, {
    readonly table: "agent_task_sessions";
    readonly localRows: 1743;
}, {
    readonly table: "documents";
    readonly localRows: 1692;
}, {
    readonly table: "issue_documents";
    readonly localRows: 1678;
}, {
    readonly table: "issues";
    readonly localRows: 1609;
}, {
    readonly table: "secret_access_events";
    readonly localRows: 933;
}, {
    readonly table: "issue_read_states";
    readonly localRows: 608;
}, {
    readonly table: "issue_thread_interactions";
    readonly localRows: 455;
}, {
    readonly table: "issue_relations";
    readonly localRows: 445;
}, {
    readonly table: "execution_workspaces";
    readonly localRows: 414;
}, {
    readonly table: "agent_config_revisions";
    readonly localRows: 145;
}, {
    readonly table: "document_annotation_anchor_snapshots";
    readonly localRows: 132;
}, {
    readonly table: "document_annotation_comments";
    readonly localRows: 122;
}, {
    readonly table: "document_annotation_threads";
    readonly localRows: 80;
}, {
    readonly table: "routine_revisions";
    readonly localRows: 64;
}, {
    readonly table: "issue_tree_hold_members";
    readonly localRows: 62;
}, {
    readonly table: "routine_runs";
    readonly localRows: 52;
}, {
    readonly table: "issue_recovery_actions";
    readonly localRows: 50;
}, {
    readonly table: "assets";
    readonly localRows: 46;
}, {
    readonly table: "issue_attachments";
    readonly localRows: 44;
}, {
    readonly table: "principal_permission_grants";
    readonly localRows: 25;
}, {
    readonly table: "company_memberships";
    readonly localRows: 19;
}, {
    readonly table: "agent_runtime_state";
    readonly localRows: 18;
}, {
    readonly table: "agents";
    readonly localRows: 18;
}, {
    readonly table: "routine_triggers";
    readonly localRows: 16;
}, {
    readonly table: "company_skills";
    readonly localRows: 15;
}, {
    readonly table: "routine_documents";
    readonly localRows: 14;
}, {
    readonly table: "routines";
    readonly localRows: 14;
}, {
    readonly table: "issue_inbox_archives";
    readonly localRows: 13;
}, {
    readonly table: "issue_approvals";
    readonly localRows: 12;
}, {
    readonly table: "company_secret_bindings";
    readonly localRows: 11;
}, {
    readonly table: "issue_tree_holds";
    readonly localRows: 10;
}, {
    readonly table: "approvals";
    readonly localRows: 9;
}, {
    readonly table: "session";
    readonly localRows: 9;
}, {
    readonly table: "issue_work_products";
    readonly localRows: 7;
}, {
    readonly table: "company_skill_versions";
    readonly localRows: 6;
}, {
    readonly table: "feedback_exports";
    readonly localRows: 6;
}, {
    readonly table: "feedback_votes";
    readonly localRows: 6;
}, {
    readonly table: "issue_execution_decisions";
    readonly localRows: 6;
}, {
    readonly table: "company_secret_versions";
    readonly localRows: 3;
}, {
    readonly table: "company_secrets";
    readonly localRows: 3;
}, {
    readonly table: "projects";
    readonly localRows: 3;
}, {
    readonly table: "approval_comments";
    readonly localRows: 2;
}, {
    readonly table: "goals";
    readonly localRows: 2;
}, {
    readonly table: "project_goals";
    readonly localRows: 2;
}, {
    readonly table: "project_workspaces";
    readonly localRows: 2;
}, {
    readonly table: "account";
    readonly localRows: 1;
}, {
    readonly table: "companies";
    readonly localRows: 1;
}, {
    readonly table: "environments";
    readonly localRows: 1;
}, {
    readonly table: "instance_settings";
    readonly localRows: 1;
}, {
    readonly table: "instance_user_roles";
    readonly localRows: 1;
}, {
    readonly table: "user";
    readonly localRows: 1;
}, {
    readonly table: "agent_api_keys";
    readonly localRows: 0;
}, {
    readonly table: "agent_memberships";
    readonly localRows: 0;
}, {
    readonly table: "board_api_keys";
    readonly localRows: 0;
}, {
    readonly table: "budget_incidents";
    readonly localRows: 0;
}, {
    readonly table: "budget_policies";
    readonly localRows: 0;
}, {
    readonly table: "cli_auth_challenges";
    readonly localRows: 0;
}, {
    readonly table: "company_logos";
    readonly localRows: 0;
}, {
    readonly table: "company_secret_provider_configs";
    readonly localRows: 0;
}, {
    readonly table: "company_skill_comments";
    readonly localRows: 0;
}, {
    readonly table: "company_skill_stars";
    readonly localRows: 0;
}, {
    readonly table: "company_user_sidebar_preferences";
    readonly localRows: 0;
}, {
    readonly table: "environment_custom_image_setup_sessions";
    readonly localRows: 0;
}, {
    readonly table: "environment_custom_image_templates";
    readonly localRows: 0;
}, {
    readonly table: "external_object_mentions";
    readonly localRows: 0;
}, {
    readonly table: "external_objects";
    readonly localRows: 0;
}, {
    readonly table: "finance_events";
    readonly localRows: 0;
}, {
    readonly table: "heartbeat_run_watchdog_decisions";
    readonly localRows: 0;
}, {
    readonly table: "inbox_dismissals";
    readonly localRows: 0;
}, {
    readonly table: "invites";
    readonly localRows: 0;
}, {
    readonly table: "issue_labels";
    readonly localRows: 0;
}, {
    readonly table: "issue_plan_decompositions";
    readonly localRows: 0;
}, {
    readonly table: "issue_watchdogs";
    readonly localRows: 0;
}, {
    readonly table: "join_requests";
    readonly localRows: 0;
}, {
    readonly table: "labels";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_automation_executions";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_case_blockers";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_case_documents";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_case_events";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_case_issue_links";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_cases";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_documents";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_stages";
    readonly localRows: 0;
}, {
    readonly table: "pipeline_transitions";
    readonly localRows: 0;
}, {
    readonly table: "pipelines";
    readonly localRows: 0;
}, {
    readonly table: "plugin_company_settings";
    readonly localRows: 0;
}, {
    readonly table: "plugin_config";
    readonly localRows: 0;
}, {
    readonly table: "plugin_database_namespaces";
    readonly localRows: 0;
}, {
    readonly table: "plugin_entities";
    readonly localRows: 0;
}, {
    readonly table: "plugin_job_runs";
    readonly localRows: 0;
}, {
    readonly table: "plugin_jobs";
    readonly localRows: 0;
}, {
    readonly table: "plugin_logs";
    readonly localRows: 0;
}, {
    readonly table: "plugin_managed_resources";
    readonly localRows: 0;
}, {
    readonly table: "plugin_migrations";
    readonly localRows: 0;
}, {
    readonly table: "plugin_state";
    readonly localRows: 0;
}, {
    readonly table: "plugin_webhook_deliveries";
    readonly localRows: 0;
}, {
    readonly table: "plugins";
    readonly localRows: 0;
}, {
    readonly table: "project_memberships";
    readonly localRows: 0;
}, {
    readonly table: "user_secret_declarations";
    readonly localRows: 0;
}, {
    readonly table: "user_secret_definitions";
    readonly localRows: 0;
}, {
    readonly table: "user_sidebar_preferences";
    readonly localRows: 0;
}, {
    readonly table: "verification";
    readonly localRows: 0;
}, {
    readonly table: "workspace_runtime_services";
    readonly localRows: 0;
}];
export declare const TABLE_SIZE_ESTIMATES: readonly TableSizeEstimate[];
export declare const TABLE_SIZE_ESTIMATES_BY_TABLE: ReadonlyMap<string, TableSizeEstimate>;
export declare function getTableSizeEstimate(table: string): TableSizeEstimate | undefined;
export declare function getTableSizeBucket(table: string): TableSizeBucket;
export declare function isKnownLargeTable(table: string): boolean;
//# sourceMappingURL=table-size-estimates.d.ts.map