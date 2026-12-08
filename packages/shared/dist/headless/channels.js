import { z } from "zod";
import { ISSUE_PRIORITIES } from "../constants.js";
import { writableKvLabelsRecordSchema } from "./labels.js";
import { CHANNEL_PATH_REGEX, normalizeChannelPath, splitMessageIntoTitleAndDescription, } from "./pure.js";
import { SCHEMA_REF_REGEX, schemaBlockSchema } from "./schemas.js";
export { CHANNEL_PATH_REGEX, normalizeChannelPath, splitMessageIntoTitleAndDescription, };
export const CHANNEL_VISIBILITIES = ["open", "private"];
export const CHANNEL_ORDERINGS = ["priority_fifo", "strict_fifo"];
export const channelManagedPoolSchema = z
    .object({
    agentId: z.string().uuid(),
    maxConcurrency: z.number().int().min(1).max(100),
})
    .strict();
export const channelQueueConfigSchema = z
    .object({
    defaultLeaseSec: z.number().int().min(30).max(3600).optional(),
    maxLeaseSec: z.number().int().min(30).max(86400).optional(),
    maxClaimAttempts: z.number().int().min(1).max(100).optional(),
    ordering: z.enum(CHANNEL_ORDERINGS).optional(),
    allowedRoles: z.array(z.string().min(1)).optional(),
    allowedAgentIds: z.array(z.string().uuid()).optional(),
    managedPool: channelManagedPoolSchema.optional(),
})
    .strict();
export const exactChannelPathSchema = z
    .string()
    .transform((value, ctx) => {
    try {
        return normalizeChannelPath(value, { allowSubtreePrefix: false }).path;
    }
    catch (err) {
        ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : "Invalid channel path",
        });
        return z.NEVER;
    }
});
export const createChannelInputSchema = z
    .object({
    path: exactChannelPathSchema,
    description: z.string().max(1000).nullable().optional(),
    visibility: z.enum(CHANNEL_VISIBILITIES).optional(),
    defaultProjectId: z.string().min(1).nullable().optional(),
    queueConfig: channelQueueConfigSchema.optional(),
})
    .strict();
export const channelPostInputSchema = z
    .object({
    channel: exactChannelPathSchema,
    title: z.string().max(240).optional(),
    text: z.string().optional(),
    description: z.string().nullable().optional(),
    projectId: z.string().min(1).nullable().optional(),
    board: z.boolean().optional(),
    priority: z.enum(ISSUE_PRIORITIES).optional(),
    labels: writableKvLabelsRecordSchema.optional(),
    tagLabels: z.array(z.string().min(1).max(64)).optional(),
    blocks: z.array(schemaBlockSchema).optional(),
    schema: z
        .object({
        ref: z.string().refine((v) => SCHEMA_REF_REGEX.test(v.trim()), {
            message: "Invalid schema ref",
        }),
        data: z.record(z.string(), z.unknown()),
    })
        .strict()
        .optional(),
    idempotencyKey: z.string().min(1).max(255).optional(),
    sourceTrust: z.string().min(1).max(64).optional(),
})
    .strict();
export const updateChannelInputSchema = z
    .object({
    channel: exactChannelPathSchema.optional(),
    description: z.string().max(1000).nullable().optional(),
    defaultProjectId: z.string().min(1).nullable().optional(),
    archived: z.boolean().optional(),
    queueConfig: channelQueueConfigSchema.nullable().optional(),
    managedPool: z
        .union([
        z
            .object({
            agent: z.string().min(1),
            maxConcurrency: z.number().int().min(1).max(100).default(1),
        })
            .strict(),
        z.null(),
    ])
        .optional(),
})
    .strict();
export const channelMemberInputSchema = z
    .object({
    channel: exactChannelPathSchema,
    agent: z.string().min(1).optional(),
    userId: z.string().min(1).optional(),
    subjectType: z.enum(["user", "agent"]).optional(),
    subjectId: z.string().min(1).optional(),
})
    .strict();
//# sourceMappingURL=channels.js.map