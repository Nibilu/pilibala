import { isGoogleWorkspaceConnectorProfileId } from "./google-workspace-connectors.js";
export function isCloudOnlyConnectionMethod(method) {
    return (method.oauthStrategy === "pilibala_cloud_connector" || method.oauthStrategy === "pilibala_id_connector")
        && isGoogleWorkspaceConnectorProfileId(method.connectorProfile ?? "");
}
export function appDefinitionForDeployment(app, deployment) {
    if (deployment.cloudHosted || !app.methods.some(isCloudOnlyConnectionMethod))
        return app;
    return { ...app, methods: app.methods.filter((method) => !isCloudOnlyConnectionMethod(method)) };
}
export const GOOGLE_SIGN_IN_CLOUD_ONLY_MESSAGE = "Connecting Google through Pilibala works only on Pilibala Cloud. On your own Pilibala server, connect Google with your own Google OAuth client.";
//# sourceMappingURL=google-sign-in-deployment.js.map