import type { AppDefinition, ConnectionMethodDef } from "./types/app-definition.js";
export declare function isCloudOnlyConnectionMethod(method: ConnectionMethodDef): boolean;
export declare function appDefinitionForDeployment(app: AppDefinition, deployment: {
    cloudHosted: boolean;
}): AppDefinition;
export declare const GOOGLE_SIGN_IN_CLOUD_ONLY_MESSAGE = "Connecting Google through Pilibala works only on Pilibala Cloud. On your own Pilibala server, connect Google with your own Google OAuth client.";
//# sourceMappingURL=google-sign-in-deployment.d.ts.map