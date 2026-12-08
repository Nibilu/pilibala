export type WorkSignalDebugOptions = {
    spec?: string;
    defaultSampleEvery?: number;
    maxLinesPerSecond?: number;
    flushIntervalMs?: number;
    sink?: (text: string) => void;
    now?: () => number;
    captureStack?: (entry: Function) => string | undefined;
};
export type WorkSignalDebugFields = Record<string, string | number | boolean | null | undefined>;
export type WorkSignalDebugStack = "none" | "sampled" | "always";
export declare function parseWorkSignalDebugSpec(spec: string | undefined, defaultSampleEvery?: number): Map<string, number>;
export declare function trimWorkSignalStack(stack: string | undefined, frames?: number): string[];
export declare function captureWorkSignalStack(entry: Function): string | undefined;
export declare function createWorkSignalDebug(options?: WorkSignalDebugOptions): {
    readonly enabled: boolean;
    allows(topic: string): boolean;
    signal: (topic: string, hint: string | undefined, entry?: Function) => void;
    event: (topic: string, name: string, fields?: WorkSignalDebugFields, stack?: WorkSignalDebugStack, entry?: Function) => void;
    flush: () => void;
};
export declare const workSignalDebug: {
    readonly enabled: boolean;
    allows(topic: string): boolean;
    signal: (topic: string, hint: string | undefined, entry?: Function) => void;
    event: (topic: string, name: string, fields?: WorkSignalDebugFields, stack?: WorkSignalDebugStack, entry?: Function) => void;
    flush: () => void;
};
//# sourceMappingURL=work-signal-debug.d.ts.map