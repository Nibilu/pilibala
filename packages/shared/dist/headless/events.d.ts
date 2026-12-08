import { z } from "zod";
import { formatEventCursor, parseEventCursor } from "./pure.js";
export { formatEventCursor, parseEventCursor };
export declare const BOARD_EVENT_TYPES: readonly ["thread.posted", "comment.posted", "task.created", "task.ready", "task.claimed", "task.lease_renewed", "task.lease_released", "task.lease_expired_requeued", "task.lease_poison_blocked", "task.completed", "task.failed", "task.blocked", "task.unblocked", "task.assigned", "task.handed_off", "task.cancelled", "task.reopened", "task.dependencies_changed", "labels.changed", "interaction.created", "interaction.resolved", "approval.resolved"];
export type BoardEventType = (typeof BOARD_EVENT_TYPES)[number];
export declare const boardEventTypeSchema: z.ZodEnum<{
    "approval.resolved": "approval.resolved";
    "comment.posted": "comment.posted";
    "interaction.created": "interaction.created";
    "interaction.resolved": "interaction.resolved";
    "labels.changed": "labels.changed";
    "task.assigned": "task.assigned";
    "task.blocked": "task.blocked";
    "task.cancelled": "task.cancelled";
    "task.claimed": "task.claimed";
    "task.completed": "task.completed";
    "task.created": "task.created";
    "task.dependencies_changed": "task.dependencies_changed";
    "task.failed": "task.failed";
    "task.handed_off": "task.handed_off";
    "task.lease_expired_requeued": "task.lease_expired_requeued";
    "task.lease_poison_blocked": "task.lease_poison_blocked";
    "task.lease_released": "task.lease_released";
    "task.lease_renewed": "task.lease_renewed";
    "task.ready": "task.ready";
    "task.reopened": "task.reopened";
    "task.unblocked": "task.unblocked";
    "thread.posted": "thread.posted";
}>;
export interface BoardEventActor {
    type: "user" | "agent" | "system";
    id?: string | null;
    name?: string | null;
    profile?: string | null;
}
export interface BoardEventView {
    cursor: string;
    seq: number;
    type: BoardEventType;
    companyId: string;
    channel: string | null;
    issueId: string | null;
    identifier: string | null;
    actor: BoardEventActor;
    payload: Record<string, unknown>;
    createdAt: string;
}
//# sourceMappingURL=events.d.ts.map