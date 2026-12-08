const GITHUB_INSTALLATION_MANAGEMENT_PATH = /^\/(?:settings|organizations\/[A-Za-z0-9-]+?\/settings)\/installations\/[1-9][0-9]*$/;
const GITHUB_APP_INSTALL_PATH = /^\/apps\/[a-z0-9-]+\/installations\/new$/;
function safeGitHubPathUrl(value, pattern) {
    if (typeof value !== "string" || !value.trim())
        return undefined;
    try {
        const url = new URL(value);
        if (url.origin !== "https://github.com" ||
            url.username ||
            url.password ||
            url.search ||
            url.hash ||
            !pattern.test(url.pathname)) {
            return undefined;
        }
        return url.toString();
    }
    catch {
        return undefined;
    }
}
export function safeGitHubInstallationManagementUrl(value) {
    return safeGitHubPathUrl(value, GITHUB_INSTALLATION_MANAGEMENT_PATH);
}
export function safeGitHubAppInstallUrl(value) {
    return safeGitHubPathUrl(value, GITHUB_APP_INSTALL_PATH);
}
export function safeGitHubAppUrl(value) {
    return (safeGitHubInstallationManagementUrl(value) ?? safeGitHubAppInstallUrl(value));
}
//# sourceMappingURL=github-app-setup.js.map