import { AsyncLocalStorage } from "node:async_hooks";
type Metadata = {
    operation: string;
    table: string;
    callers: string[];
};
type Event = Record<string, unknown>;
export type ResponseCaptureWindow = {
    start: number;
    end: number;
};
export declare function withDatabaseOperation<T>(owner: string, action: () => T): T;
export declare function responseCaptureWindow(value: string | undefined, now?: number): ResponseCaptureWindow | undefined;
export declare function publicDatabaseCallers(stack: string | undefined, bundled?: boolean): string[];
export declare function createDatabaseResponseCapture(window: ResponseCaptureWindow, emit: (event: Event) => void, now?: () => number): {
    window: ResponseCaptureWindow;
    roots: WeakSet<object>;
    queries: WeakSet<object>;
    factories: WeakSet<object>;
    clients: WeakSet<object>;
    driverQueries: WeakSet<object>;
    scope: AsyncLocalStorage<Metadata>;
    active: () => boolean;
    expired: () => boolean;
    execute: (action: () => unknown, metadata: Metadata) => unknown;
    flush: () => void;
};
type Capture = ReturnType<typeof createDatabaseResponseCapture>;
export declare function databaseResponseCaptureFromEnv(env?: NodeJS.ProcessEnv): Capture | undefined;
export declare function installDatabaseResponseCapture<T extends object>(db: T, schema: Record<string, unknown>, capture?: {
    window: ResponseCaptureWindow;
    roots: WeakSet<object>;
    queries: WeakSet<object>;
    factories: WeakSet<object>;
    clients: WeakSet<object>;
    driverQueries: WeakSet<object>;
    scope: AsyncLocalStorage<Metadata>;
    active: () => boolean;
    expired: () => boolean;
    execute: (action: () => unknown, metadata: Metadata) => unknown;
    flush: () => void;
} | undefined): T;
export {};
//# sourceMappingURL=response-capture.d.ts.map