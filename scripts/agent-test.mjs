#!/usr/bin/env node
// Guarded Vitest runner for agents (AMB-579).
//
//   node scripts/agent-test.mjs [--timeout <seconds>] <file.test.ts> [more.test.tsx ...]
//
// Agent instructions alone did not stop runs from passing a directory or prefix
// (`vitest run src/__tests__/heartbeat`), which Vitest treats as a substring
// filter over hundreds of files. This runner enforces the rules instead:
// - every argument must be an existing `*.test.ts` or `*.test.tsx` file;
// - Vitest runs on Node >= 24, found on PATH, in $AGENT_TEST_NODE_BIN, or under ~/.nvm;
// - the full output goes to /tmp/agent-test-<timestamp>.log;
// - the run is killed after the timeout (default 540 s, at most 570 s, so it
//   always ends inside a 10-minute tool limit);
// - it prints the exit code, the log path and the last 50 lines of the log.
import { execFileSync, spawn } from "node:child_process";
import { createWriteStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_TIMEOUT_SECONDS = 540;
export const MAX_TIMEOUT_SECONDS = 570;
export const TAIL_LINES = 50;
const TEST_FILE_PATTERN = /\.test\.tsx?$/;
const VITEST_CONFIG_NAMES = ["vitest.config.ts", "vitest.config.mts", "vitest.config.js", "vitest.config.mjs"];
const USAGE = "usage: node scripts/agent-test.mjs [--timeout <seconds>] <file.test.ts> [more.test.tsx ...]";

/**
 * Validates argv and returns absolute test files plus the timeout.
 * Throws an Error whose message explains what to pass instead.
 */
export function parseAgentTestArgs(argv, { cwd = process.cwd() } = {}) {
  let timeoutSeconds = DEFAULT_TIMEOUT_SECONDS;
  const files = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--timeout") {
      const value = argv[index + 1];
      index += 1;
      if (!value || !/^\d+$/.test(value)) throw new Error("--timeout needs a whole number of seconds");
      timeoutSeconds = Number(value);
      if (timeoutSeconds < 1 || timeoutSeconds > MAX_TIMEOUT_SECONDS) {
        throw new Error(`--timeout must be between 1 and ${MAX_TIMEOUT_SECONDS} seconds (the tool limit is 600 s)`);
      }
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`unsupported option ${arg}; pass only --timeout and test files`);
    }
    const absolute = path.resolve(cwd, arg);
    let stats = null;
    try { stats = statSync(absolute); } catch { /* reported below */ }
    if (stats?.isDirectory()) {
      throw new Error(`${arg} is a directory; list the exact *.test.ts files instead (Vitest treats it as a prefix filter)`);
    }
    if (!TEST_FILE_PATTERN.test(arg)) {
      throw new Error(`${arg} is not a *.test.ts or *.test.tsx file; list exact test files, not prefixes or names`);
    }
    if (!stats?.isFile()) {
      throw new Error(`${arg} does not exist (resolved to ${absolute})`);
    }
    if (!files.includes(absolute)) files.push(absolute);
  }
  if (files.length === 0) throw new Error(`no test files given\n${USAGE}`);
  return { files, timeoutSeconds };
}

function nodeMajor(version) {
  const match = /^v?(\d+)\./.exec(version.trim());
  return match ? Number(match[1]) : 0;
}

function nodeVersionAt(binDir) {
  const nodePath = path.join(binDir, "node");
  if (!existsSync(nodePath)) return null;
  try {
    return execFileSync(nodePath, ["--version"], { encoding: "utf8" });
  } catch {
    return null;
  }
}

/** Returns a bin directory holding Node >= 24, or null. */
export function resolveNode24BinDir({ env = process.env, home = os.homedir(), currentExecPath = process.execPath, currentVersion = process.version } = {}) {
  if (env.AGENT_TEST_NODE_BIN) {
    const version = nodeVersionAt(env.AGENT_TEST_NODE_BIN);
    if (version && nodeMajor(version) >= 24) return env.AGENT_TEST_NODE_BIN;
  }
  if (nodeMajor(currentVersion) >= 24) return path.dirname(currentExecPath);
  const nvmRoot = path.join(home, ".nvm", "versions", "node");
  let candidates = [];
  try { candidates = readdirSync(nvmRoot); } catch { return null; }
  const sorted = candidates
    .filter((name) => nodeMajor(name) >= 24)
    .sort((left, right) => {
      const a = left.replace(/^v/, "").split(".").map(Number);
      const b = right.replace(/^v/, "").split(".").map(Number);
      for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (b[i] ?? 0) - (a[i] ?? 0);
      return 0;
    });
  for (const name of sorted) {
    const binDir = path.join(nvmRoot, name, "bin");
    if (existsSync(path.join(binDir, "node"))) return binDir;
  }
  return null;
}

