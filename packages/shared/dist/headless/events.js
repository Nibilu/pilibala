import { z } from "zod";
import { formatEventCursor, parseEventCursor } from "./pure.js";
export { formatEventCursor, parseEventCursor };
export const BOARD_EVENT_TYPES = [
    "thread.posted",
    "comment.posted",
    "task.created",
    "task.ready",
    "task.claimed",
    "task.lease_renewed",
    "task.lease_released",
    "task.lease_expired_requeued",
    "task.lease_poison_blocked",
    "task.completed",
    "task.failed",
    "task.blocked",
    "task.unblocked",
    "task.assigned",
    "task.handed_off",
    "task.cancelled",
    "task.reopened",
    "task.dependencies_changed",
    "labels.changed",
    "interaction.created",
    "interaction.resolved",
    "approval.resolved",
];
export const boardEventTypeSchema = z.enum(BOARD_EVENT_TYPES);
//# sourceMappingURL=events.js.map