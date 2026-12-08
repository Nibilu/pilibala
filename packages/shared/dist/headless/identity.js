import { z } from "zod";
import { ISSUE_SCOPES } from "../constants.js";
export { ISSUE_SCOPES };
export const AGENT_IDENTITY_POLICIES = [
    "open_local_profiles",
    "delegated_profiles",
    "strict_agent_keys",
];
export const agentIdentityPolicySchema = z.enum(AGENT_IDENTITY_POLICIES);
export const issueScopeSchema = z.enum(ISSUE_SCOPES);
export const clientScopesSchema = z
    .object({
    channels: z.array(z.string().min(1)).optional(),
    actions: z.array(z.string().min(1)).optional(),
})
    .catchall(z.unknown());
//# sourceMappingURL=identity.js.map