import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, test } from "vitest";

import { parseModelFromConfig, resolveProvider } from "./detect-model.js";
import { testEnvironment } from "./test.js";

const providerEnvKeys = [
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "ZAI_API_KEY",
  "KIMI_API_KEY",
  "MINIMAX_API_KEY",
];

const previousEnv = {
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
  HOMEDRIVE: process.env.HOMEDRIVE,
  HOMEPATH: process.env.HOMEPATH,
  ...Object.fromEntries(providerEnvKeys.map((key) => [key, process.env[key]])),
};

afterEach(async () => {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

test("parseModelFromConfig tracks api_key presence without exposing the raw secret", () => {
  const parsed = parseModelFromConfig([
    "model:",
    "  default: oca/gpt-5.4",
    "  provider: custom",
    "  base_url: https://example.invalid/litellm",
    "  api_key: super-secret-value",
    "",
  ].join("\n"));

  expect(parsed).toBeTruthy();
  expect(parsed?.hasApiKey).toBe(true);
  expect(Object.hasOwn(parsed ?? {}, "apiKey")).toBe(false);
});

test("parseModelFromConfig tolerates a UTF-8 BOM before the model header", () => {
  const parsed = parseModelFromConfig("\uFEFFmodel:\n  default: oca/gpt-5.4\n  provider: nvidia\n");
  expect(parsed?.model).toBe("oca/gpt-5.4");
  expect(parsed?.provider).toBe("nvidia");
});

test("parseModelFromConfig ignores nested-map keys inside the model section", () => {
  // A nested provider entry's own base_url must not overwrite the
  // section-level routing values.
  const parsed = parseModelFromConfig([
    "model:",
    "  default: oca/gpt-5.4",
    "  provider: nvidia",
    "  base_url: https://integrate.api.nvidia.com/v1",
    "  providers:",
    "    openrouter:",
    "      base_url: https://should-not-win.example/v1",
    "      api_key: nested-secret",
    "",
  ].join("\n"));
  expect(parsed?.model).toBe("oca/gpt-5.4");
  expect(parsed?.provider).toBe("nvidia");
  expect(parsed?.baseUrl).toBe("https://integrate.api.nvidia.com/v1");
  expect(parsed?.hasApiKey).toBe(false);
});

test("resolveProvider defers to Hermes natively when no provider is explicit (config detection retired)", () => {
  // Pilibala no longer parses ~/.hermes/config.yaml as model truth: the
  // effective state lives in Hermes's session DB / auth.json, and a vendor
  // prefix does not identify a serving provider. No explicit provider → auto.
  expect(resolveProvider({
    explicitProvider: undefined,
    model: "oca/gpt-5.4",
  })).toEqual({
    provider: "auto",
    resolvedFrom: "auto",
  });
});

test("resolveProvider never infers a provider from the model-name prefix (retired heuristic)", () => {
  // Regression guard for the retired prefix inference: a bare model id must
  // not produce a --provider flag guessed from its vendor namespace.
  expect(resolveProvider({
    explicitProvider: undefined,
    model: "claude-sonnet-4",
  })).toEqual({
    provider: "auto",
    resolvedFrom: "auto",
  });
});
test("resolveProvider passes an explicit registry provider through instead of rerouting via model inference", () => {
  // "nvidia" is in the installed Hermes provider registry (the setup catalog)
  // but not in the CLI's built-in VALID_PROVIDERS list. The user's explicit
  // choice must reach `hermes --provider` unchanged.
  expect(resolveProvider({
    explicitProvider: "nvidia",
    model: "z-ai/glm-5.3-flash",
  })).toEqual({
    provider: "nvidia",
    resolvedFrom: "adapterConfigRegistry",
  });
  // Built-in names keep the original provenance marker.
  expect(resolveProvider({
    explicitProvider: "zai",
    model: "z-ai/glm-5.3-flash",
  })).toEqual({
    provider: "zai",
    resolvedFrom: "adapterConfig",
  });
});


async function withHermesHomeConfig(
  configLines: string[],
  fn: () => Promise<void>,
) {
  const tempHome = await mkdtemp(join(tmpdir(), "hermes-pilibala-adapter-"));
  const hermesDir = join(tempHome, ".hermes");
  const configPath = join(hermesDir, "config.yaml");

  await mkdir(hermesDir, { recursive: true });
  await writeFile(configPath, `${configLines.join("\n")}\n`, "utf8");
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  delete process.env.HOMEDRIVE;
  delete process.env.HOMEPATH;
  for (const key of providerEnvKeys) {
    delete process.env[key];
  }

  try {
    await fn();
  } finally {
    await rm(tempHome, { recursive: true, force: true });
  }
}

test("testEnvironment does not warn about missing API keys when Hermes config provides a supported provider api_key", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: openrouter/gpt-4.1-mini",
    "  provider: openrouter",
    "  api_key: test-secret",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "openrouter/gpt-4.1-mini",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(false);
    expect(result.status).toBe("pass");
  });
});

