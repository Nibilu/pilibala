import { describe, expect, test } from "vitest";

import { validateHermesAdapterConfig } from "./model-pair.js";

const nvidiaCatalog = {
  provider: "nvidia",
  models: ["deepseek-ai/deepseek-v4.1-flash", "z-ai/glm-5.3-flash"],
  discovered: true,
};

function depsWith(overrides: {
  entries?: Array<{ name: string }>;
  models?: { provider: string; models: string[]; discovered: boolean; reason?: string };
}) {
  return {
    listProviders: async () => overrides.entries ?? [{ name: "nvidia" }, { name: "proxy-router" }],
    listProviderModels: async (provider: string) =>
      overrides.models ?? { ...nvidiaCatalog, provider },
  };
}

describe("validateHermesAdapterConfig (provider↔model live pair guard)", () => {
  test("accepts a pair the live catalog serves", async () => {
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidia", model: "deepseek-ai/deepseek-v4.1-flash" },
        depsWith({}),
      ),
    ).resolves.toBeUndefined();
  });

  // AMB-326 T0 default-path invariant: with no provider, only the host's own
  // default model can resolve (Hermes keeps a slash-form id whole and falls
  // back to its current provider). Anything else is an orphan and must be
  // rejected at the write boundary instead of mis-routing at run time.
  test("rejects an orphan model saved without a provider", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "minimaxai/minimax-m3.1-flash" },
        {
          ...depsWith({}),
          detectModel: async () => ({ model: "deepseek-ai/deepseek-v4.1-flash" }),
        },
      ),
    ).rejects.toThrow(/without a provider.*host default model "deepseek-ai\/deepseek-v4.1-flash"/s);
  });

  test("keeps the host-default model allowed without a provider", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "deepseek-ai/deepseek-v4.1-flash" },
        {
          ...depsWith({}),
          detectModel: async () => ({ model: "deepseek-ai/deepseek-v4.1-flash" }),
        },
      ),
    ).resolves.toBeUndefined();
  });

  test("degrades open when the host model cannot be detected", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "minimaxai/minimax-m3.1-flash" },
        {
          ...depsWith({}),
          detectModel: async () => null,
        },
      ),
    ).resolves.toBeUndefined();
  });

  test("rejects a model the provider's live catalog does not serve", async () => {
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidia", model: "deepseek-ai/deepseek-coder-6.7b-instruct" },
        depsWith({}),
      ),
    ).rejects.toThrow(/not served by provider "nvidia".*live catalog/);
  });

  test("rejects a provider the registry positively does not know", async () => {
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidai", model: "deepseek-ai/deepseek-v4.1-flash" },
        depsWith({}),
      ),
    ).rejects.toThrow(/Unknown model provider "nvidai"/);
  });

  test("degrades open when discovery cannot verify (no credential / timeout / http error)", async () => {
    for (const reason of ["no_credential", "timeout", "http_429", "endpoint_unreachable", "empty_catalog"]) {
      await expect(
        validateHermesAdapterConfig(
          { provider: "nvidia", model: "deepseek-ai/deepseek-v4.1-flash" },
          depsWith({ models: { provider: "nvidia", models: [], discovered: false, reason } }),
        ),
      ).resolves.toBeUndefined();
    }
  });

  test("degrades open when the provider registry itself failed to read (empty entries + failed discovery)", async () => {
    // Both truth sources unavailable → nothing positive to reject on.
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidia", model: "anything" },
        depsWith({ entries: [], models: { provider: "nvidia", models: [], discovered: false, reason: "endpoint_unreachable" } }),
      ),
    ).resolves.toBeUndefined();
    // But a live catalog is positive evidence even with a broken registry.
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidia", model: "anything" },
        depsWith({ entries: [] }),
      ),
    ).rejects.toThrow(/not served by provider "nvidia"/);
  });

  test("model-only / provider-only / auto configs are not a pair — no-op (host-default path stays legal)", async () => {
    const deps = {
      ...depsWith({}),
      // AMB-326 T0: the orphan guard needs the host's detected default. With
      // it injected, the host-default path stays legal and other model-only
      // configs are rejected instead of mis-routing at run time.
      detectModel: async () => ({ model: "deepseek-ai/deepseek-v4.1-flash" }),
    };
    for (const config of [
      { model: "deepseek-ai/deepseek-v4.1-flash" },
      { provider: "nvidia" },
      { provider: "auto", model: "anything" },
      {},
    ]) {
      await expect(validateHermesAdapterConfig(config, deps)).resolves.toBeUndefined();
    }
    // A model-only config that is NOT the host default is an orphan now.
    await expect(
      validateHermesAdapterConfig({ model: "z-ai/glm-5.3-flash" }, deps),
    ).rejects.toThrow(/without a provider/);
  });
});

