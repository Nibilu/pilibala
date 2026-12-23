import { describe, expect, it } from "vitest";
import { CONNECTABLE_APP_SLUGS, APP_STORE_DEFINITIONS, getConnectableAppDefinition, } from "./app-definitions.js";
import { connectionSetupStateForMethod, connectionSetupVerbForMethod, } from "./connection-setup-state.js";
import { connectionAgentInstructionsSchema, connectionInstructionContext, connectionInstructionTemplateSchema, CONNECTION_INSTRUCTIONS_MAX_LENGTH, defaultConnectionAgentInstructions, } from "./connection-instructions.js";
/** AMB-505 S2 — the self-hosted open-connector broker enters the Apps directory. */
describe("open-connector app definition", () => {
    const app = getConnectableAppDefinition("open-connector");
    it("is registered as a store-visible connectable app", () => {
        expect(app).toBeTruthy();
        expect(CONNECTABLE_APP_SLUGS.has("open-connector")).toBe(true);
        expect(APP_STORE_DEFINITIONS.some((entry) => entry.slug === "open-connector")).toBe(true);
    });
    it("ships light and dark artwork matching the brand manifest asset paths", () => {
        expect(app?.branding.logoUrl).toBe("/brands/apps/open-connector.svg");
        expect(app?.branding.darkLogoUrl).toBe("/brands/apps/open-connector-dark.svg");
    });
    it("connects over MCP with a vault-held bearer runtime token", () => {
        const method = app?.methods.find((candidate) => candidate.key === "mcp");
        expect(method?.transport).toBe("mcp_remote");
        expect(method?.auth).toBe("api_key");
        expect(method?.defaults?.serverUrl).toBe("https://connector.pilibala.in/mcp");
        // AMB-508 S5a — auto-enrollment may override the server URL per connection
        // (dev instances point at the dev broker); any override must still match
        // the app's urlPatterns, which is enforced at connect time.
        expect(method?.allowConfiguredUrl).toBe(true);
        expect(method?.keyPlacement).toEqual({
            location: "header",
            name: "Authorization",
            prefix: "Bearer ",
        });
        const credential = method?.credentialFields?.[0];
        expect(credential?.key).toBe("authorization");
        expect(credential?.secret).toBe(true);
    });
    it("lands in the paste setup state with an Add key verb", () => {
        const method = app?.methods.find((candidate) => candidate.key === "mcp") ?? null;
        expect(connectionSetupStateForMethod(method)).toBe("paste");
        expect(connectionSetupVerbForMethod(method)).toBe("Add key");
    });
    it("recognizes only the HTTPS broker deployments in urlPatterns", () => {
        // Curated api_key methods pin the endpoint (defaults.serverUrl) and reject
        // provider links; loopback/HTTP brokers connect via the generic MCP path.
        expect(app?.urlPatterns).toContain("https://connector.pilibala.in/*");
        // AMB-509 — the dev broker's real public origin; auto-enrollment overrides
        // the server URL with it (PILIBALA_CONNECTOR_BROKER_MCP_URL), so it must
        // be an accepted host. AMB-510 replaced the publicly unresolvable
        // connector.clip.nibilu.in entry with this domain.
        expect(app?.urlPatterns).toContain("https://connector-clip.nibilu.in/*");
        expect(app?.urlPatterns).not.toContain("https://connector.clip.nibilu.in/*");
        expect(app?.urlPatterns.every((pattern) => pattern.startsWith("https://"))).toBe(true);
    });
    // AMB-510 S5c — every broker connection starts with agent-visible instructions.
    it("ships a valid default agentInstructions template", () => {
        const template = app?.agentInstructions;
        expect(connectionInstructionTemplateSchema.safeParse(template).success).toBe(true);
        expect(template?.id).toBe("open-connector.broker");
        expect(template.text.length).toBeLessThanOrEqual(CONNECTION_INSTRUCTIONS_MAX_LENGTH);
        const defaults = defaultConnectionAgentInstructions(template);
        expect(connectionAgentInstructionsSchema.safeParse(defaults).success).toBe(true);
        expect(defaults?.enabled).toBe(true);
    });
    it("teaches the five-tool workflow and the not-connected handoff", () => {
        const text = app?.agentInstructions?.text ?? "";
        for (const tool of ["list_apps", "list_connections", "search_actions", "get_action_guide", "execute_action"]) {
            expect(text).toContain(tool);
        }
        // Discovery → guide → execute, in that order in the text.
        expect(text.indexOf("search_actions")).toBeLessThan(text.indexOf("get_action_guide"));
        expect(text.indexOf("get_action_guide")).toBeLessThan(text.indexOf("execute_action"));
        expect(text).toContain("connectionName");
        // "Service not connected": hand the person to the Apps directory; the agent
        // never collects credentials itself.
        expect(text).toContain("Apps directory");
        expect(text).toContain("never ask for API keys, tokens, or passwords");
        expect(text).toContain("never request credentials on the user's behalf");
    });
    it("composes an instruction context without required tenant fields", () => {
        // The server composes instructions only when this context resolves; the
        // broker method has no tenant/extension fields, so it must not be null.
        const context = connectionInstructionContext(app, { connectionMethodKey: "mcp", methodConfig: {} });
        expect(context).toEqual({});
    });
});
//# sourceMappingURL=open-connector-app-definition.test.js.map