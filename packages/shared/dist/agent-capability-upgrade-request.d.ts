import { z } from "zod";
/** Persistence contract; admission metadata is independent of ordinary issue status. */
export declare const agentCapabilityUpgradeRequestSchema: z.ZodObject<{
    id: z.ZodString;
    companyId: z.ZodString;
    observationId: z.ZodString;
    issueId: z.ZodString;
    selectedAgentId: z.ZodString;
    idempotencyKey: z.ZodString;
    diff: z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            added: "added";
            changed: "changed";
            removed: "removed";
            unchanged: "unchanged";
        }>;
        scope: z.ZodEnum<{
            endpoint: "endpoint";
            operation: "operation";
            protocol: "protocol";
            revision: "revision";
        }>;
        key: z.ZodString;
        before: z.ZodOptional<z.ZodUnknown>;
        after: z.ZodOptional<z.ZodUnknown>;
        remediation: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    requestedByUserId: z.ZodNullable<z.ZodString>;
    requestedByAgentId: z.ZodNullable<z.ZodString>;
    createdAt: z.ZodString;
    admissionState: z.ZodEnum<{
        admitted: "admitted";
        awaiting_user_confirmation: "awaiting_user_confirmation";
    }>;
    confirmedAt: z.ZodNullable<z.ZodString>;
    confirmedByUserId: z.ZodNullable<z.ZodString>;
}, z.core.$strict>;
export type AgentCapabilityUpgradeRequest = z.infer<typeof agentCapabilityUpgradeRequestSchema>;
/** Same observation always identifies the same request within its company. */
export declare function capabilityUpgradeRequestKey(observationId: string): string;
//# sourceMappingURL=agent-capability-upgrade-request.d.ts.map