import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { ExecutionWorkspace } from "@pilibalaai/shared";
import { inspectManagedGitWorktreeBranch, WorkspaceRuntimeValidationFailure } from "./workspace-runtime.js";
import { readRecordedOriginUrl as readOrigin } from "./git-origin-identity.js";
import type { ManagedGitInspectionDiagnostic, PersistedWorkspaceSourceReasonCode } from "./workspace-validation-diagnostics.js";

const exec = promisify(execFile);
type SourceWorkspace = Pick<ExecutionWorkspace,
  "id" | "companyId" | "projectId" | "projectWorkspaceId" | "repoUrl" | "baseRef" | "cwd" | "providerRef"
> & { branchName?: string | null };

function fail(workspace: SourceWorkspace, reasonCode: PersistedWorkspaceSourceReasonCode): never {
  throw new WorkspaceRuntimeValidationFailure(
    "The selected execution workspace's original repository could not be verified. "
      + "Restore its original project source. Before intentionally clearing the task's existing-workspace binding to choose another repository, review and preserve its retained work.",
    { workspaceValidation: { reason: "persisted_workspace_source_conflict", reasonCode, executionWorkspaceId: workspace.id } },
  );
}

function failInspection(workspace: SourceWorkspace, diagnostic: ManagedGitInspectionDiagnostic): never {
  throw new WorkspaceRuntimeValidationFailure(
    "The original repository's complete Git worktree registration could not be inspected. Inspect the source before retrying; its workspace binding was preserved.",
    { workspaceValidation: { reason: "git_worktree_not_reusable", reasonCode: "git_inspection_failed",
      executionWorkspaceId: workspace.id, inspectionDiagnostic: diagnostic } },
  );
}

async function canonicalDirectory(value: string): Promise<string | null> {
  try {
    const resolved = await fs.realpath(value);
    return (await fs.stat(resolved)).isDirectory() ? resolved : null;
  } catch {
    return null;
  }
}

async function gitDirectory(cwd: string, flag: "--absolute-git-dir" | "--git-common-dir"): Promise<string | null> {
  const directory = await exec("git", ["rev-parse", "--path-format=absolute", flag], {
    cwd, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, timeout: 10_000, maxBuffer: 16 * 1024,
  }).then(result => result.stdout.trim() || null).catch(() => null);
  return directory ? canonicalDirectory(directory) : null;
}

async function hasLinkedWorktreeStorage(cwd: string, owner: string): Promise<boolean> {
  const [storage, common, ownerCommon] = await Promise.all([
    gitDirectory(cwd, "--absolute-git-dir"), gitDirectory(cwd, "--git-common-dir"), gitDirectory(owner, "--git-common-dir"),
  ]);
  if (!storage || !common || common !== ownerCommon) return false;
  const worktrees = await canonicalDirectory(path.join(common, "worktrees"));
  if (!worktrees || path.dirname(storage) !== worktrees) return false;
  try {
    const backlinkPath = path.join(storage, "gitdir");
    if ((await fs.stat(backlinkPath)).size > 16 * 1024) return false;
    const backlink = (await fs.readFile(backlinkPath, "utf8")).trim();
    return await fs.realpath(backlink) === await fs.realpath(path.join(cwd, ".git"));
  } catch {
    return false;
  }
}

async function resolveBoundLocalOwner(cwd: string): Promise<string | null> {
  const root = await exec("git", ["rev-parse", "--show-toplevel"], {
    cwd, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, timeout: 10_000, maxBuffer: 16 * 1024,
  }).then(result => result.stdout.trim() || null).catch(() => null);
  return root ? canonicalDirectory(root) : null;
}

async function canMaterializeManagedCandidate(root: string, candidate: string): Promise<boolean> {
  const relative = path.relative(root, candidate);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false;
  if (!await canonicalDirectory(root)) return false;
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    try {
      const entry = await fs.lstat(current);
      if (!entry.isDirectory() || entry.isSymbolicLink()) return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
  }
  return true;
}

