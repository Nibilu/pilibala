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
export declare const OPEN_CONNECTOR_SERVICE_PATTERN: RegExp;
export declare const openConnectorServiceParam: z.ZodString;
/** A broker credential field as returned by `GET /v1/providers/:service/setup`. */
export interface OpenConnectorCredentialField {
    key: string;
    label: string;
    inputType?: string;
    required?: boolean;
    secret?: boolean;
    placeholder?: string;
    description?: string;
}
export type OpenConnectorAuthSetup = {
    type: "no_auth";
} | {
    type: "api_key";
    fields: OpenConnectorCredentialField[];
} | {
    type: "custom_credential";
    label?: string;
    description?: string;
    fields: OpenConnectorCredentialField[];
} | {
    type: "oauth2";
    clientFields: {
        key: string;
        label: string;
        inputType?: string;
        required?: boolean;
        secret?: boolean;
    }[];
    scopes: string[];
    supportsScopeSelection: boolean;
    requiredScopes?: string[];
    authorizationOptions?: {
        id: string;
        label?: string;
        description?: string;
        required: boolean;
        defaultSelected: boolean;
    }[];
};
export interface OpenConnectorOAuthClientSetup {
    configured: boolean;
    customClientAvailable: boolean;
    expectedRedirectUri: string;
    missingFields: string[];
}
/** passthrough of the broker's `RuntimeProviderSetup` (metadata only, never credentials). */
export interface OpenConnectorProviderSetup {
    service: string;
    auth: OpenConnectorAuthSetup[];
    oauthClient?: OpenConnectorOAuthClientSetup;
}
export interface OpenConnectorOAuthStart {
    authorizationUrl: string;
    stateHandle?: string;
    connectionRequestId: string;
    status: string;
    expiresAt: string;
}
export interface OpenConnectorConnectionRequest {
    connectionRequestId: string;
    service: string;
    status: "initiated" | "connected" | "failed" | "expired";
    appId: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    expiresAt: string;
    createdAt: number;
    updatedAt: number;
}
/** Metadata summary of a connection stored on the broker (bound service account). */
export interface OpenConnectorManagedConnection {
    id?: string;
    service?: string;
    connectionName?: string;
    status?: string;
    createdAt?: string;
    /** Pilibala user who bound this account through Pilibala, recorded at connect time.
     *  Absent/null for accounts bound outside Pilibala or before attribution existed
     *  (treated as company connections: only admins may disconnect them). */
    boundByUserId?: string | null;
    /** AMB-561: broker-side visibility inside the company scope. `private` accounts are
     *  visible only to `ownerSubjectId` (`user:<userId>`); `scope` accounts to every member. */
    visibility?: "scope" | "private";
    ownerSubjectId?: string;
    [key: string]: unknown;
}
/** Company-level resolver for the auto-enrolled broker gateway (S5a) or its manual predecessor. */
export interface OpenConnectorBrokerRef {
    connectionId: string;
    name: string;
    status: string;
    enabled: boolean;
    url: string;
}
export declare const openConnectorOAuthStartSchema: z.ZodObject<{
    authorizationOptionIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strict>;
export type OpenConnectorOAuthStartInput = z.infer<typeof openConnectorOAuthStartSchema>;
export declare const openConnectorApiKeySchema: z.ZodObject<{
    apiKey: z.ZodString;
    extra: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    comment: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type OpenConnectorApiKeyInput = z.infer<typeof openConnectorApiKeySchema>;
export declare const openConnectorCustomCredentialSchema: z.ZodObject<{
    values: z.ZodRecord<z.ZodString, z.ZodString>;
    comment: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type OpenConnectorCustomCredentialInput = z.infer<typeof openConnectorCustomCredentialSchema>;
export declare const openConnectorPairingStatusSchema: z.ZodObject<{
    verifyCode: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type OpenConnectorPairingStatusInput = z.infer<typeof openConnectorPairingStatusSchema>;
/** Server-reported WeChat iLink pairing state; the paired bot token stays on the server. */
export interface OpenConnectorPairingState {
    status: "wait" | "scanned" | "need_verifycode" | "expired" | "blocked" | "already_paired" | "confirmed" | "error";
    pairingId: string;
    /** QR content to render (`liteapp.weixin.qq.com/q/...`); absent once the pairing left `wait`. */
    qrContent?: string;
    message?: string;
    /** Non-secret identity returned on confirmation, for display. */
    accountId?: string;
}
export declare const OPEN_CONNECTOR_BROKER_MISSING = "open_connector_broker_missing";
export declare const OPEN_CONNECTOR_BROKER_TOKEN_MISSING = "open_connector_broker_token_missing";
/**
 * Service ownership marking (G2): who may see and use a broker service's
 * bindings. `per_user` (default) = only the binder; `shared` = the whole
 * company; `everyone` = the company plus newly provisioned agents by default.
 * The marking lives on the broker gateway connection's config; it does not
 * move any broker-side connection (scopes are fixed — see the R2 migration
 * wording: switching to `per_user` asks members to re-connect, not transfer).
 */
export declare const OPEN_CONNECTOR_SERVICE_OWNERSHIPS: readonly ["per_user", "shared", "everyone"];
export type OpenConnectorServiceOwnership = (typeof OPEN_CONNECTOR_SERVICE_OWNERSHIPS)[number];
export declare const openConnectorServiceOwnershipSchema: z.ZodEnum<{
    everyone: "everyone";
    per_user: "per_user";
    shared: "shared";
}>;
export declare const openConnectorServiceOwnershipBodySchema: z.ZodObject<{
    ownership: z.ZodEnum<{
        everyone: "everyone";
        per_user: "per_user";
        shared: "shared";
    }>;
}, z.core.$strict>;
export type OpenConnectorServiceOwnershipBody = z.infer<typeof openConnectorServiceOwnershipBodySchema>;
/** Per-service ownership map stored on the broker gateway connection config (absent service = `per_user`). */
export type OpenConnectorServiceOwnershipMap = Partial<Record<string, OpenConnectorServiceOwnership>>;
export declare const OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT: OpenConnectorServiceOwnership;
//# sourceMappingURL=open-connector-setup.d.ts.map