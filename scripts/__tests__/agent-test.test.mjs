import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_TIMEOUT_SECONDS,
  MAX_TIMEOUT_SECONDS,
  parseAgentTestArgs,
  resolveNode24BinDir,
  selectRunDir,
} from "../agent-test.mjs";

const SCRIPT = fileURLToPath(new URL("../agent-test.mjs", import.meta.url));

function tree(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "agent-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "server/src/__tests__/heartbeat"), { recursive: true });
  writeFileSync(path.join(root, "server/vitest.config.ts"), "");
  writeFileSync(path.join(root, "server/src/__tests__/heartbeat/a.test.ts"), "");
  writeFileSync(path.join(root, "server/src/__tests__/b.test.tsx"), "");
  writeFileSync(path.join(root, "server/src/helper.ts"), "");
  return root;
}

test("accepts existing *.test.ts(x) files and resolves them to absolute paths", (t) => {
  const root = tree(t);
  const parsed = parseAgentTestArgs(["server/src/__tests__/heartbeat/a.test.ts", "server/src/__tests__/b.test.tsx"], { cwd: root });
  assert.deepEqual(parsed.files, [
    path.join(root, "server/src/__tests__/heartbeat/a.test.ts"),
    path.join(root, "server/src/__tests__/b.test.tsx"),
  ]);
  assert.equal(parsed.timeoutSeconds, DEFAULT_TIMEOUT_SECONDS);
});

test("rejects a directory argument", (t) => {
  const root = tree(t);
  assert.throws(() => parseAgentTestArgs(["server/src/__tests__/heartbeat"], { cwd: root }), /is a directory/);
});

test("rejects a prefix or non-test file", (t) => {
  const root = tree(t);
  assert.throws(() => parseAgentTestArgs(["server/src/__tests__/heart"], { cwd: root }), /not a \*\.test\.ts/);
  assert.throws(() => parseAgentTestArgs(["server/src/helper.ts"], { cwd: root }), /not a \*\.test\.ts/);
});

test("rejects a missing test file", (t) => {
  const root = tree(t);
  assert.throws(() => parseAgentTestArgs(["server/src/missing.test.ts"], { cwd: root }), /does not exist/);
});

test("rejects empty input, unknown options and a timeout at or over the tool limit", (t) => {
  const root = tree(t);
  assert.throws(() => parseAgentTestArgs([], { cwd: root }), /no test files/);
  assert.throws(() => parseAgentTestArgs(["-t", "x", "server/src/__tests__/b.test.tsx"], { cwd: root }), /unsupported option/);
  assert.throws(() => parseAgentTestArgs(["--timeout", String(MAX_TIMEOUT_SECONDS + 1), "server/src/__tests__/b.test.tsx"], { cwd: root }), /between 1 and/);
  assert.equal(parseAgentTestArgs(["--timeout", "60", "server/src/__tests__/b.test.tsx"], { cwd: root }).timeoutSeconds, 60);
});

test("runs from the owning Vitest project, or the repo root when files span projects", (t) => {
  const root = tree(t);
  mkdirSync(path.join(root, "ui/src"), { recursive: true });
  writeFileSync(path.join(root, "ui/vitest.config.ts"), "");
  const serverFile = path.join(root, "server/src/__tests__/b.test.tsx");
  assert.equal(selectRunDir([serverFile], root), path.join(root, "server"));
  assert.equal(selectRunDir([serverFile, path.join(root, "ui/src/c.test.tsx")], root), root);
});

test("finds the newest Node >= 24 under ~/.nvm when the current node is older", (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), "agent-test-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const version of ["v22.1.0", "v24.2.0", "v24.19.0"]) {
    const bin = path.join(home, ".nvm/versions/node", version, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, "node"), "#!/bin/sh\n");
    chmodSync(path.join(bin, "node"), 0o755);
  }
  assert.equal(
    resolveNode24BinDir({ env: {}, home, currentExecPath: "/usr/bin/node", currentVersion: "v22.9.0" }),
    path.join(home, ".nvm/versions/node/v24.19.0/bin"),
  );
  assert.equal(resolveNode24BinDir({ env: {}, home, currentExecPath: "/opt/n/bin/node", currentVersion: "v24.1.0" }), "/opt/n/bin");
  assert.equal(resolveNode24BinDir({ env: {}, home: path.join(home, "none"), currentExecPath: "/usr/bin/node", currentVersion: "v22.9.0" }), null);
});

test("the CLI exits 2 with a reason and starts nothing for a directory argument", () => {
  const result = spawnSync(process.execPath, [SCRIPT, "scripts/__tests__"], { encoding: "utf8", cwd: path.dirname(path.dirname(SCRIPT)) });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /is a directory/);
});