/** Resolve a possibly missing path through its deepest existing ancestor. */
async function canonicalMissingPath(value: string): Promise<string | null> {
  const missing: string[] = [];
  let current = path.resolve(value);
  for (;;) {
    const resolved = await fs.realpath(current).catch(() => null);
    if (resolved) return path.join(resolved, ...missing.reverse());
    const parent = path.dirname(current);
    if (parent === current) return null;
    missing.push(path.basename(current));
    current = parent;
  }
}

async function hasLocalBranch(repo: string, branchName: string): Promise<boolean> {
  if (branchName.startsWith("-")) return false;
  const ref = `refs/heads/${branchName}`;
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
  const valid = await exec("git", ["check-ref-format", ref], { cwd: repo, env, timeout: 10_000 }).then(() => true, () => false);
  if (!valid) return false;
  return exec("git", ["show-ref", "--verify", "--quiet", ref], { cwd: repo, env, timeout: 10_000 }).then(() => true, () => false);
}

/**
 * Fallback for a legacy worktree recorded without `repoUrl` (created before
 * origin recording) whose directory has disappeared. The bound project's
 * current cwd alone cannot prove ownership, because it may have been
 * re-pointed. Accept its Git owner only when the persisted worktree path lies
 * inside that owner's checkout (reached without symlinks and outside `.git`)
 * and the recorded branch still exists there. A re-pointed binding cannot
 * contain the old path, so historical work is never rebuilt from another
 * repository.
 */
async function provesLegacyLocalOwner(owner: string, cwd: string, branchName: string | null | undefined): Promise<boolean> {
  const branch = branchName?.trim();
  if (!branch) return false;
  const target = await canonicalMissingPath(cwd);
  if (!target) return false;
  const relative = path.relative(owner, target);
  if (!relative || relative.split(path.sep)[0] === ".git") return false;
  if (!await canMaterializeManagedCandidate(owner, target)) return false;
  return hasLocalBranch(owner, branch);
}

