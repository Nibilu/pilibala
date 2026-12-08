import { z } from "zod";
import { ISSUE_SCOPES, type IssueScope } from "../constants.js";
export { ISSUE_SCOPES, type IssueScope };
export declare const AGENT_IDENTITY_POLICIES: readonly ["open_local_profiles", "delegated_profiles", "strict_agent_keys"];
export type AgentIdentityPolicy = (typeof AGENT_IDENTITY_POLICIES)[number];
export declare const agentIdentityPolicySchema: z.ZodEnum<{
    delegated_profiles: "delegated_profiles";
    open_local_profiles: "open_local_profiles";
    strict_agent_keys: "strict_agent_keys";
}>;
export declare const issueScopeSchema: z.ZodEnum<{
    agent: "agent";
    board: "board";
    channel: "channel";
    chat: "chat";
}>;
export declare const clientScopesSchema: z.ZodObject<{
    channels: z.ZodOptional<z.ZodArray<z.ZodString>>;
    actions: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$catchall<z.ZodUnknown>>;
export type ClientScopes = z.infer<typeof clientScopesSchema>;
export interface WhoAmIView {
    apiBase: string;
    companyId: string;
    companyPrefix: string;
    companyName: string;
    principalType: "local_trusted" | "user" | "agent";
    userId: string | null;
    agentId: string | null;
    agentName: string | null;
    actorProfile: string | null;
    agentIdentityPolicy: AgentIdentityPolicy;
    scopes: ClientScopes | null;
}
export interface CompanyResolutionView {
    id: string;
    name: string;
    issuePrefix: string;
    agentIdentityPolicy: AgentIdentityPolicy;
}
//# sourceMappingURL=identity.d.ts.map