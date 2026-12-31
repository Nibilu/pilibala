import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WORKSPACE_BOUNDARY_EVENT_TYPE,
  auditRunWorkspaceBoundary,
  scanWorkspaceBoundary,
} from "./workspace-boundary-audit.js";

describe("workspace boundary audit", () => {
  let base: string;
  let mainCheckout: string;
  let workspace: string;
  let otherWorktree: string;

  beforeEach(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), "boundary-audit-"));
    mainCheckout = path.join(base, "repo");
    workspace = path.join(mainCheckout, ".pilibala", "worktrees", "AMB-1-mine");
    otherWorktree = path.join(mainCheckout, ".pilibala", "worktrees", "AMB-2-other");
    await mkdir(path.join(workspace, "server", "src"), { recursive: true });
    await mkdir(path.join(otherWorktree, "node_modules", ".pnpm"), { recursive: true });
    await mkdir(path.join(otherWorktree, "server", "node_modules"), { recursive: true });
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  const worktrees = () => [mainCheckout, workspace, otherWorktree];

  it("flags node_modules linked from another task worktree", async () => {
    await symlink(path.join(otherWorktree, "node_modules"), path.join(workspace, "node_modules"));
    await symlink(path.join(otherWorktree, "server", "node_modules"), path.join(workspace, "server", "node_modules"));

    const result = await scanWorkspaceBoundary({ workspaceCwd: workspace, otherWorktreeRoots: worktrees() });

    expect(result.truncated).toBe(false);
    expect(result.findings.map((finding) => [finding.path, finding.kind]).sort()).toEqual([
      ["node_modules", "other_worktree"],
      [path.join("server", "node_modules"), "other_worktree"],
    ]);
    expect(result.findings[0]?.worktree).toContain("AMB-2-other");
  });

  it("flags dependency dirs linked outside the workspace and ignores in-workspace or unrelated links", async () => {
    const external = path.join(base, "elsewhere", "node_modules");
    await mkdir(external, { recursive: true });
    await mkdir(path.join(base, "tmp-skills"), { recursive: true });
    await symlink(external, path.join(workspace, "node_modules"));
    await symlink(path.join(workspace, "server"), path.join(workspace, "server-alias"));
    await symlink(path.join(base, "tmp-skills"), path.join(workspace, "skills-link"));

    const result = await scanWorkspaceBoundary({ workspaceCwd: workspace, otherWorktreeRoots: worktrees() });

    expect(result.findings).toEqual([
      expect.objectContaining({ path: "node_modules", kind: "external_dependency_dir" }),
    ]);
  });

  it("does not treat the main checkout that hosts the workspace as another worktree", async () => {
    await mkdir(path.join(mainCheckout, "docs"), { recursive: true });
    await symlink(path.join(mainCheckout, "docs"), path.join(workspace, "docs-link"));

    const result = await scanWorkspaceBoundary({ workspaceCwd: workspace, otherWorktreeRoots: worktrees() });

    expect(result.findings).toEqual([]);
  });

  it("flags a link into a nested task worktree when the workspace is the main checkout", async () => {
    await symlink(path.join(otherWorktree, "node_modules"), path.join(mainCheckout, "node_modules"));

    const result = await scanWorkspaceBoundary({ workspaceCwd: mainCheckout, otherWorktreeRoots: worktrees() });

    expect(result.findings).toEqual([
      expect.objectContaining({ path: "node_modules", kind: "other_worktree" }),
    ]);
  });

  it("records a warning run-log event only for local runs with findings", async () => {
    await symlink(path.join(otherWorktree, "node_modules"), path.join(workspace, "node_modules"));
    const appendRunEvent = vi.fn(async () => undefined);
    const onLog = vi.fn(async () => undefined);
    const run = { id: "run-1" };

    await auditRunWorkspaceBoundary({
      run, workspaceCwd: workspace, local: false, appendRunEvent, onLog, listWorktrees: async () => worktrees(),
    });
    expect(appendRunEvent).not.toHaveBeenCalled();

    const result = await auditRunWorkspaceBoundary({
      run, workspaceCwd: workspace, local: true, appendRunEvent, onLog, listWorktrees: async () => worktrees(),
    });

    expect(result?.findings).toHaveLength(1);
    expect(appendRunEvent).toHaveBeenCalledWith(run, expect.objectContaining({
      eventType: WORKSPACE_BOUNDARY_EVENT_TYPE,
      level: "warn",
      payload: expect.objectContaining({ findings: [expect.objectContaining({ kind: "other_worktree" })] }),
    }));
    expect(onLog).toHaveBeenCalledWith("stderr", expect.stringContaining("agent-preflight"));
  });

  it("stays silent for a clean workspace and never throws", async () => {
    const appendRunEvent = vi.fn(async () => undefined);
    await auditRunWorkspaceBoundary({
      run: {}, workspaceCwd: workspace, local: true, appendRunEvent, listWorktrees: async () => worktrees(),
    });
    await expect(auditRunWorkspaceBoundary({
      run: {}, workspaceCwd: path.join(base, "missing"), local: true, appendRunEvent,
    })).resolves.toBeNull();
    await expect(auditRunWorkspaceBoundary({
      run: {}, workspaceCwd: workspace, local: true,
      appendRunEvent: async () => { throw new Error("db down"); },
      scan: async () => ({ findings: [{ path: "node_modules", target: "/x", kind: "external_dependency_dir" }], truncated: false }),
      listWorktrees: async () => [],
    })).resolves.toBeNull();
    expect(appendRunEvent).not.toHaveBeenCalled();
  });
});
