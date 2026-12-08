type EmbeddedPostgresExitTarget = {
    rawListeners(eventName: string): Function[];
    removeListener(eventName: string, listener: (...args: any[]) => void): unknown;
};
/**
 * embedded-postgres installs async-exit-hook listeners as an import side effect.
 * Pilibala-managed clusters have an explicit owner and shutdown path, so those
 * global listeners must not be allowed to stop a cluster independently of that
 * owner (for example while a worktree seed restore is still streaming).
 *
 * Remove only listeners added by the supplied import and preserve every listener
 * that was already registered by Pilibala or its host process.
 */
export declare function loadWithoutEmbeddedPostgresExitHooks<T>(load: () => Promise<T>, target?: EmbeddedPostgresExitTarget): Promise<T>;
export {};
//# sourceMappingURL=embedded-postgres-lifecycle.d.ts.map