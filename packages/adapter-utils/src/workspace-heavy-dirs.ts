/**
 * Directory names that hold dependency installs, build output, and caches.
 * Remote workspace transports (sandbox and SSH) leave them on the host: the
 * remote side reinstalls or rebuilds them, and copying them dominates transfer
 * time (AMB-578: `node_modules` and a Rust `target/` tree were >12 GB per run).
 */
export const WORKSPACE_HEAVY_DIR_NAMES = [
  "node_modules",
  "vendor",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".turbo",
  ".cache",
] as const;

/**
 * Expand directory names into tar `--exclude` / `shouldExcludePath` patterns
 * that match the directory at the root or at any depth, with its contents.
 */
export function heavyDirExcludePatterns(names: readonly string[]): string[] {
  return names.flatMap((entry) => [entry, `${entry}/*`, `*/${entry}`, `*/${entry}/*`]);
}
