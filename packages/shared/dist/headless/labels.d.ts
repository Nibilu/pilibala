import { z } from "zod";
export declare const KV_LABEL_KEY_REGEX: RegExp;
export declare const RESERVED_KV_LABEL_PREFIX = "pilibala.";
export declare const KV_LABEL_VALUE_MAX_BYTES = 256;
export declare function isReservedKvLabelKey(key: string): boolean;
export declare function isValidKvLabelKey(key: string): boolean;
export declare function isValidKvLabelValue(value: string): boolean;
export declare const kvLabelKeySchema: z.ZodString;
export declare const writableKvLabelKeySchema: z.ZodString;
export declare const kvLabelValueSchema: z.ZodString;
export declare const writableKvLabelsRecordSchema: z.ZodRecord<z.ZodString, z.ZodString>;
export declare const KvLabelMutationSchema: z.ZodObject<{
    set: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    unset: z.ZodOptional<z.ZodArray<z.ZodString>>;
    if: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNullable<z.ZodString>>>;
}, z.core.$strict>;
export type KvLabelMutation = z.infer<typeof KvLabelMutationSchema>;
export type LabelFilterExpr = {
    kind: "exists";
    key: string;
} | {
    kind: "equals";
    key: string;
    value: string;
} | {
    kind: "in";
    key: string;
    values: string[];
};
export declare function parseLabelFilterExpr(expr: string): LabelFilterExpr;
export declare function matchesLabelFilter(kvLabels: Record<string, string>, tagLabels: string[] | undefined, expr: string | LabelFilterExpr): boolean;
export type ApplyKvLabelMutationResult = {
    ok: true;
    labels: Record<string, string>;
} | {
    ok: false;
    error: "label_conflict";
    conflictingKeys: string[];
};
export declare function applyKvLabelMutation(current: Record<string, string>, rawMutation: KvLabelMutation): ApplyKvLabelMutationResult;
//# sourceMappingURL=labels.d.ts.map