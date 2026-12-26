import { z } from "zod";
/**
 * Per-service authorization through the self-hosted OpenConnector broker.
 *
 * The broker REST API (`/v1/providers/:service/setup`, `/v1/connections/:service/connect*`,
 * `/v1/connection-requests/:id`) is proxied by the Pilibala server using the company
 * broker gateway connection's vault credential. Vendor secrets never reach the browser
 * except as masked form inputs the user typed themselves.
 */
/** Broker service slug, e.g. `github`, `qq_mail`, `wecom_bot`. */
export const OPEN_CONNECTOR_SERVICE_PATTERN = /^[a-z0-9_]{1,64}$/;
export const openConnectorServiceParam = z
    .string()
    .regex(OPEN_CONNECTOR_SERVICE_PATTERN, "Unknown broker service");
export const openConnectorOAuthStartSchema = z.object({
    /** Optional curated authorization options (scopes) to request; empty keeps the provider defaults. */
    authorizationOptionIds: z.array(z.string().min(1).max(200)).max(20).optional(),
}).strict();
export const openConnectorApiKeySchema = z.object({
    apiKey: z.string().min(1).max(8000),
    /** Remaining api_key fields (e.g. DingTalk signing secret), keyed by the setup field key. */
    extra: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/), z.string().max(8000)).optional(),
    comment: z.string().max(500).optional(),
}).strict();
export const openConnectorCustomCredentialSchema = z.object({
    values: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/), z.string().max(8000)),
    comment: z.string().max(500).optional(),
}).strict();
export const openConnectorPairingStatusSchema = z.object({
    verifyCode: z.string().trim().min(1).max(32).optional(),
}).strict();
export const OPEN_CONNECTOR_BROKER_MISSING = "open_connector_broker_missing";
export const OPEN_CONNECTOR_BROKER_TOKEN_MISSING = "open_connector_broker_token_missing";
/**
 * Service ownership marking (G2): who may see and use a broker service's
 * bindings. `per_user` (default) = only the binder; `shared` = the whole
 * company; `everyone` = the company plus newly provisioned agents by default.
 * The marking lives on the broker gateway connection's config; it does not
 * move any broker-side connection (scopes are fixed — see the R2 migration
 * wording: switching to `per_user` asks members to re-connect, not transfer).
 */
export const OPEN_CONNECTOR_SERVICE_OWNERSHIPS = ["per_user", "shared", "everyone"];
export const openConnectorServiceOwnershipSchema = z.enum(OPEN_CONNECTOR_SERVICE_OWNERSHIPS);
export const openConnectorServiceOwnershipBodySchema = z.object({ ownership: openConnectorServiceOwnershipSchema }).strict();
export const OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT = "per_user";
//# sourceMappingURL=open-connector-setup.js.map