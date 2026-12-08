export declare const LINKEDIN_CONNECTOR_PROFILE_ID: "linkedin.share";
export type LinkedInConnectorProfileId = typeof LINKEDIN_CONNECTOR_PROFILE_ID;
export declare const LINKEDIN_API_URL = "https://api.linkedin.com";
export declare const LINKEDIN_AUTHORIZATION_URL = "https://www.linkedin.com/oauth/v2/authorization";
export declare const LINKEDIN_TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";
export declare const LINKEDIN_CONNECTOR_SCOPES: readonly ["openid", "profile", "email", "w_member_social"];
export declare function isLinkedInConnectorProfileId(value: string): value is LinkedInConnectorProfileId;
//# sourceMappingURL=linkedin-connectors.d.ts.map