import { z } from "zod";
import { CHANNEL_PATH_REGEX, normalizeChannelPath, splitMessageIntoTitleAndDescription, type NormalizedChannelPath } from "./pure.js";
export { CHANNEL_PATH_REGEX, normalizeChannelPath, splitMessageIntoTitleAndDescription, type NormalizedChannelPath, };
export declare const CHANNEL_VISIBILITIES: readonly ["open", "private"];
export type ChannelVisibility = (typeof CHANNEL_VISIBILITIES)[number];
export declare const CHANNEL_ORDERINGS: readonly ["priority_fifo", "strict_fifo"];
export type ChannelOrdering = (typeof CHANNEL_ORDERINGS)[number];
export declare const channelManagedPoolSchema: z.ZodObject<{
    agentId: z.ZodString;
    maxConcurrency: z.ZodNumber;
}, z.core.$strict>;
export declare const channelQueueConfigSchema: z.ZodObject<{
    defaultLeaseSec: z.ZodOptional<z.ZodNumber>;
    maxLeaseSec: z.ZodOptional<z.ZodNumber>;
    maxClaimAttempts: z.ZodOptional<z.ZodNumber>;
    ordering: z.ZodOptional<z.ZodEnum<{
        priority_fifo: "priority_fifo";
        strict_fifo: "strict_fifo";
    }>>;
    allowedRoles: z.ZodOptional<z.ZodArray<z.ZodString>>;
    allowedAgentIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    managedPool: z.ZodOptional<z.ZodObject<{
        agentId: z.ZodString;
        maxConcurrency: z.ZodNumber;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type ChannelQueueConfig = z.infer<typeof channelQueueConfigSchema>;
export declare const exactChannelPathSchema: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
export interface ChannelView {
    id: string;
    companyId: string;
    path: string;
    description: string | null;
    visibility: ChannelVisibility;
    defaultProjectId: string | null;
    queueConfig: ChannelQueueConfig;
    threadCount: number;
    openTaskCount: number;
    readyTaskCount: number;
    lastActivityAt: string;
    createdAt: string;
    updatedAt: string;
}
export declare const createChannelInputSchema: z.ZodObject<{
    path: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    visibility: z.ZodOptional<z.ZodEnum<{
        open: "open";
        private: "private";
    }>>;
    defaultProjectId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    queueConfig: z.ZodOptional<z.ZodObject<{
        defaultLeaseSec: z.ZodOptional<z.ZodNumber>;
        maxLeaseSec: z.ZodOptional<z.ZodNumber>;
        maxClaimAttempts: z.ZodOptional<z.ZodNumber>;
        ordering: z.ZodOptional<z.ZodEnum<{
            priority_fifo: "priority_fifo";
            strict_fifo: "strict_fifo";
        }>>;
        allowedRoles: z.ZodOptional<z.ZodArray<z.ZodString>>;
        allowedAgentIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        managedPool: z.ZodOptional<z.ZodObject<{
            agentId: z.ZodString;
            maxConcurrency: z.ZodNumber;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type CreateChannelInput = z.input<typeof createChannelInputSchema>;
export declare const channelPostInputSchema: z.ZodObject<{
    channel: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    title: z.ZodOptional<z.ZodString>;
    text: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    projectId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    board: z.ZodOptional<z.ZodBoolean>;
    priority: z.ZodOptional<z.ZodEnum<{
        critical: "critical";
        high: "high";
        low: "low";
        medium: "medium";
    }>>;
    labels: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    tagLabels: z.ZodOptional<z.ZodArray<z.ZodString>>;
    blocks: z.ZodOptional<z.ZodArray<z.ZodObject<{
        schema: z.ZodString;
        version: z.ZodNumber;
        data: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    }, z.core.$strict>>>;
    schema: z.ZodOptional<z.ZodObject<{
        ref: z.ZodString;
        data: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    }, z.core.$strict>>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
    sourceTrust: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type ChannelPostInput = z.input<typeof channelPostInputSchema>;
export declare const updateChannelInputSchema: z.ZodObject<{
    channel: z.ZodOptional<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>;
    description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    defaultProjectId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    archived: z.ZodOptional<z.ZodBoolean>;
    queueConfig: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        defaultLeaseSec: z.ZodOptional<z.ZodNumber>;
        maxLeaseSec: z.ZodOptional<z.ZodNumber>;
        maxClaimAttempts: z.ZodOptional<z.ZodNumber>;
        ordering: z.ZodOptional<z.ZodEnum<{
            priority_fifo: "priority_fifo";
            strict_fifo: "strict_fifo";
        }>>;
        allowedRoles: z.ZodOptional<z.ZodArray<z.ZodString>>;
        allowedAgentIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        managedPool: z.ZodOptional<z.ZodObject<{
            agentId: z.ZodString;
            maxConcurrency: z.ZodNumber;
        }, z.core.$strict>>;
    }, z.core.$strict>>>;
    managedPool: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
        agent: z.ZodString;
        maxConcurrency: z.ZodDefault<z.ZodNumber>;
    }, z.core.$strict>, z.ZodNull]>>;
}, z.core.$strict>;
export type UpdateChannelInput = z.input<typeof updateChannelInputSchema>;
export declare const channelMemberInputSchema: z.ZodObject<{
    channel: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    agent: z.ZodOptional<z.ZodString>;
    userId: z.ZodOptional<z.ZodString>;
    subjectType: z.ZodOptional<z.ZodEnum<{
        agent: "agent";
        user: "user";
    }>>;
    subjectId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type ChannelMemberInput = z.input<typeof channelMemberInputSchema>;
export interface ChannelMemberView {
    id: string;
    channelId: string;
    subjectType: "user" | "agent";
    subjectId: string;
    displayName: string | null;
    createdAt: string;
}
//# sourceMappingURL=channels.d.ts.map