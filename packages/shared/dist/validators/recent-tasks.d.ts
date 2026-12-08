import { z } from "zod";
export declare const recordRecentTaskSchema: z.ZodObject<{
    issueId: z.ZodString;
    touch: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strip>;
export declare const importRecentTasksSchema: z.ZodObject<{
    entries: z.ZodArray<z.ZodObject<{
        issueId: z.ZodString;
        recordedAt: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type RecordRecentTask = z.input<typeof recordRecentTaskSchema>;
export type ImportRecentTasks = z.infer<typeof importRecentTasksSchema>;
//# sourceMappingURL=recent-tasks.d.ts.map