/** Source candidates come from scoped project state and the instance's managed path generator, never Git output. */
export async function resolvePersistedGitWorkspaceSource(input: {
  companyId: string;
  projectId: string | null;
  explicitProjectWorkspaceId: string | null;
  workspace: SourceWorkspace;
  boundProjectWorkspace: { id: string; companyId: string; projectId: string; cwd: string | null } | null;
  candidateBaseCwds: string[];
  managedSourceRoot: string;
  materializeOriginalRepository?: () => Promise<string>;
}): Promise<string> {
  const workspace = input.workspace;
  if (workspace.companyId !== input.companyId || workspace.projectId !== input.projectId) {
    fail(workspace, "source_scope_mismatch");
  }
  const binding = input.boundProjectWorkspace;
  if ((workspace.projectWorkspaceId && !binding) || (binding && (binding.id !== workspace.projectWorkspaceId
    || binding.companyId !== input.companyId || binding.projectId !== workspace.projectId))) {
    fail(workspace, "source_scope_mismatch");
  }
  if (input.explicitProjectWorkspaceId && input.explicitProjectWorkspaceId !== workspace.projectWorkspaceId) {
    fail(workspace, "explicit_project_workspace_conflict");
  }
  const cwd = workspace.providerRef ?? workspace.cwd;
  if (!cwd || (workspace.cwd && workspace.providerRef && path.resolve(workspace.cwd) !== path.resolve(workspace.providerRef))) {
    fail(workspace, "source_path_unproven");
  }
  const roots = async () => {
    const canonicalRoot = await canonicalDirectory(input.managedSourceRoot);
    if (!canonicalRoot) return new Set<string>();
    const candidates = await Promise.all(input.candidateBaseCwds.map(async candidate => {
      const relative = path.relative(input.managedSourceRoot, candidate);
      if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
      const resolved = await canonicalDirectory(candidate);
      // The configured instance root may be a symlink. A project or repository
      // below it may not redirect the scoped managed identity elsewhere.
      return resolved === path.join(canonicalRoot, relative) ? resolved : null;
    }));
    return new Set(candidates.filter((value): value is string => value !== null));
  };
  const knownRoots = await roots();
  let localOwner: string | null = null;
  if (binding?.cwd) {
    // A configured local path may be a repository subfolder or another linked
    // checkout. Resolve its Git owner as the old restore path already did.
    localOwner = await resolveBoundLocalOwner(binding.cwd);
    if (localOwner) knownRoots.add(localOwner);
  }
  const existing = await canonicalDirectory(cwd);
  const sourceEntry = await fs.lstat(cwd).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    return fail(workspace, "source_path_unproven");
  });
  if (sourceEntry && !existing) fail(workspace, "source_path_unproven");
  if (existing) {
    // An independent clone (including a stand-alone checkout with separate Git
    // storage) is not a linked worktree authorized by the persisted binding.
    const dotGit = await fs.lstat(path.join(existing, ".git")).catch(() => null);
    if (!dotGit?.isFile()) fail(workspace, "source_registration_unproven");
    let repositoryMismatch = false;
    let failedInspection: ManagedGitInspectionDiagnostic | null = null;
    for (const owner of knownRoots) {
      if (owner === existing) continue;
      const inspection = await inspectManagedGitWorktreeBranch({ worktreePath: existing, repoRoot: owner, expectedBranchName: null });
      if (inspection.inspectionDiagnostic) failedInspection ??= inspection.inspectionDiagnostic;
      if (!inspection.valid || !await hasLinkedWorktreeStorage(existing, owner)) continue;
      if (workspace.repoUrl && await readOrigin(owner) !== workspace.repoUrl.trim()) {
        repositoryMismatch = true;
        continue;
      }
      return owner;
    }
    if (failedInspection) failInspection(workspace, failedInspection);
    fail(workspace, repositoryMismatch ? "source_repository_mismatch" : "source_registration_unproven");
  }

  // A mutable local project cwd alone cannot prove the repository that owned a
  // now-missing worktree. Do not reconstruct historical work from its new cwd
  // unless the old worktree path and branch still place it in that checkout.
  if (!workspace.repoUrl) {
    if (localOwner && await provesLegacyLocalOwner(localOwner, cwd, workspace.branchName)) return localOwner;
    fail(workspace, "source_repository_unavailable");
  }

  // Reconstruct only from a source authorized by the old binding. A new project
  // primary is never a fallback for a missing historical worktree.
  let failedInspection: ManagedGitInspectionDiagnostic | null = null;
  for (const candidate of knownRoots) {
    if (workspace.repoUrl && await readOrigin(candidate) !== workspace.repoUrl.trim()) continue;
    const inspection = await inspectManagedGitWorktreeBranch({ worktreePath: candidate, repoRoot: candidate, expectedBranchName: null });
    if (inspection.valid) return candidate;
    if (inspection.inspectionDiagnostic) failedInspection ??= inspection.inspectionDiagnostic;
  }
  if (failedInspection) failInspection(workspace, failedInspection);
  if (workspace.repoUrl && input.materializeOriginalRepository) {
    if (input.candidateBaseCwds.length === 0 || !(await Promise.all(input.candidateBaseCwds.map(
      candidate => canMaterializeManagedCandidate(input.managedSourceRoot, candidate),
    ))).every(Boolean)) fail(workspace, "source_repository_unavailable");
    const materialized = await input.materializeOriginalRepository();
    const owner = await canonicalDirectory(materialized);
    const expectedRoots = await roots();
    if (owner && expectedRoots.has(owner) && await readOrigin(owner) === workspace.repoUrl.trim()) return owner;
  }
  fail(workspace, "source_repository_unavailable");
}
