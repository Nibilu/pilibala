import { spawn, execFile, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import type { runSshCommand, SshConnectionConfig } from "@pilibalaai/adapter-utils/ssh";
import { buildSshRunStopScript, parseSshRunStopOutput, stopSshRunExecution } from "./ssh-run-lease-stop.js";

const execFileAsync = promisify(execFile);
const procSupported = existsSync("/proc/self/environ");
const describeProc = procSupported ? describe : describe.skip;

const config: SshConnectionConfig = {
  host: "127.0.0.1", port: 22, username: "tester", remoteWorkspacePath: "/tmp",
  privateKey: null, knownHosts: null, strictHostKeyChecking: false,
};

/** Runs the remote script on this host, which stands in for the SSH target. */
const localRunCommand = (async (_config: SshConnectionConfig, script: string) => {
  const { stdout, stderr } = await execFileAsync("sh", ["-c", script], {
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
  });
  return { stdout, stderr };
}) as unknown as typeof runSshCommand;

function alive(child: ChildProcess) {
  return child.exitCode === null && child.signalCode === null;
}

async function sleeper(runId: string) {
  const child = spawn("sleep", ["300"], { env: { PATH: process.env.PATH, PILIBALA_RUN_ID: runId }, stdio: "ignore" });
  await new Promise<void>(resolve => child.once("spawn", () => resolve()));
  return child;
}

const children: ChildProcess[] = [];
afterEach(() => {
  for (const child of children.splice(0)) if (alive(child)) child.kill("SIGKILL");
});

describe("buildSshRunStopScript", () => {
  it("refuses a run id that is not a UUID, so nothing can be injected into the remote shell", () => {
    expect(() => buildSshRunStopScript("x'; rm -rf ~; '")).toThrow("UUID");
  });

  it("only stops processes and never deletes files", () => {
    const script = buildSshRunStopScript(randomUUID());
    expect(script).not.toMatch(/\brm\b|rmdir|unlink|find .*-delete/);
  });
});

describe("parseSshRunStopOutput", () => {
  it("reads the result line and the unsupported marker", () => {
    expect(parseSshRunStopOutput("noise\npilibala-ssh-run-stop matched=2 remaining=0\n")).toEqual({ matched: 2, remaining: 0 });
    expect(parseSshRunStopOutput("pilibala-ssh-run-stop unsupported\n")).toBe("unsupported");
    expect(parseSshRunStopOutput("motd only\n")).toBeNull();
  });
});

describe("stopSshRunExecution", () => {
  it("fails when the host leaves a process running or gives no result", async () => {
    const leftRunning = (async () => ({ stdout: "pilibala-ssh-run-stop matched=1 remaining=1\n", stderr: "" })) as unknown as typeof runSshCommand;
    await expect(stopSshRunExecution({ config, runId: randomUUID(), runCommand: leftRunning })).rejects.toThrow("left 1");
    const silent = (async () => ({ stdout: "", stderr: "" })) as unknown as typeof runSshCommand;
    await expect(stopSshRunExecution({ config, runId: randomUUID(), runCommand: silent })).rejects.toThrow("no result");
    const unsupported = (async () => ({ stdout: "pilibala-ssh-run-stop unsupported\n", stderr: "" })) as unknown as typeof runSshCommand;
    await expect(stopSshRunExecution({ config, runId: randomUUID(), runCommand: unsupported })).rejects.toThrow("cannot be proven");
  });
});

describeProc("stopSshRunExecution on a real process table", () => {
  it("stops only the processes of the lease's run", async () => {
    const runId = randomUUID();
    const otherRunId = randomUUID();
    const target = await sleeper(runId);
    const bystander = await sleeper(otherRunId);
    children.push(target, bystander);
    const targetExit = new Promise(resolve => target.once("exit", resolve));

    const result = await stopSshRunExecution({ config, runId, graceSeconds: 5, runCommand: localRunCommand });

    expect(result).toEqual({ matched: 1, remaining: 0 });
    await targetExit;
    expect(alive(target)).toBe(false);
    expect(alive(bystander)).toBe(true);
  }, 30_000);

  it("succeeds with nothing to stop when the run already ended", async () => {
    await expect(stopSshRunExecution({ config, runId: randomUUID(), runCommand: localRunCommand }))
      .resolves.toEqual({ matched: 0, remaining: 0 });
  });
});
