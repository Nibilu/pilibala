import { z } from "zod";
import { ISSUE_PRIORITIES } from "../constants.js";
import { schemaBlockSchema } from "./schemas.js";
export declare const planTaskNeedSchema: z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
    key: z.ZodString;
}, z.core.$strict>]>;
export declare const PlanTaskInputSchema: z.ZodObject<{
    key: z.ZodOptional<z.ZodString>;
    title: z.ZodOptional<z.ZodString>;
    text: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    projectId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    priority: z.ZodOptional<z.ZodEnum<{
        critical: "critical";
        high: "high";
        low: "low";
        medium: "medium";
    }>>;
    labels: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    tagLabels: z.ZodOptional<z.ZodArray<z.ZodString>>;
    needs: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        key: z.ZodString;
    }, z.core.$strict>]>>>;
    for: z.ZodOptional<z.ZodString>;
    assigneeAgentId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    resultSchema: z.ZodOptional<z.ZodString>;
    board: z.ZodOptional<z.ZodBoolean>;
    blocks: z.ZodOptional<z.ZodArray<z.ZodObject<{
        schema: z.ZodString;
        version: z.ZodNumber;
        data: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    }, z.core.$strict>>>;
}, z.core.$strict>;
export type PlanTaskInput = z.input<typeof PlanTaskInputSchema>;
export declare const BatchCreateIssuesSchema: z.ZodObject<{
    channel: z.ZodOptional<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>;
    projectId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    board: z.ZodOptional<z.ZodBoolean>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
    tasks: z.ZodArray<z.ZodObject<{
        key: z.ZodOptional<z.ZodString>;
        title: z.ZodOptional<z.ZodString>;
        text: z.ZodOptional<z.ZodString>;
        description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        projectId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        priority: z.ZodOptional<z.ZodEnum<{
            critical: "critical";
            high: "high";
            low: "low";
            medium: "medium";
        }>>;
        labels: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
        tagLabels: z.ZodOptional<z.ZodArray<z.ZodString>>;
        needs: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
            key: z.ZodString;
        }, z.core.$strict>]>>>;
        for: z.ZodOptional<z.ZodString>;
        assigneeAgentId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        resultSchema: z.ZodOptional<z.ZodString>;
        board: z.ZodOptional<z.ZodBoolean>;
        blocks: z.ZodOptional<z.ZodArray<z.ZodObject<{
            schema: z.ZodString;
            version: z.ZodNumber;
            data: z.ZodRecord<z.ZodString, z.ZodUnknown>;
        }, z.core.$strict>>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type BatchCreateIssuesInput = z.input<typeof BatchCreateIssuesSchema>;
export interface ResolvedPlanTask {
    index: number;
    key: string | null;
    title: string;
    description: string | null;
    projectId: string | null | undefined;
    priority: (typeof ISSUE_PRIORITIES)[number];
    labels: Record<string, string>;
    tagLabels: string[];
    localNeeds: string[];
    externalNeeds: string[];
    for?: string;
    assigneeAgentId?: string | null;
    resultSchema?: string;
    board?: boolean;
    blocks: z.infer<typeof schemaBlockSchema>[];
}
export type BatchPlanValidationErrorCode = "validation_error" | "duplicate_task_key" | "unknown_dependency_key" | "cyclic_dependencies";
export interface BatchPlanValidationError {
    ok: false;
    code: BatchPlanValidationErrorCode;
    message: string;
    duplicateKeys?: string[];
    unknownDependencies?: Array<{
        taskKey: string;
        dependency: string;
    }>;
    cycleKeys?: string[];
}
export interface BatchPlanValidationSuccess {
    ok: true;
    channel?: string;
    projectId?: string | null;
    board?: boolean;
    idempotencyKey?: string;
    tasks: ResolvedPlanTask[];
}
export type BatchPlanValidationResult = BatchPlanValidationSuccess | BatchPlanValidationError;
export declare function validateAndSortBatchPlan(rawInput: unknown): BatchPlanValidationResult;
//# sourceMappingURL=plans.d.ts.map