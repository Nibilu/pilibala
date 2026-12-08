import { afterEach, expect, it, vi } from "vitest";
import { buildRunnerE2EProcessEnvironment } from "./harness-env.js";
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
it.each([
  [undefined, undefined, ["list", "blob", "junit", "html"]],
  ["/tmp/owned/preflight.json", undefined, ["list", "blob", "junit", "html"]],
  [undefined, "v1", ["list", "blob", "junit", "html"]],
  ["/tmp/owned/preflight.json", "v1", ["list", "json", "junit"]],
] as const)("selects supported private reporter mode for preflight=%s/TestOps=%s", async (preflight, testops, expected) => {
  const source = { PILIBALA_RUNNER_E2E_PRIVATE_PREFLIGHT: preflight, PILIBALA_CHAT_COMPLETION_TESTOPS: testops };
  expect(buildRunnerE2EProcessEnvironment(source, []).PILIBALA_CHAT_COMPLETION_TESTOPS).toBe(testops);
  for (const [key, value] of Object.entries({ ...source, PILIBALA_RUNNER_E2E_PORT: "3104", PILIBALA_RUNNER_E2E_TEMP_ROOT: "/tmp/owned", PILIBALA_RUNNER_E2E_PRIVATE_DIR: "/tmp/owned/private",
    PILIBALA_HOME: "/tmp/owned/home", PILIBALA_CONFIG: "/tmp/owned/config.json", PILIBALA_INSTANCE_ID: "synthetic", PILIBALA_AGENT_JWT_SECRET: "synthetic", PILIBALA_DECISION_SIGNING_SECRET: "synthetic", PILIBALA_TOOL_ACTION_SIGNING_SECRET: "synthetic", BETTER_AUTH_SECRET: "synthetic" })) vi.stubEnv(key, value);
  const { default: config } = await import("./playwright.config.js");
  expect((config.reporter as Array<[string]>).map(row => row[0])).toEqual(expected);
});