/** Nearest directory at or above `start`, inside `repoRoot`, holding a Vitest config. */
export function findVitestProjectDir(start, repoRoot) {
  let dir = start;
  for (;;) {
    if (VITEST_CONFIG_NAMES.some((name) => existsSync(path.join(dir, name)))) return dir;
    if (dir === repoRoot) return repoRoot;
    const parent = path.dirname(dir);
    if (parent === dir || !parent.startsWith(repoRoot)) return repoRoot;
    dir = parent;
  }
}

/** Runs Vitest from one project directory when every file shares it, else from the repo root. */
export function selectRunDir(files, repoRoot) {
  const dirs = new Set(files.map((file) => findVitestProjectDir(path.dirname(file), repoRoot)));
  return dirs.size === 1 ? [...dirs][0] : repoRoot;
}

function findVitestBin(runDir, repoRoot) {
  for (const dir of [runDir, repoRoot]) {
    const candidate = path.join(dir, "node_modules", "vitest", "vitest.mjs");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function tail(filePath, lines) {
  const text = readFileSync(filePath, "utf8");
  return text.split("\n").slice(-lines - 1).join("\n");
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  let parsed;
  try {
    parsed = parseAgentTestArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`agent-test: ${error.message}`);
    process.exit(2);
  }
  for (const file of parsed.files) {
    if (!file.startsWith(`${repoRoot}${path.sep}`)) {
      console.error(`agent-test: ${file} is outside this repository (${repoRoot})`);
      process.exit(2);
    }
  }
  const nodeBin = resolveNode24BinDir();
  if (!nodeBin) {
    console.error("agent-test: no Node >= 24 found (checked $AGENT_TEST_NODE_BIN, the current node and ~/.nvm). Report the missing runtime; do not install one.");
    process.exit(2);
  }
  const runDir = selectRunDir(parsed.files, repoRoot);
  const vitestBin = findVitestBin(runDir, repoRoot);
  if (!vitestBin) {
    console.error("agent-test: vitest is not installed here; run `node scripts/agent-preflight.mjs` first");
    process.exit(2);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = path.join(os.tmpdir(), `agent-test-${stamp}-${process.pid}.log`);
  const log = createWriteStream(logPath);
  const header = [
    `# agent-test ${new Date().toISOString()}`,
    `# cwd: ${runDir}`,
    `# node: ${path.join(nodeBin, "node")}`,
    `# timeout: ${parsed.timeoutSeconds}s`,
    `# files:`,
    ...parsed.files.map((file) => `#   ${path.relative(repoRoot, file)}`),
    "",
  ].join("\n");
  log.write(`${header}\n`);
  console.log(`agent-test: running ${parsed.files.length} file(s) in ${path.relative(repoRoot, runDir) || "."} (timeout ${parsed.timeoutSeconds}s), log ${logPath}`);

  const env = { ...process.env, PATH: `${nodeBin}${path.delimiter}${process.env.PATH ?? ""}`, NO_COLOR: "1", FORCE_COLOR: "0", CI: process.env.CI ?? "1" };
  const child = spawn(path.join(nodeBin, "node"), [vitestBin, "run", ...parsed.files], {
    cwd: runDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ }
    setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ } }, 5_000).unref();
  }, parsed.timeoutSeconds * 1000);
  const code = await new Promise((resolve) => {
    child.on("error", (error) => { log.write(`\nagent-test: failed to start vitest: ${error.message}\n`); resolve(127); });
    child.on("close", (exitCode, signal) => resolve(exitCode ?? (signal ? 128 : 1)));
  });
  clearTimeout(timer);
  const exitCode = timedOut ? 124 : code;
  const footer = timedOut
    ? `\nagent-test: TIMED OUT after ${parsed.timeoutSeconds}s. Do not rerun unchanged: read this log and narrow the file list.\n`
    : "";
  await new Promise((resolve) => log.end(`${footer}\n# exit=${exitCode}\n`, resolve));
  console.log(`----- last ${TAIL_LINES} lines of ${logPath} -----`);
  console.log(tail(logPath, TAIL_LINES));
  console.log(`agent-test: exit=${exitCode}${timedOut ? " (timeout)" : ""} log=${logPath}`);
  process.exit(exitCode);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
