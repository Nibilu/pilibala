import { z } from "zod";
/**
 * Agent setup progress: a checklist a person's own agent (outside Pilibala,
 * such as Claude Code on their computer) fills in while it sets something up
 * for them. The setup page creates it and shows the agent's updates live; the
 * agent writes to it with a token from the setup prompt.
 */
export declare const AGENT_SETUP_PROGRESS_STATUSES: readonly ["waiting", "in_progress", "done", "failed"];
export type AgentSetupProgressStatus = (typeof AGENT_SETUP_PROGRESS_STATUSES)[number];
export declare const AGENT_SETUP_PROGRESS_ITEM_STATUSES: readonly ["pending", "in_progress", "done", "failed"];
export type AgentSetupProgressItemStatus = (typeof AGENT_SETUP_PROGRESS_ITEM_STATUSES)[number];
/** What can be set up with progress; each page that offers agent setup adds its own. */
export declare const AGENT_SETUP_PROGRESS_PURPOSES: readonly ["aws_connection"];
export type AgentSetupProgressPurpose = (typeof AGENT_SETUP_PROGRESS_PURPOSES)[number];
export declare const AGENT_SETUP_PROGRESS_LIMITS: {
    readonly maxItems: 20;
    readonly maxTitleLength: 120;
    readonly maxDetailLength: 500;
    /** Updates the agent may send to one checklist, so a looping agent cannot flood the page. */
    readonly maxUpdates: 300;
    /** How long the agent's token works after the page creates it. */
    readonly lifetimeMs: number;
};
export interface AgentSetupProgressItem {
    key: string;
    title: string;
    status: AgentSetupProgressItemStatus;
    detail: string | null;
}
export interface AgentSetupProgress {
    id: string;
    companyId: string;
    purpose: AgentSetupProgressPurpose;
    subjectId: string | null;
    status: AgentSetupProgressStatus;
    items: AgentSetupProgressItem[];
    summary: string | null;
    expiresAt: string;
    createdAt: string;
    updatedAt: string;
}
/** Returned once, when the page creates the checklist: everything the agent needs to write to it. */
export interface AgentSetupProgressHandoff {
    progress: AgentSetupProgress;
    /** Sent as `Authorization: Bearer <token>`. Shown only in this response; Pilibala keeps a hash. */
    token: string;
    urls: {
        /** PUT: replace the checklist. */
        checklist: string;
        /** POST: update one item; `{key}` is the item's key. */
        item: string;
        /** POST: say the whole setup is done or failed. */
        finish: string;
    };
}
/** An item key: also part of the item URL, so the Cloud front door can match it exactly. */
export declare const agentSetupItemKeyPattern: RegExp;
export declare const createAgentSetupProgressSchema: z.ZodObject<{
    purpose: z.ZodEnum<{
        aws_connection: "aws_connection";
    }>;
    subjectId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type CreateAgentSetupProgress = z.infer<typeof createAgentSetupProgressSchema>;
export declare const setAgentSetupChecklistSchema: z.ZodObject<{
    items: z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        title: z.ZodString;
        status: z.ZodOptional<z.ZodEnum<{
            done: "done";
            failed: "failed";
            in_progress: "in_progress";
            pending: "pending";
        }>>;
        detail: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type SetAgentSetupChecklist = z.infer<typeof setAgentSetupChecklistSchema>;
export declare const updateAgentSetupItemSchema: z.ZodObject<{
    status: z.ZodEnum<{
        done: "done";
        failed: "failed";
        in_progress: "in_progress";
        pending: "pending";
    }>;
    detail: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, z.core.$strict>;
export type UpdateAgentSetupItem = z.infer<typeof updateAgentSetupItemSchema>;
export declare const finishAgentSetupSchema: z.ZodObject<{
    status: z.ZodEnum<{
        done: "done";
        failed: "failed";
    }>;
    summary: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type FinishAgentSetup = z.infer<typeof finishAgentSetupSchema>;
//# sourceMappingURL=agent-setup-progress.d.ts.map