describe("validateHermesAdapterConfig grandfathering (AMB-392)", () => {
  // The exact AMB-392 pair: an agent whose stored config predates the guard
  // holds a model without a provider. Toggling a runtime/harness option keeps
  // that pair, so the write must pass instead of re-blocking an unchanged pair.
  test("grandfathers an unchanged model-only pair that predates the guard", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "minimaxai/minimax-m3.1-flash" },
        {
          ...depsWith({}),
          detectModel: async () => ({ model: "z-ai/glm-5.3-flash" }),
          priorConfig: { model: "minimaxai/minimax-m3.1-flash" },
        },
      ),
    ).resolves.toBeUndefined();
  });

  test("still rejects a NEW model-only pair on the create path (no prior config)", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "minimaxai/minimax-m3.1-flash" },
        {
          ...depsWith({}),
          detectModel: async () => ({ model: "z-ai/glm-5.3-flash" }),
        },
      ),
    ).rejects.toThrow(/without a provider/);
  });

  test("re-validates when the model side of the pair changes", async () => {
    const deps = {
      ...depsWith({}),
      detectModel: async () => ({ model: "z-ai/glm-5.3-flash" }),
      priorConfig: { model: "minimaxai/minimax-m3.1-flash" },
    };
    await expect(
      validateHermesAdapterConfig({ model: "01-ai/yi-large" }, deps),
    ).rejects.toThrow(/without a provider/);
  });

  test("grandfathers an unchanged explicit pair without consulting the live catalog, re-validates a changed one", async () => {
    const deps = {
      ...depsWith({ models: { provider: "nvidia", models: [], discovered: true } }),
      priorConfig: { provider: "nvidia", model: "deepseek-ai/deepseek-v4.1-flash" },
    };
    // Unchanged pair: grandfathered — the empty discovered catalog would
    // otherwise reject it even though nothing about the pair changed.
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidia", model: "deepseek-ai/deepseek-v4.1-flash" },
        deps,
      ),
    ).resolves.toBeUndefined();
    // Changed model: the guard rejects on the same catalog.
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidia", model: "deepseek-ai/deepseek-v4.1-x" },
        deps,
      ),
    ).rejects.toThrow(/not served by provider "nvidia"/);
  });

  test("treats a legacy auto prior provider as the empty selection", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "minimaxai/minimax-m3.1-flash" },
        {
          ...depsWith({}),
          detectModel: async () => ({ model: "z-ai/glm-5.3-flash" }),
          priorConfig: { provider: "auto", model: "minimaxai/minimax-m3.1-flash" },
        },
      ),
    ).resolves.toBeUndefined();
  });
});

describe("validateHermesAdapterConfig managed AI binding (connection-owned provider)", () => {
  // Under a managed binding the server strips the provider before the guard
  // (the connection projection owns it at run time) and validates the binding
  // side itself. The native rules judge the HOST Hermes routing and would
  // misjudge every connection-scoped model as an orphan — blocking exactly
  // the connection switches and model updates the binding flow exists for.
  test("skips the orphan-model rule when a managed binding owns the provider", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "glm-5.3-flash" },
        {
          ...depsWith({}),
          detectModel: async () => ({ model: "z-ai/glm-5.3-flash" }),
          managedAiBinding: true,
        },
      ),
    ).resolves.toBeUndefined();
  });

  test("skips the native live-catalog pair rule when a managed binding owns the provider", async () => {
    await expect(
      validateHermesAdapterConfig(
        { provider: "nvidia", model: "not-in-any-catalog" },
        { ...depsWith({}), managedAiBinding: true },
      ),
    ).resolves.toBeUndefined();
  });

  test("keeps the native rules when no managed binding is present", async () => {
    await expect(
      validateHermesAdapterConfig(
        { model: "glm-5.3-flash" },
        {
          ...depsWith({}),
          detectModel: async () => ({ model: "z-ai/glm-5.3-flash" }),
          managedAiBinding: false,
        },
      ),
    ).rejects.toThrow(/without a provider/);
  });
});
