import type { ChildProcess } from "node:child_process";
export type TestPostgresInstance = {
    initialise(): Promise<void>;
    start(): Promise<void>;
    stop(): Promise<void>;
    process?: ChildProcess;
};
export declare class TestPostgresShutdownError extends Error {
}
type ShutdownTask = {
    stop(signal: NodeJS.Signals): Promise<void>;
    interrupt(): void;
    afterStop?(): Promise<void>;
};
export declare function beforeTestPostgresShutdown(task: ShutdownTask): () => void;
export declare function drainTestPostgresOwners(): Promise<void>;
export declare function ownTestPostgres(instance: TestPostgresInstance, dataDir?: string): Pick<TestPostgresInstance, "initialise" | "start" | "stop"> & {
    stopGracefully(): Promise<void>;
};
export {};
//# sourceMappingURL=test-postgres-owner.d.ts.map