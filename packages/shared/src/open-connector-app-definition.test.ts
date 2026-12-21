import { describe, expect, it } from "vitest";
import {
  CONNECTABLE_APP_SLUGS,
  APP_STORE_DEFINITIONS,
  getConnectableAppDefinition,
} from "./app-definitions.js";
import {
  connectionSetupStateForMethod,
  connectionSetupVerbForMethod,
} from "./connection-setup-state.js";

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
    expect(app?.urlPatterns).toContain("https://connector.clip.nibilu.in/*");
    expect(app?.urlPatterns.every((pattern) => pattern.startsWith("https://"))).toBe(true);
  });
});
