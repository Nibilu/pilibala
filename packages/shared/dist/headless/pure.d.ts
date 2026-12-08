export declare const CHANNEL_PATH_REGEX: RegExp;
export declare const CLAIMABLE_TASK_STATUSES: readonly ["todo", "backlog", "in_review"];
export type ClaimableTaskStatus = (typeof CLAIMABLE_TASK_STATUSES)[number];
export declare const TASK_CLAIM_ASSIGNEE_MODES: readonly ["unassigned", "me", "any"];
export type TaskClaimAssigneeMode = (typeof TASK_CLAIM_ASSIGNEE_MODES)[number];
export interface NormalizedChannelPath {
    path: string;
    isSubtreePrefix: boolean;
}
export declare function normalizeChannelPath(input: string, opts?: {
    allowSubtreePrefix?: boolean;
}): NormalizedChannelPath;
export declare function splitMessageIntoTitleAndDescription(text: string, fallbackLabel?: string): {
    title: string;
    description: string | null;
};
export declare const SCHEMA_NAME_REGEX: RegExp;
export declare const SCHEMA_REF_REGEX: RegExp;
export interface ParsedSchemaRef {
    name: string;
    version: number;
    ref: string;
}
export declare function parseSchemaRef(ref: string): ParsedSchemaRef;
export declare function parseDurationMs(input: string | number): number;
export declare function formatEventCursor(seq: number): string;
export declare function parseEventCursor(cursor: string): number | null;
//# sourceMappingURL=pure.d.ts.map