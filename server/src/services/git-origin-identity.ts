import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

/**
 * Read the repository identity stored in `remote.origin.url` of a checkout.
 *
 * Reads the local config value, not `git remote get-url`, which expands
 * transport-only `insteadOf` settings (including the managed SSH-to-HTTPS
 * credential rewrite). Returns null when origin is unset or ambiguous
 * (several values: fetch uses the first, a scalar read can select the last),
 * so an ambiguous origin is never treated as proof of a repository.
 */
export async function readRecordedOriginUrl(cwd: string): Promise<string | null> {
  return exec("git", ["config", "--local", "--null", "--get-all", "remote.origin.url"], {
    cwd, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, timeout: 10_000, maxBuffer: 16 * 1024,
  }).then(result => {
    const urls = result.stdout.split("\0");
    if (urls.at(-1) === "") urls.pop();
    return urls.length === 1 ? urls[0]!.trim() || null : null;
  }).catch(() => null);
}

/**
 * The origin to persist as an execution workspace's `repoUrl` when the project
 * source is a local path without a configured repository URL. Recording it at
 * worktree creation lets a later run prove which repository owned a worktree
 * whose directory has since disappeared. HTTP(S) origins that embed
 * credentials are never persisted.
 */
export async function readPersistableOriginUrl(cwd: string): Promise<string | null> {
  const origin = await readRecordedOriginUrl(cwd);
  if (!origin) return null;
  if (/^https?:\/\//i.test(origin)) {
    try {
      const url = new URL(origin);
      if (url.username || url.password) return null;
    } catch {
      return null;
    }
  }
  return origin;
}
