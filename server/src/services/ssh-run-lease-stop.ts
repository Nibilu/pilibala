import { runSshCommand, type SshConnectionConfig } from "@pilibalaai/adapter-utils/ssh";

/**
 * Stop-only cleanup for an SSH run lease.
 *
 * An SSH lease points at a shared remote directory (often the remote user's
 * whole home or `~/.claude`), never at a per-run resource. Cleanup therefore
 * must not delete anything. It only stops the processes on the remote host that
 * belong to the lease's run, which carry `PILIBALA_RUN_ID=<runId>` in their
 * environment, and proves none are left. That proof lets an orphaned
 * `pending_cleanup` SSH lease (for example one left by a server restart)
 * settle instead of blocking the task's continuation forever.
 */

const RUN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTPUT_MARKER = "pilibala-ssh-run-stop";

export function buildSshRunStopScript(runId: string, graceSeconds = 10): string {
  if (!RUN_ID_PATTERN.test(runId)) throw new Error("SSH run stop requires a UUID run id.");
  const grace = Math.max(0, Math.floor(graceSeconds));
  // POSIX sh. The run id is validated above, so it is safe to embed. The
  // listing skips this script's own process and anything another user owns.
  return [
    `rid='${runId}'`,
    "self=$$",
    `if [ ! -r /proc/self/environ ]; then echo "${OUTPUT_MARKER} unsupported"; exit 0; fi`,
    "list() {",
    "  for d in /proc/[0-9]*; do",
    "    p=${d#/proc/}",
    "    [ \"$p\" = \"$self\" ] && continue",
    "    [ -O \"$d\" ] || continue",
    "    if tr '\\000' '\\n' < \"$d/environ\" 2>/dev/null | grep -qxF \"PILIBALA_RUN_ID=$rid\"; then echo \"$p\"; fi",
    "  done",
    "}",
    "count() { printf '%s\\n' $1 | grep -c . ; }",
    "pids=$(list)",
    "matched=$(count \"$pids\")",
    "if [ -n \"$pids\" ]; then kill -TERM $pids 2>/dev/null; fi",
    "i=0",
    `while [ $i -lt ${grace} ]; do rem=$(list); [ -z "$rem" ] && break; sleep 1; i=$((i+1)); done`,
    "rem=$(list)",
    "if [ -n \"$rem\" ]; then kill -KILL $rem 2>/dev/null; sleep 1; rem=$(list); fi",
    `echo "${OUTPUT_MARKER} matched=$matched remaining=$(count "$rem")"`,
  ].join("\n");
}

export type SshRunStopResult = { matched: number; remaining: number };

export function parseSshRunStopOutput(stdout: string): SshRunStopResult | "unsupported" | null {
  for (const line of stdout.split("\n").reverse()) {
    const trimmed = line.trim();
    if (trimmed === `${OUTPUT_MARKER} unsupported`) return "unsupported";
    const match = new RegExp(`^${OUTPUT_MARKER} matched=(\\d+) remaining=(\\d+)$`).exec(trimmed);
    if (match) return { matched: Number(match[1]), remaining: Number(match[2]) };
  }
  return null;
}

/** Stops every remote process of `runId` and resolves only when none remain. */
export async function stopSshRunExecution(input: {
  config: SshConnectionConfig;
  runId: string;
  graceSeconds?: number;
  runCommand?: typeof runSshCommand;
}): Promise<SshRunStopResult> {
  const run = input.runCommand ?? runSshCommand;
  const result = await run(input.config, buildSshRunStopScript(input.runId, input.graceSeconds), { timeoutMs: 60_000 });
  const parsed = parseSshRunStopOutput(result.stdout);
  if (parsed === "unsupported") {
    throw new Error("SSH host cannot list processes by run; the run's remote execution cannot be proven stopped.");
  }
  if (!parsed) throw new Error("SSH run stop returned no result.");
  if (parsed.remaining > 0) throw new Error(`SSH run stop left ${parsed.remaining} remote process(es) running.`);
  return parsed;
}
