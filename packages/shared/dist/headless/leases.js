import { z } from "zod";
import { ISSUE_PRIORITIES } from "../constants.js";
import { writableKvLabelsRecordSchema } from "./labels.js";
import { CLAIMABLE_TASK_STATUSES, parseDurationMs, TASK_CLAIM_ASSIGNEE_MODES, } from "./pure.js";
import { SCHEMA_REF_REGEX, schemaBlockSchema } from "./schemas.js";
export { CLAIMABLE_TASK_STATUSES, parseDurationMs, TASK_CLAIM_ASSIGNEE_MODES, };
export const durationValueSchema = z
    .union([z.number().finite().nonnegative(), z.string().min(1)])
    .transform((val, ctx) => {
    try {
        return parseDurationMs(val);
    }
    catch (err) {
        ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : "Invalid duration",
        });
        return z.NEVER;
    }
});
export const TaskClaimRequestSchema = z
    .object({
    issueId: z.string().min(1).optional(),
    ready: z.boolean().optional(),
    channel: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
    labels: z.array(z.string().min(1)).optional(),
    status: z.union([z.enum(CLAIMABLE_TASK_STATUSES), z.array(z.enum(CLAIMABLE_TASK_STATUSES))]).optional(),
    statuses: z.array(z.enum(CLAIMABLE_TASK_STATUSES)).optional(),
    assignee: z.enum(TASK_CLAIM_ASSIGNEE_MODES).optional(),
    leaseSec: z.number().int().min(1).max(86400).optional(),
    lease: z.union([z.number().finite().positive(), z.string().min(1)]).optional(),
    waitSec: z.number().finite().nonnegative().optional(),
    wait: z.union([z.number().finite().nonnegative(), z.string().min(1)]).optional(),
    includeUntrusted: z.boolean().optional(),
})
    .strict();
export const TaskRenewSchema = z
    .object({
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
    leaseSec: z.number().int().min(1).max(86400).optional(),
    lease: z.union([z.number().finite().positive(), z.string().min(1)]).optional(),
})
    .strict();
export const TaskReleaseSchema = z
    .object({
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
    comment: z.string().optional(),
    status: z.enum(CLAIMABLE_TASK_STATUSES).optional(),
    channel: z.string().min(1).optional(),
    labels: writableKvLabelsRecordSchema.optional(),
    unsetLabels: z.array(z.string().min(1)).optional(),
})
    .strict();
export const TaskAssignSchema = z
    .object({
    assignee: z.string().min(1).nullable().optional(),
    assigneeAgentId: z.string().uuid().nullable().optional(),
    unassign: z.boolean().optional(),
    keepStatus: z.boolean().optional(),
    force: z.boolean().optional(),
    comment: z.string().optional(),
})
    .strict();
export const TaskHandoffSchema = z
    .object({
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
    channel: z.string().min(1).optional(),
    status: z.enum(CLAIMABLE_TASK_STATUSES).optional(),
    labels: writableKvLabelsRecordSchema.optional(),
    unsetLabels: z.array(z.string().min(1)).optional(),
    ifLabels: z.record(z.string().min(1), z.string().nullable()).optional(),
    assignee: z.string().min(1).nullable().optional(),
    unassign: z.boolean().optional(),
    priority: z.enum(ISSUE_PRIORITIES).optional(),
    resultSchema: z
        .string()
        .refine((v) => SCHEMA_REF_REGEX.test(v.trim()), {
        message: "Invalid resultSchema ref",
    })
        .nullable()
        .optional(),
    comment: z.string().optional(),
})
    .strict();
export const TaskCancelSchema = z
    .object({
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
    reason: z.string().optional(),
    force: z.boolean().optional(),
})
    .strict();
export const TaskReopenSchema = z
    .object({
    status: z.enum(["todo", "backlog"]).optional(),
    comment: z.string().optional(),
})
    .strict();
export const TaskDependenciesMutationSchema = z
    .object({
    add: z.array(z.string().min(1)).max(50).optional(),
    remove: z.array(z.string().min(1)).max(50).optional(),
    releaseLease: z.boolean().optional(),
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
    comment: z.string().optional(),
})
    .strict();
export const TaskCompleteSchema = z
    .object({
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
    message: z.string().optional(),
    comment: z.string().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    blocks: z.array(schemaBlockSchema).optional(),
    prUrl: z.string().url().optional(),
    resultSchema: z
        .string()
        .refine((v) => SCHEMA_REF_REGEX.test(v.trim()), {
        message: "Invalid resultSchema ref",
    })
        .optional(),
})
    .strict();
export const TaskFailSchema = z
    .object({
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
    reason: z.string().min(1),
    requeue: z.boolean().optional(),
})
    .strict();
export const OneLineAskSchema = z
    .object({
    question: z.string().min(1),
    choices: z.array(z.string().min(1)).optional(),
    humanOnly: z.boolean().optional(),
    agent: z.string().min(1).optional(),
    continuationPolicy: z
        .enum(["none", "wake_assignee", "requeue_on_resolve"])
        .optional(),
    idempotencyKey: z.string().min(1).max(255).optional(),
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
})
    .strict();
export const OneLineConfirmSchema = z
    .object({
    prompt: z.string().min(1),
    humanOnly: z.boolean().optional(),
    wakeOnAccept: z.boolean().optional(),
    continuationPolicy: z
        .enum(["none", "wake_assignee", "wake_assignee_on_accept", "requeue_on_resolve"])
        .optional(),
    idempotencyKey: z.string().min(1).max(255).optional(),
    claimToken: z.string().min(1).optional(),
    claimEpoch: z.number().int().nonnegative().optional(),
})
    .strict();
export const ResolveInteractionInputSchema = z
    .object({
    note: z.string().optional(),
    reason: z.string().optional(),
    answer: z.string().optional(),
    interactionId: z.string().uuid().optional(),
})
    .strict();
export const SchedulePostSchema = z
    .object({
    target: z.string().min(1),
    message: z.string().min(1),
    in: z.union([z.number().finite().nonnegative(), z.string().min(1)]).optional(),
    at: z.string().min(1).optional(),
    every: z.union([z.number().finite().positive(), z.string().min(1)]).optional(),
    until: z.string().min(1).optional(),
    post: z.boolean().optional(),
    labels: z.record(z.string(), z.string()).optional(),
    blocks: z.array(schemaBlockSchema).optional(),
})
    .strict()
    .superRefine((val, ctx) => {
    if (val.in === undefined && val.at === undefined && val.every === undefined) {
        ctx.addIssue({
            code: "custom",
            message: "Schedule requires at least one of 'in', 'at', or 'every'",
        });
    }
});
//# sourceMappingURL=leases.js.map