test("testEnvironment describes provider-omitted runtime config without inventing provider auto", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: oca/gpt-5.4",
    "  base_url: https://example.invalid/litellm",
    "  api_key: test-secret",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "oca/gpt-5.4",
      },
    });

    const apiKeyCheck = result.checks.find((check) => check.code === "hermes_api_key_in_config");
    expect(apiKeyCheck).toBeTruthy();
    expect(apiKeyCheck?.message).toMatch(/without an explicit provider/i);
    expect(apiKeyCheck?.message).not.toMatch(/provider "auto"/i);
  });
});

test("testEnvironment does not warn about missing API keys when Hermes config provides a custom provider base_url and api_key", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: oca/gpt-5.4",
    "  provider: custom",
    "  base_url: https://example.invalid/litellm",
    "  api_key: test-secret",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "oca/gpt-5.4",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(false);
    expect(result.status).toBe("pass");
  });
});

test("testEnvironment does not warn when Hermes config points the requested model at a local Ollama endpoint", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: http://localhost:11434",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "llama3.2",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(false);
    expect(codes).toContain("hermes_local_endpoint_no_api_key");
    expect(result.status).toBe("pass");
  });
});

test("testEnvironment treats an explicit IPv6 loopback [::1] inference endpoint as loopback without an API key", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: http://[::1]:11434/v1",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "llama3.2",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(false);
    expect(codes).toContain("hermes_local_endpoint_no_api_key");
    expect(result.status).toBe("pass");
  });
});

test("testEnvironment still warns for a remote endpoint even when the detected model matches the requested one", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: https://api.example.com/v1",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "llama3.2",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(true);
    expect(codes).not.toContain("hermes_local_endpoint_no_api_key");
  });
});

test("testEnvironment still warns when a loopback endpoint's model does not match the requested override", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: http://localhost:11434",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "gpt-4",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(true);
    expect(codes).not.toContain("hermes_local_endpoint_no_api_key");
  });
});

test("testEnvironment treats a private-network address as remote, not loopback", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: http://192.168.1.50:11434",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "llama3.2",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(true);
    expect(codes).not.toContain("hermes_local_endpoint_no_api_key");
  });
});

test("testEnvironment treats http://127.0.0.1:11434/v1 as loopback without an API key", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: http://127.0.0.1:11434/v1",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "llama3.2",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(false);
    expect(codes).toContain("hermes_local_endpoint_no_api_key");
    expect(result.status).toBe("pass");
  });
});

test("testEnvironment treats a deceptive hostname as remote, not loopback", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: http://notlocalhost:11434",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "llama3.2",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(true);
    expect(codes).not.toContain("hermes_local_endpoint_no_api_key");
  });
});

test("testEnvironment treats a non-HTTP URL scheme as remote, not loopback", async () => {
  await withHermesHomeConfig([
    "model:",
    "  default: llama3.2",
    "  provider: ollama",
    "  base_url: ftp://127.0.0.1:21",
  ], async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "cli",
        hermesCommand: "python3",
        model: "llama3.2",
      },
    });

    const codes = result.checks.map((check) => check.code);

    expect(codes.includes("hermes_no_api_keys")).toBe(true);
    expect(codes).not.toContain("hermes_local_endpoint_no_api_key");
  });
});

// The ACP lane runs the same credential-availability honesty through
// testHermesAcpEnvironment; the checks differ by lane, so guard them
// separately (AMB-512).
describe("testEnvironment (engine=acp) provider credential availability", () => {
  it("fails the test when the explicit provider has no credential on this host", async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "acp",
        // A registry provider the host provably holds no credential for.
        provider: "nous",
        model: "some/model",
      },
    });

    const codes = result.checks.map((check) => check.code);
    expect(codes).toContain("hermes_acp_provider_credential_missing");
    expect(result.status).toBe("fail");
  });

  it("does not run the native credential probe for a managed-connection run", async () => {
    const result = await testEnvironment({
      companyId: "company-test",
      adapterType: "hermes_local",
      config: {
        engine: "acp",
        managedAiRouting: { kind: "gateway", protocol: "chat", baseUrl: "http://127.0.0.1:9/v1", auth: "bearer" },
        provider: "nous",
        model: "some/model",
      },
    });

    const codes = result.checks.map((check) => check.code);
    expect(codes).not.toContain("hermes_acp_provider_credential_missing");
  });
});
