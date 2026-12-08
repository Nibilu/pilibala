import { type AgentIdentityPolicy, type BoardEventView, type ChannelView, type ClientScopes, type HeadlessIssueView } from "../headless/index.js";
export interface InMemoryBackendOptions {
    companyId?: string;
    companyName?: string;
    companyPrefix?: string;
    agentIdentityPolicy?: AgentIdentityPolicy;
    initialTimeMs?: number;
}
interface StoredAgent {
    id: string;
    name: string;
    role: string;
    apiKey: string;
}
interface StoredBoardToken {
    token: string;
    userId: string;
    lockedProfile?: string;
    scopes?: ClientScopes;
}
interface StoredProject {
    id: string;
    slug: string;
    name: string;
}
export interface InMemoryPilibalaBackend {
    fetch: typeof globalThis.fetch;
    companyId: string;
    companyPrefix: string;
    advanceTime(ms: number): number;
    nowMs(): number;
    expireLeases(): BoardEventView[];
    setPolicy(policy: AgentIdentityPolicy): void;
    seedAgent(input: {
        id?: string;
        name: string;
        role?: string;
        apiKey: string;
    }): StoredAgent;
    seedBoardToken(input: StoredBoardToken): void;
    seedProject(input: {
        id?: string;
        slug: string;
        name?: string;
    }): StoredProject;
    getState(): {
        channels: ChannelView[];
        issues: HeadlessIssueView[];
        events: BoardEventView[];
    };
}
export declare function createInMemoryPilibalaBackend(opts?: InMemoryBackendOptions): InMemoryPilibalaBackend;
export {};
//# sourceMappingURL=memory-backend.d.ts.map