import { z } from "zod";
import { type IssuePriority, type IssueStatus } from "../constants.js";
import type { IssueScope } from "./identity.js";
import { CLAIMABLE_TASK_STATUSES, parseDurationMs, TASK_CLAIM_ASSIGNEE_MODES, type ClaimableTaskStatus, type TaskClaimAssigneeMode } from "./pure.js";
import { type SchemaBlock } from "./schemas.js";
export { CLAIMABLE_TASK_STATUSES, parseDurationMs, TASK_CLAIM_ASSIGNEE_MODES, type ClaimableTaskStatus, type TaskClaimAssigneeMode, };
export declare const durationValueSchema: z.ZodPipe<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>, z.ZodTransform<number, string | number>>;
export declare const TaskClaimRequestSchema: z.ZodObject<{
    issueId: z.ZodOptional<z.ZodString>;
    ready: z.ZodOptional<z.ZodBoolean>;
    channel: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    labels: z.ZodOptional<z.ZodArray<z.ZodString>>;
    status: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{
        backlog: "backlog";
        in_review: "in_review";
        todo: "todo";
    }>, z.ZodArray<z.ZodEnum<{
        backlog: "backlog";
        in_review: "in_review";
        todo: "todo";
    }>>]>>;
    statuses: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        backlog: "backlog";
        in_review: "in_review";
        todo: "todo";
    }>>>;
    assignee: z.ZodOptional<z.ZodEnum<{
        any: "any";
        me: "me";
        unassigned: "unassigned";
    }>>;
    leaseSec: z.ZodOptional<z.ZodNumber>;
    lease: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    waitSec: z.ZodOptional<z.ZodNumber>;
    wait: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    includeUntrusted: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export type TaskClaimRequest = z.input<typeof TaskClaimRequestSchema>;
