import type { IssueScope } from "./constants.js";
/** Origins that represent a person's ordinary task or onboarding request. */
export declare const HUMAN_TASK_ORIGIN_KINDS: readonly ["manual", "onboarding_first_task"];
export interface IssueCreationSourceFields {
    createdByAgentId?: string | null;
    createdByUserId?: string | null;
    originKind?: string | null;
}
/** Creation is independent of who is assigned or responsible for execution. */
export declare function isAgentCreatedIssue(issue: IssueCreationSourceFields): boolean;
export interface DeriveIssueScopeInput extends IssueCreationSourceFields {
    scope?: IssueScope | null;
    conversationAgentId?: string | null;
    channelId?: string | null;
    isExplicitBoardHandoff?: boolean;
}
/** Derives the default surface scope for a newly created issue. */
export declare function deriveDefaultIssueScope(input: DeriveIssueScopeInput): IssueScope;
//# sourceMappingURL=issue-creation-source.d.ts.map