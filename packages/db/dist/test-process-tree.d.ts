export declare function startTestProcessTree(command: string, args: string[], env: NodeJS.ProcessEnv): {
    stop: (requested?: NodeJS.Signals) => Promise<void>;
    interrupt: () => void;
    wait(): Promise<number>;
};
//# sourceMappingURL=test-process-tree.d.ts.map