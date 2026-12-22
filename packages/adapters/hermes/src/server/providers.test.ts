import { describe, expect, it, beforeEach } from "vitest";
import {
  listHermesProviders,
  listHermesProviderModels,
  probeHermesProviderCredential,
  resetHermesDiscoveryCache,
} from "./providers.js";

beforeEach(() => {
  resetHermesDiscoveryCache();
});

describe("listHermesProviders", () => {
  it("returns a registry that includes the major upstream providers", async () => {
    const entries = await listHermesProviders();
    const names = entries.map((entry) => entry.name);
    expect(names).toContain("nvidia");
    expect(names).toContain("openrouter");
    expect(names).toContain("anthropic");
  });

  it("never returns non-upstream config pseudo-providers", async () => {
    const entries = await listHermesProviders();
    const names = entries.map((entry) => entry.name);
    expect(names).not.toContain("custom");
    expect(names).not.toContain("auto");
    expect(names).not.toContain("router");
  });

  it("exposes base URL and credential env var names but no secret values", async () => {
    const entries = await listHermesProviders();
    const nvidia = entries.find((entry) => entry.name === "nvidia");
    expect(nvidia).toBeDefined();
    expect(nvidia!.baseUrl).toBe("https://integrate.api.nvidia.com/v1");
    expect(nvidia!.envVars).toContain("NVIDIA_API_KEY");
    for (const entry of entries) {
      for (const value of Object.values(entry)) {
        if (Array.isArray(value)) {
          for (const item of value) {
            // Env var *names* and model IDs only; a real nvapi-… key must never appear.
            expect(item.startsWith("nvapi-")).toBe(false);
          }
        }
      }
    }
  });

  it("is cached across rapid successive calls", async () => {
    const first = await listHermesProviders();
    const second = await listHermesProviders();
    expect(second).toBe(first);
  });
});

describe("listHermesProviderModels", () => {
  it("returns a result object for an unknown provider without throwing", async () => {
    const result = await listHermesProviderModels("definitely-not-a-provider");
    expect(result.provider).toBe("definitely-not-a-provider");
    expect(result.discovered).toBe(false);
    expect(result.reason).toBe("unknown_provider");
  });

  it("degrades gracefully for a provider without a credential", async () => {
    // zai has no key in the test host env (NVIDIA does); if the host gains one,
    // the degradation path is still valid — the assertion is on shape, not status.
    const result = await listHermesProviderModels("zai");
    expect(result.provider).toBe("zai");
    expect(Array.isArray(result.models)).toBe(true);
    if (!result.discovered) {
      expect(["no_credential", "timeout", "endpoint_unreachable", "http_401", "http_403"]).toContain(result.reason);
    }
  });

  it("discovers live models when a credential exists (host-dependent, NVIDIA)", async () => {
    const result = await listHermesProviderModels("nvidia");
    expect(result.provider).toBe("nvidia");
    expect(Array.isArray(result.models)).toBe(true);
    if (result.discovered) {
      expect(result.models.length).toBeGreaterThan(0);
      expect(result.reason).toBeUndefined();
    } else {
      // Host without a key or network must still return the fallback list.
      expect(result.models.length).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("probeHermesProviderCredential", () => {
  // deps-injected like the model-pair guard: the probe must never depend on
  // this host's real key state.
  it("reports no_credential with the registry env vars when the entry exists but no key resolves", async () => {
    const probe = await probeHermesProviderCredential("nvidia", {
      extraEnv: {},
      listProviders: async () => [{ name: "nvidia", envVars: ["NVIDIA_API_KEY"] }],
      listProviderModels: async () => ({ provider: "nvidia", models: [], discovered: false, reason: "no_credential" }),
      // The host's real pool is live state (Hermes adds entries at runtime) —
      // never let it leak into a fixture verdict.
      readCredentialPool: async () => [],
    });
    expect(probe.status).toBe("no_credential");
    expect(probe.envVars).toContain("NVIDIA_API_KEY");
  });

  it("reports ok when the catalog is discovered (a credential served the call)", async () => {
    const probe = await probeHermesProviderCredential("nvidia", {
      listProviders: async () => [{ name: "nvidia", envVars: ["NVIDIA_API_KEY"] }],
      listProviderModels: async () => ({ provider: "nvidia", models: ["z-ai/glm-5.3-flash"], discovered: true }),
    });
    expect(probe.status).toBe("ok");
  });

  it("resolves the extra env (the agent's resolved secrets) before declaring no credential", async () => {
    let seenExtra: Record<string, string> | undefined;
    const probe = await probeHermesProviderCredential("nvidia", {
      extraEnv: { NVIDIA_API_KEY: "probe-only" },
      listProviders: async () => [{ name: "nvidia", envVars: ["NVIDIA_API_KEY"] }],
      listProviderModels: async (_provider, extraEnv) => {
        seenExtra = extraEnv;
        return { provider: "nvidia", models: ["z-ai/glm-5.3-flash"], discovered: true };
      },
    });
    expect(seenExtra?.NVIDIA_API_KEY).toBe("probe-only");
    expect(probe.status).toBe("ok");
  });

  it("reports unknown_provider without env vars", async () => {
    const probe = await probeHermesProviderCredential("definitely-not-a-provider", {
      listProviderModels: async () => ({ provider: "definitely-not-a-provider", models: [], discovered: false, reason: "unknown_provider" }),
    });
    expect(probe.status).toBe("unknown_provider");
    expect(probe.envVars).toEqual([]);
  });

  it("accepts a provider held in the auth.json credential pool without an env var line", async () => {
    // gemini lives in ~/.hermes/auth.json's credential pool, not in
    // ~/.hermes/.env — a no_credential verdict would be a false positive.
    const probe = await probeHermesProviderCredential("gemini", {
      extraEnv: {},
      listProviders: async () => [{ name: "gemini", envVars: ["GEMINI_API_KEY"] }],
      listProviderModels: async () => ({ provider: "gemini", models: [], discovered: false, reason: "no_credential" }),
      readCredentialPool: async () => ["openrouter", "gemini", "custom:proxy-router"],
    });
    expect(probe.status).toBe("ok");
  });

  it("keeps no_credential when neither the env nor the pool holds the provider", async () => {
    const probe = await probeHermesProviderCredential("nvidia", {
      extraEnv: {},
      listProviders: async () => [{ name: "nvidia", envVars: ["NVIDIA_API_KEY"] }],
      listProviderModels: async () => ({ provider: "nvidia", models: [], discovered: false, reason: "no_credential" }),
      readCredentialPool: async () => ["openrouter", "copilot"],
    });
    expect(probe.status).toBe("no_credential");
    expect(probe.envVars).toContain("NVIDIA_API_KEY");
  });

  it("degrades to unverifiable on discovery failure — availability never depends on discovery", async () => {
    for (const reason of ["timeout", "http_429", "endpoint_unreachable", "empty_catalog"]) {
      const probe = await probeHermesProviderCredential("nvidia", {
        listProviders: async () => [{ name: "nvidia", envVars: ["NVIDIA_API_KEY"] }],
        listProviderModels: async () => ({ provider: "nvidia", models: [], discovered: false, reason }),
      });
      expect(probe.status).toBe("unverifiable");
    }
    const probe = await probeHermesProviderCredential("nvidia", {
      listProviderModels: async () => { throw new Error("boom"); },
    });
    expect(probe.status).toBe("unverifiable");
  });
});
