import { z } from "zod";
import { SCHEMA_NAME_REGEX, SCHEMA_REF_REGEX, parseSchemaRef, type ParsedSchemaRef } from "./pure.js";
export { SCHEMA_NAME_REGEX, SCHEMA_REF_REGEX, parseSchemaRef, type ParsedSchemaRef, };
export type JsonSchemaType = "string" | "number" | "integer" | "boolean" | "object" | "array" | "null";
export interface JsonSchemaObject {
    type?: JsonSchemaType | JsonSchemaType[];
    required?: string[];
    properties?: Record<string, JsonSchemaObject>;
    additionalProperties?: boolean | JsonSchemaObject;
    enum?: unknown[];
    items?: JsonSchemaObject | JsonSchemaObject[];
    minLength?: number;
    maxLength?: number;
    minimum?: number;
    maximum?: number;
    pattern?: string;
    description?: string;
    [key: string]: unknown;
}
export interface JsonSchemaValidationResult {
    valid: boolean;
    errors: string[];
}
export declare function assertSafeRegexPattern(pattern: string): void;
export declare function validateAgainstJsonSchema(schema: Record<string, unknown>, data: unknown): JsonSchemaValidationResult;
export declare function canonicalizeJsonSchema(schema: Record<string, unknown>): string;
export declare const schemaBlockSchema: z.ZodObject<{
    schema: z.ZodString;
    version: z.ZodNumber;
    data: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strict>;
export type SchemaBlock = z.infer<typeof schemaBlockSchema>;
export interface CompanySchemaView {
    id: string;
    companyId: string | null;
    name: string;
    version: number;
    ref: string;
    description: string | null;
    jsonSchema: JsonSchemaObject;
    builtIn: boolean;
    createdAt: string;
}
export declare const createCompanySchemaInputSchema: z.ZodObject<{
    ref: z.ZodOptional<z.ZodString>;
    name: z.ZodOptional<z.ZodString>;
    version: z.ZodOptional<z.ZodNumber>;
    description: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    jsonSchema: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strict>;
export type CreateCompanySchemaInput = z.infer<typeof createCompanySchemaInputSchema>;
export declare const BUILT_IN_COMPANY_SCHEMAS: ReadonlyArray<{
    name: string;
    version: number;
    ref: string;
    description: string;
    jsonSchema: JsonSchemaObject;
}>;
//# sourceMappingURL=schemas.d.ts.map