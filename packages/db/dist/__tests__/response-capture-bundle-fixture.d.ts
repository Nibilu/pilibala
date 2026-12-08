export declare function runBundleProof(): Promise<{
    node: string;
    cases: {
        mode: string;
        driverCalls: number;
        stacks: number;
        events: Record<string, unknown>[];
    }[];
}>;
export declare function measureBundleCapture(mode: string, count: number): Promise<{
    mode: string;
    count: number;
    cpuUsPerQuery: number;
    wallUsPerQuery: number;
    calls: number;
    entries: {
        owner: unknown;
        calls: unknown;
        callers: unknown;
    }[];
}>;
//# sourceMappingURL=response-capture-bundle-fixture.d.ts.map