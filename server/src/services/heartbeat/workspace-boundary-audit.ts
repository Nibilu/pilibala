import { execFile } from "node:child_process";
import { readdir, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Post-run audit of a local execution workspace for borrowed state (AMB-565).
 *
 * Workspace isolation decides the agent's cwd, but it cannot stop an agent from
 * symlinking another task's `node_modules` (or any other directory) into its own
 * checkout. This audit makes that visible: it looks for symlinks inside the
 * workspace that resolve into another git worktree of the same repository, or
 * dependency directories that resolve outside the workspace, and records them as
 * a warning in the run log. It never blocks or fails the run.
 */

export const WORKSPACE_BOUNDARY_EVENT_TYPE = "workspace.boundary_violation";

/** Directory names whose contents are per-checkout build or dependency state. */
const DEPENDENCY_DIR_NAMES = new Set(["node_modules", ".venv", "venv", "target"]);
/** Never descended: dependency trees, VCS metadata, and nested managed worktrees. */
const SKIP_DESCEND = new Set(["node_modules", ".git", ".pilibala", ".venv", "venv", "target", "dist", ".turbo", ".next"]);
const DEFAULT_MAX_DEPTH = 4;
const DEFAULT_MAX_ENTRIES = 20_000;
const MAX_FINDINGS = 20;
const GIT_TIMEOUT_MS = 5_000;

export type WorkspaceBoundaryFindingKind = "other_worktree" | "external_dependency_dir";

export interface WorkspaceBoundaryFinding {
  /** Workspace-relative path of the symlink. */
  path: string;
  /** Resolved absolute target (or the raw link text when it cannot be resolved). */
  target: string;
  kind: WorkspaceBoundaryFindingKind;
  /** Root of the other worktree the link points into, for `other_worktree`. */
  worktree?: string;
}

export interface WorkspaceBoundaryScan {
  findings: WorkspaceBoundaryFinding[];
  truncated: boolean;
}

function isWithin(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

async function resolveLinkTarget(linkPath: string): Promise<string | null> {
  try {
    return await realpath(linkPath);
  } catch {
    // Broken link: fall back to its literal target so it can still be classified.
    try {
      return path.resolve(path.dirname(linkPath), await readlink(linkPath));
    } catch {
      return null;
    }
  }
}

/**
 * Scan `workspaceCwd` (bounded depth and entry count) for symlinks that borrow
 * another worktree's files or an external dependency directory.
 */
export async function scanWorkspaceBoundary(input: {
  workspaceCwd: string;
  otherWorktreeRoots: string[];
  maxDepth?: number;
  maxEntries?: number;
}): Promise<WorkspaceBoundaryScan> {
  const root = await realpath(input.workspaceCwd);
  const others: string[] = [];
  for (const candidate of input.otherWorktreeRoots) {
    const resolved = await realpath(candidate).catch(() => path.resolve(candidate));
    // A worktree that contains this workspace (the main checkout hosting
    // `.pilibala/worktrees/*`) is not "another" worktree for this workspace.
    if (resolved !== root && !isWithin(resolved, root)) others.push(resolved);
  }
  const maxDepth = input.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxEntries = input.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const findings: WorkspaceBoundaryFinding[] = [];
  let visited = 0;
  let truncated = false;
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];

  while (queue.length > 0) {
    const { dir, depth } = queue.shift()!;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (++visited > maxEntries) {
        truncated = true;
        return { findings, truncated };
      }
      const entryPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        const target = await resolveLinkTarget(entryPath);
        if (!target) continue;
        const worktree = others.find((other) => isWithin(other, target));
        let finding: WorkspaceBoundaryFinding | null = null;
        if (worktree) {
          finding = { path: path.relative(root, entryPath), target, kind: "other_worktree", worktree };
        } else if (DEPENDENCY_DIR_NAMES.has(entry.name) && !isWithin(root, target)) {
          finding = { path: path.relative(root, entryPath), target, kind: "external_dependency_dir" };
        }
        if (finding) {
          if (findings.length >= MAX_FINDINGS) {
            truncated = true;
            return { findings, truncated };
          }
          findings.push(finding);
        }
        continue;
      }
      if (entry.isDirectory() && depth + 1 < maxDepth && !SKIP_DESCEND.has(entry.name)) {
        queue.push({ dir: entryPath, depth: depth + 1 });
      }
    }
  }
  return { findings, truncated };
}

/** Roots of every git worktree registered for the repository containing `cwd`. */
export async function listGitWorktreeRoots(cwd: string): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync("git", ["worktree", "list", "--porcelain"], {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 4 * 1024 * 1024,
    });
    return stdout
      .split("\n")
      .filter((line) => line.startsWith("worktree "))
      .map((line) => line.slice("worktree ".length).trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

type AppendBoundaryEvent<TRun> = (run: TRun, event: {
  eventType: string;
  stream?: "system" | "stdout" | "stderr";
  level?: "info" | "warn" | "error";
  message?: string;
  payload?: Record<string, unknown>;
}) => Promise<unknown>;

/**
 * Audit a finished run's local workspace and record any borrowed state as a
 * warning run-log event. Best effort: failures are swallowed so the audit can
 * never change a run's outcome.
 */
export async function auditRunWorkspaceBoundary<TRun>(input: {
  run: TRun;
  workspaceCwd: string | null | undefined;
  local: boolean;
  appendRunEvent: AppendBoundaryEvent<TRun>;
  onLog?: (stream: "stdout" | "stderr", chunk: string) => Promise<void>;
  scan?: typeof scanWorkspaceBoundary;
  listWorktrees?: typeof listGitWorktreeRoots;
}): Promise<WorkspaceBoundaryScan | null> {
  if (!input.local || !input.workspaceCwd) return null;
  try {
    const otherWorktreeRoots = await (input.listWorktrees ?? listGitWorktreeRoots)(input.workspaceCwd);
    const result = await (input.scan ?? scanWorkspaceBoundary)({ workspaceCwd: input.workspaceCwd, otherWorktreeRoots });
    if (result.findings.length === 0) return result;
    const summary = result.findings
      .slice(0, 5)
      .map((finding) => `${finding.path} -> ${finding.target}`)
      .join(", ");
    const message =
      `Workspace borrows files from outside its own checkout (${result.findings.length}${result.truncated ? "+" : ""} link(s)): ${summary}. `
      + "Each task workspace must prepare its own dependencies (node scripts/agent-preflight.mjs) instead of linking another task's worktree.";
    await input.appendRunEvent(input.run, {
      eventType: WORKSPACE_BOUNDARY_EVENT_TYPE,
      stream: "system",
      level: "warn",
      message,
      payload: { findings: result.findings, truncated: result.truncated },
    });
    await input.onLog?.("stderr", `[pilibala] ${message}\n`);
    return result;
  } catch {
    return null;
  }
}
