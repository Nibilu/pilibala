/** Origins that represent a person's ordinary task or onboarding request. */
export const HUMAN_TASK_ORIGIN_KINDS = ["manual", "onboarding_first_task"];
/** Creation is independent of who is assigned or responsible for execution. */
export function isAgentCreatedIssue(issue) {
    return Boolean(issue.createdByAgentId)
        || !issue.createdByUserId
        || !HUMAN_TASK_ORIGIN_KINDS.includes((issue.originKind ?? "manual"));
}
/** Derives the default surface scope for a newly created issue. */
export function deriveDefaultIssueScope(input) {
    if (input.conversationAgentId != null)
        return "chat";
    if (input.scope != null)
        return input.scope;
    if (input.channelId != null)
        return "channel";
    if (input.isExplicitBoardHandoff)
        return "board";
    if (isAgentCreatedIssue(input))
        return "agent";
    return "board";
}
//# sourceMappingURL=issue-creation-source.js.map