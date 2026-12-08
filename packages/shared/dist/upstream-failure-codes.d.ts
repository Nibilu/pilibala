/**
 * Structured error codes emitted with HTTP 502 when a remote MCP server, OAuth
 * authorization server, or remote HTTP target fails — rather than Pilibala
 * itself being unavailable.
 *
 * Shared between the server failure sanitizer and the UI error classifier so
 * both layers agree on which structured 502 responses are upstream failures
 * versus Pilibala outages, and which of those failures are retryable.
 */
export declare const UPSTREAM_MCP_OAUTH_FAILURE_CODES: readonly ["mcp_remote_http_error", "mcp_catalog_error", "mcp_catalog_invalid", "mcp_catalog_pagination", "mcp_skills_list_invalid", "oauth_dynamic_client_registration_failed", "oauth_dcr_response_invalid", "oauth_metadata_failed", "oauth_redirect_rejected", "oauth_redirect_limit", "oauth_token_exchange_failed", "oauth_access_token_missing"];
export type UpstreamMcpOAuthFailureCode = (typeof UPSTREAM_MCP_OAUTH_FAILURE_CODES)[number];
export declare const UPSTREAM_REMOTE_HTTP_FAILURE_CODES: readonly ["remote_http_dns_failed", "remote_http_connect_failed", "remote_http_response_timeout"];
export type UpstreamRemoteHttpFailureCode = (typeof UPSTREAM_REMOTE_HTTP_FAILURE_CODES)[number];
export declare const UPSTREAM_BAD_GATEWAY_FAILURE_CODES: ReadonlySet<string>;
export declare const NON_RETRYABLE_UPSTREAM_BAD_GATEWAY_CODES: ReadonlySet<string>;
export declare const RETRYABLE_OAUTH_PROVIDER_ERRORS: ReadonlySet<string>;
export declare const TRANSIENT_UPSTREAM_HTTP_STATUSES: ReadonlySet<number>;
export interface UpstreamFailureRetryContext {
    providerError?: string | null;
    status?: number | null;
}
export declare function isUpstreamBadGatewayFailureCode(code: string | null | undefined): boolean;
export declare function isTransientUpstreamHttpStatus(status: number | null | undefined): boolean;
/**
 * Decide whether a structured upstream HTTP 502 failure is likely transient (so
 * retrying the same request later can succeed) versus a configuration, policy,
 * or protocol rejection that requires changing inputs or provider settings.
 */
export declare function isRetryableUpstreamFailure(codeOrCodes: string | readonly string[], context?: UpstreamFailureRetryContext): boolean;
//# sourceMappingURL=upstream-failure-codes.d.ts.map