export declare const TaskRenewSchema: z.ZodObject<{
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
    leaseSec: z.ZodOptional<z.ZodNumber>;
    lease: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
}, z.core.$strict>;
export type TaskRenewInput = z.input<typeof TaskRenewSchema>;
export declare const TaskReleaseSchema: z.ZodObject<{
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
    comment: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodEnum<{
        backlog: "backlog";
        in_review: "in_review";
        todo: "todo";
    }>>;
    channel: z.ZodOptional<z.ZodString>;
    labels: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    unsetLabels: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strict>;
export type TaskReleaseInput = z.input<typeof TaskReleaseSchema>;
export declare const TaskAssignSchema: z.ZodObject<{
    assignee: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    assigneeAgentId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    unassign: z.ZodOptional<z.ZodBoolean>;
    keepStatus: z.ZodOptional<z.ZodBoolean>;
    force: z.ZodOptional<z.ZodBoolean>;
    comment: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type TaskAssignInput = z.input<typeof TaskAssignSchema>;
export declare const TaskHandoffSchema: z.ZodObject<{
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
    channel: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodEnum<{
        backlog: "backlog";
        in_review: "in_review";
        todo: "todo";
    }>>;
    labels: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    unsetLabels: z.ZodOptional<z.ZodArray<z.ZodString>>;
    ifLabels: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNullable<z.ZodString>>>;
    assignee: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    unassign: z.ZodOptional<z.ZodBoolean>;
    priority: z.ZodOptional<z.ZodEnum<{
        critical: "critical";
        high: "high";
        low: "low";
        medium: "medium";
    }>>;
    resultSchema: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    comment: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type TaskHandoffInput = z.input<typeof TaskHandoffSchema>;
export declare const TaskCancelSchema: z.ZodObject<{
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
    reason: z.ZodOptional<z.ZodString>;
    force: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export type TaskCancelInput = z.input<typeof TaskCancelSchema>;
export declare const TaskReopenSchema: z.ZodObject<{
    status: z.ZodOptional<z.ZodEnum<{
        backlog: "backlog";
        todo: "todo";
    }>>;
    comment: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type TaskReopenInput = z.input<typeof TaskReopenSchema>;
export declare const TaskDependenciesMutationSchema: z.ZodObject<{
    add: z.ZodOptional<z.ZodArray<z.ZodString>>;
    remove: z.ZodOptional<z.ZodArray<z.ZodString>>;
    releaseLease: z.ZodOptional<z.ZodBoolean>;
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
    comment: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type TaskDependenciesMutationInput = z.input<typeof TaskDependenciesMutationSchema>;
export interface TaskDependencyItemView {
    id: string;
    identifier: string;
    title: string;
    status: IssueStatus;
}
export interface TaskDependenciesView {
    issueId: string;
    identifier: string;
    status: IssueStatus;
    blockedBy: TaskDependencyItemView[];
    blocks: TaskDependencyItemView[];
    cursor: string;
}
export declare const TaskCompleteSchema: z.ZodObject<{
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
    message: z.ZodOptional<z.ZodString>;
    comment: z.ZodOptional<z.ZodString>;
    data: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    blocks: z.ZodOptional<z.ZodArray<z.ZodObject<{
        schema: z.ZodString;
        version: z.ZodNumber;
        data: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    }, z.core.$strict>>>;
    prUrl: z.ZodOptional<z.ZodString>;
    resultSchema: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type TaskCompleteInput = z.input<typeof TaskCompleteSchema>;
export declare const TaskFailSchema: z.ZodObject<{
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
    reason: z.ZodString;
    requeue: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export type TaskFailInput = z.input<typeof TaskFailSchema>;
export declare const OneLineAskSchema: z.ZodObject<{
    question: z.ZodString;
    choices: z.ZodOptional<z.ZodArray<z.ZodString>>;
    humanOnly: z.ZodOptional<z.ZodBoolean>;
    agent: z.ZodOptional<z.ZodString>;
    continuationPolicy: z.ZodOptional<z.ZodEnum<{
        none: "none";
        requeue_on_resolve: "requeue_on_resolve";
        wake_assignee: "wake_assignee";
    }>>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export type OneLineAskInput = z.input<typeof OneLineAskSchema>;
export declare const OneLineConfirmSchema: z.ZodObject<{
    prompt: z.ZodString;
    humanOnly: z.ZodOptional<z.ZodBoolean>;
    wakeOnAccept: z.ZodOptional<z.ZodBoolean>;
    continuationPolicy: z.ZodOptional<z.ZodEnum<{
        none: "none";
        requeue_on_resolve: "requeue_on_resolve";
        wake_assignee: "wake_assignee";
        wake_assignee_on_accept: "wake_assignee_on_accept";
    }>>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
    claimToken: z.ZodOptional<z.ZodString>;
    claimEpoch: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export type OneLineConfirmInput = z.input<typeof OneLineConfirmSchema>;
export declare const ResolveInteractionInputSchema: z.ZodObject<{
    note: z.ZodOptional<z.ZodString>;
    reason: z.ZodOptional<z.ZodString>;
    answer: z.ZodOptional<z.ZodString>;
    interactionId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type ResolveInteractionInput = z.input<typeof ResolveInteractionInputSchema>;
export declare const SchedulePostSchema: z.ZodObject<{
    target: z.ZodString;
    message: z.ZodString;
    in: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    at: z.ZodOptional<z.ZodString>;
    every: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    until: z.ZodOptional<z.ZodString>;
    post: z.ZodOptional<z.ZodBoolean>;
    labels: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    blocks: z.ZodOptional<z.ZodArray<z.ZodObject<{
        schema: z.ZodString;
        version: z.ZodNumber;
        data: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    }, z.core.$strict>>>;
}, z.core.$strict>;
export type SchedulePostInput = z.input<typeof SchedulePostSchema>;
export interface HeadlessIssueView {
    id: string;
    companyId: string;
    identifier: string;
    title: string;
    description: string | null;
    status: IssueStatus;
    scope: IssueScope;
    priority: IssuePriority;
    channelId: string | null;
    channel: string | null;
    projectId: string | null;
    assigneeAgentId: string | null;
    assigneeUserId: string | null;
    actorProfile: string | null;
    kvLabels: Record<string, string>;
    tagLabels: string[];
    blocks: SchemaBlock[];
    resultSchemaRef: string | null;
    blockedByIssueIds: string[];
    isPassivePost: boolean;
    claimEpoch: number;
    claimHolderProfile: string | null;
    claimHolderAgentId: string | null;
    claimHolderUserId: string | null;
    claimLeaseExpiresAt: string | null;
    claimAttemptCount: number;
    cursor: string;
    createdAt: string;
    updatedAt: string;
}
export interface CommentView {
    id: string;
    issueId: string;
    identifier: string;
    body: string;
    authorType: "user" | "agent" | "system";
    authorUserId: string | null;
    authorAgentId: string | null;
    actorProfile: string | null;
    kvLabels: Record<string, string>;
    blocks: SchemaBlock[];
    internal: boolean;
    cursor: string;
    createdAt: string;
}
export interface ChannelPage {
    kind: "channel";
    channel: string;
    items: Array<HeadlessIssueView & {
        replyCount: number;
        latestReply: CommentView | null;
    }>;
    cursor: string;
}
export interface ThreadDetailView {
    kind: "thread";
    issue: HeadlessIssueView;
    comments: CommentView[];
    interactions: InteractionView[];
    cursor: string;
}
export interface TaskClaimView {
    issue: HeadlessIssueView;
    claimToken: string;
    claimEpoch: number;
    leaseExpiresAt: string;
    cursor: string;
}
export interface InteractionView {
    id: string;
    issueId: string;
    identifier: string;
    kind: "ask_user_questions" | "request_confirmation";
    status: "pending" | "accepted" | "rejected" | "answered" | "cancelled";
    prompt: string;
    choices?: string[];
    resolverPolicy: "anyone" | "human_only" | "not_creator";
    continuationPolicy: string;
    answer?: string | null;
    note?: string | null;
    cursor: string;
    createdAt: string;
    resolvedAt: string | null;
}
export interface ScheduleView {
    id: string;
    companyId: string;
    target: string;
    message: string;
    nextRunAt: string;
    intervalMs: number | null;
    untilAt: string | null;
    post: boolean;
    status: "scheduled" | "cancelled" | "completed";
    cursor?: string;
    createdAt: string;
}
export interface BatchCreatedTaskItem {
    key: string | null;
    id: string;
    identifier: string;
    cursor: string;
    issue: HeadlessIssueView;
}
export interface BatchCreateIssuesResult {
    tasks: BatchCreatedTaskItem[];
    cursor: string;
    idempotentReplay: boolean;
}
//# sourceMappingURL=leases.d.ts.map