import { z } from "zod";
import { RECENT_TASKS_MAX_ENTRIES } from "../types/recent-tasks.js";
export const recordRecentTaskSchema = z.object({
    issueId: z.string().uuid(),
    /**
     * true moves the task to the top of Recents (an explicit visit or action).
     * false only adds the task below existing history when it is not there yet.
     */
    touch: z.boolean().default(true),
});
export const importRecentTasksSchema = z.object({
    entries: z.array(z.object({
        issueId: z.string().uuid(),
        recordedAt: z.string().datetime({ offset: true }),
    })).max(RECENT_TASKS_MAX_ENTRIES),
});
//# sourceMappingURL=recent-tasks.js.map