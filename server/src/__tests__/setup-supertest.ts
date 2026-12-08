import fs from "node:fs";
import { createIsolatedTestHome } from "./helpers/isolated-test-home.js";
import { beforeEach } from "vitest";
import { createRequire } from "node:module";
import type { AddressInfo, Server as NetServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { Server as TlsServer } from "node:tls";


type SupertestServer = NetServer & {
  address(): ReturnType<NetServer["address"]>;
  listen(port: number): NetServer;
};

type SupertestTestInstance = {
  _server?: SupertestServer;
};

type SupertestTestConstructor = {
  prototype: {
    serverAddress(this: SupertestTestInstance, app: SupertestServer, path: string): string;
    __pilibalaLoopbackPatched?: boolean;
  };
};

// Keep the original home available only for read-only host port-lease checks.
// R-lane doctor preflight mints real run JWTs; tests must be self-contained.
process.env.PILIBALA_AGENT_JWT_SECRET ??= "vitest-agent-jwt-secret-0123456789abcdef";
process.env.PILIBALA_AGENT_JWT_TTL_SECONDS ??= "3600";
process.env.PILIBALA_TEST_HOST_HOME ??= process.env.PILIBALA_HOME?.trim() || path.join(os.homedir(), ".pilibala");

// Receipt-spool recovery must never scan a developer's instance during tests.
const { home: pilibalaTestHome, cleanup: cleanupPilibalaTestHome } = createIsolatedTestHome();
process.env.PILIBALA_HOME = pilibalaTestHome;
process.env.PILIBALA_CONFIG = path.join(pilibalaTestHome, "config.json");
process.env.PILIBALA_INSTANCE_ID = `vt-${process.pid}`;
// Setup-file afterAll hooks run before suites drain asynchronous heartbeats.
// Cleanup at worker exit, after all suite teardown, avoids deleting live state.
process.once("exit", cleanupPilibalaTestHome);

const require = createRequire(import.meta.url);
const SupertestTest = require("supertest/lib/test.js") as SupertestTestConstructor;

if (!process.env.CODEX_HOME) {
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), "pilibala-vitest-codex-home-"));
  fs.writeFileSync(path.join(codexHome, "auth.json"), '{"OPENAI_API_KEY":"sk-vitest"}\n', { mode: 0o600 });
  process.env.CODEX_HOME = codexHome;
}

// The automatic Tailscale HTTPS default (PAP-17158) probes for a real host
// broker socket, so leaving it enabled would make every test that starts a
// service named `pilibala-dev` behave differently on a broker-capable host
// than on CI. Tests that exercise the default opt in explicitly.
if (!process.env.PILIBALA_MANAGED_RUNTIME_HTTPS) {
  process.env.PILIBALA_MANAGED_RUNTIME_HTTPS = "off";
}

if (!SupertestTest.prototype.__pilibalaLoopbackPatched) {
  SupertestTest.prototype.serverAddress = function serverAddress(app, path) {
    const addr = app.address();

    if (!addr) {
      this._server = app.listen(0) as SupertestServer;
    }

    const listeningAddress = app.address() as AddressInfo | string | null;
    if (!listeningAddress || typeof listeningAddress === "string") {
      throw new Error("Expected Supertest server to listen on a TCP port");
    }

    const host = listeningAddress.address === "::"
      ? "[::1]"
      : listeningAddress.address === "0.0.0.0"
        ? "127.0.0.1"
        : listeningAddress.address;
    const protocol = app instanceof TlsServer ? "https" : "http";
    return `${protocol}://${host}:${listeningAddress.port}${path}`;
  };

  SupertestTest.prototype.__pilibalaLoopbackPatched = true;
}

beforeEach(async () => {
  const { invalidateInstanceSettingsCache } = await import("../services/instance-settings-cache.js");
  invalidateInstanceSettingsCache();
});
