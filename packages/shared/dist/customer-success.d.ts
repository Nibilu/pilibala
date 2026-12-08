/** Version 1 inspection wire contract. Keep Cloud's protocol.ts byte-identical. */
export declare const INSPECTION_VERSION = 1;
export declare const INSPECTION_AUDIENCE = "pilibala-customer-success/v1";
export declare const INSPECTION_PERMIT_TYPE = "pilibala-inspection+jwt";
export declare const INSPECTION_HEADER = "x-pilibala-cloud-inspection";
export declare const CHALLENGE_DOMAIN = "pilibala-customer-success-challenge/v1\n";
export declare const MAX_INSPECTION_BYTES: number;
export declare const MAX_INSPECTION_ROWS = 100;
export declare const MAX_INSPECTION_SEARCH_PATTERNS = 5;
export declare const MAX_INSPECTION_PATTERN_LENGTH = 200;
export declare const MAX_INSPECTION_SEARCH_RUNS = 200;
export declare const MAX_INSPECTION_SEARCH_SAMPLE_RUNS = 10;
export declare const INSPECTION_RESOURCES: readonly ["companies", "goals", "users", "memberships", "permissions", "agents", "agentIdentities", "agentInstructions", "agentConfigRevisions", "tasks", "comments", "documents", "documentRevisions", "taskDocuments", "interactions", "approvals", "approvalComments", "decisions", "routines", "routineTriggers", "routineRuns", "routineRevisions", "routineDocuments", "projects", "projectWorkspaces", "projectMemberships", "skills", "skillVersions", "skillSources", "runs", "runEvents", "traceMetadata", "activity", "costs", "workProducts", "artifacts", "attachments", "connections", "connectionInstalls", "connectionGrants", "connectionGrantMembers", "connectionCatalog", "toolProfiles", "toolProfileEntries", "agentMemberships", "agentCommentary", "skillPolicies", "projectGoals", "labels", "taskLabels", "taskRelations", "taskApprovals", "documentMemberships", "documentThreads", "documentComments", "threads"];
export type InspectionResource = (typeof INSPECTION_RESOURCES)[number];
export declare const INSPECTION_ORDERS: readonly ["newest", "oldest"];
export type InspectionOrder = (typeof INSPECTION_ORDERS)[number];
export declare const INSPECTION_VIEWS: readonly ["summary"];
export type InspectionView = (typeof INSPECTION_VIEWS)[number];
/** The tenant path for queries that use only the original (version 1) features. */
export declare const INSPECTION_READ_PATH = "/read";
/**
 * The tenant path for queries that use `count`, `order` or `view`. A tenant
 * that predates them answers 404 here, so Cloud fails closed with
 * `tenant_inspection_version_unsupported` instead of misreading the query.
 */
export declare const INSPECTION_EXTENDED_READ_PATH = "/read-v2";
/**
 * The tenant path for `runs.search` and stack-wide `count` (omitting `companyId`).
 * A tenant predating these answers 404 here, so Cloud classifies it as
 * `tenant_inspection_version_unsupported` instead of misreading the query.
 */
export declare const INSPECTION_SEARCH_READ_PATH = "/read-v3";
export interface InspectionCount {
    total: number;
    /** Counts grouped by the resource's `status` column, or null when it has none. */
    byStatus: Record<string, number> | null;
}
export interface InspectionRunSearchSample {
    runId: string;
    companyId: string;
    status: string;
    driverKind: string | null;
    runtimeMode: string;
    createdAt: string;
    diagnostics: string[];
    excerpt?: string;
}
export interface InspectionRunSearchPatternHit {
    pattern: string;
    matchedRuns: number;
    byStatus: Record<string, number>;
    byDriver: Record<string, number>;
    byRuntimeMode: Record<string, number>;
    firstSeenAt: string | null;
    lastSeenAt: string | null;
    sampleRuns: InspectionRunSearchSample[];
}
export interface InspectionRunSearchResult {
    runsScanned: number;
    runsTotalInWindow: number;
    truncated: boolean;
    byStatus: Record<string, number>;
    byDriver: Record<string, number>;
    byDiagnostic: Record<string, number>;
    patterns: InspectionRunSearchPatternHit[];
    coOccurrence: Array<{
        patterns: string[];
        matchedRuns: number;
    }>;
}
export interface InspectionQuery {
    operation: "list" | "get" | "count" | "instructions.file" | "skills.file" | "runs.log" | "runs.search" | "files.list" | "files.read" | "files.download" | "assets.content";
    resource?: InspectionResource;
    companyId?: string;
    resourceId?: string;
    parentId?: string;
    path?: string;
    versionId?: string;
    limit?: number;
    offset?: number;
    range?: {
        start: number;
        end: number;
    };
    /** `list` only: order by creation time instead of by id. */
    order?: InspectionOrder;
    /** `list`/`get` on `runs` only: leave out the large JSON columns. */
    view?: InspectionView;
    /** `runs.search` only: 1-5 literal substrings (never regex) to search for. */
    patterns?: string[];
    /** `runs.search` only: ISO-8601 lower bound (inclusive) on run creation time. */
    createdAfter?: string;
    /** `runs.search` only: ISO-8601 upper bound (exclusive) on run creation time. */
    createdBefore?: string;
    /** `runs.search` only: literal match case sensitivity (default false). */
    caseSensitive?: boolean;
    /** `runs.search` with `companyId` only: include one short redacted excerpt per sample hit. */
    includeExcerpts?: boolean;
    context?: {
        projectId?: string;
        workspaceId?: string;
        workspace?: "auto" | "execution" | "project";
    };
}
export interface RunAuthority {
    version: 1;
    instanceId: string;
    companyId: string;
    agentId: string;
    runId: string;
    keyId: string;
    active: true;
}
export interface InspectionPermit {
    v: 1;
    iss: "pilibala-cloud";
    aud: typeof INSPECTION_AUDIENCE;
    sub: string;
    jti: string;
    iat: number;
    exp: number;
    bindingVersion: number;
    grantId: string;
    requestId: string;
    agentId: string;
    keyId: string;
    runId: string;
    query: InspectionQuery;
}
export declare function canonicalJson(value: unknown): string;
export declare function inspectionReadPath(query: InspectionQuery): string;
export declare function parseInspectionQuery(value: unknown): InspectionQuery;
//# sourceMappingURL=customer-success.d.ts.map