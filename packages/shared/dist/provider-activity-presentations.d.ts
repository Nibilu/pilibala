export declare const PROVIDER_ACTIVITY_PRESENTATIONS: {
    readonly "plan.updated": {
        readonly schema: "pilibala.plan.updated.v1";
        readonly idKey: "planId";
        readonly name: "plan";
        readonly summaryKeys: readonly ["explanation"];
    };
    readonly "research.started": {
        readonly schema: "pilibala.research.v1";
        readonly idKey: "researchId";
        readonly name: "research";
        readonly summaryKeys: readonly ["query", "pattern", "url"];
    };
    readonly "research.progressed": {
        readonly schema: "pilibala.research.v1";
        readonly idKey: "researchId";
        readonly name: "research";
        readonly summaryKeys: readonly ["query", "pattern", "url"];
    };
    readonly "research.completed": {
        readonly schema: "pilibala.research.v1";
        readonly idKey: "researchId";
        readonly name: "research";
        readonly summaryKeys: readonly ["query", "pattern", "url"];
    };
    readonly "delegation.started": {
        readonly schema: "pilibala.delegation.v1";
        readonly idKey: "delegationId";
        readonly name: "delegation";
        readonly summaryKeys: readonly ["action"];
    };
    readonly "delegation.updated": {
        readonly schema: "pilibala.delegation.v1";
        readonly idKey: "delegationId";
        readonly name: "delegation";
        readonly summaryKeys: readonly ["action"];
    };
    readonly "delegation.completed": {
        readonly schema: "pilibala.delegation.v1";
        readonly idKey: "delegationId";
        readonly name: "delegation";
        readonly summaryKeys: readonly ["action"];
    };
    readonly "model.route.changed": {
        readonly schema: "pilibala.model.route_changed.v1";
        readonly idKey: "routeId";
        readonly name: "model";
        readonly summaryKeys: readonly ["reason", "effectiveModel"];
    };
    readonly "model.verification.updated": {
        readonly schema: "pilibala.model.verification.v1";
        readonly idKey: "verificationId";
        readonly name: "model";
        readonly summaryKeys: readonly ["summary"];
    };
    readonly "context.compacted": {
        readonly schema: "pilibala.context.compacted.v1";
        readonly idKey: "compactionId";
        readonly name: "context";
        readonly summaryKeys: readonly ["reason"];
    };
    readonly "artifact.viewed": {
        readonly schema: "pilibala.artifact.viewed.v1";
        readonly idKey: "artifactId";
        readonly name: "artifact";
        readonly summaryKeys: readonly ["title", "reference"];
    };
    readonly "artifact.generated": {
        readonly schema: "pilibala.artifact.generated.v1";
        readonly idKey: "artifactId";
        readonly name: "artifact";
        readonly summaryKeys: readonly ["failure", "reference"];
    };
    readonly "review.mode.changed": {
        readonly schema: "pilibala.review.mode_changed.v1";
        readonly idKey: "reviewId";
        readonly name: "review";
        readonly summaryKeys: readonly ["scope", "state"];
    };
    readonly "hook.started": {
        readonly schema: "pilibala.hook.v1";
        readonly idKey: "hookId";
        readonly name: "hook";
        readonly summaryKeys: readonly ["summary", "event"];
    };
    readonly "hook.completed": {
        readonly schema: "pilibala.hook.v1";
        readonly idKey: "hookId";
        readonly name: "hook";
        readonly summaryKeys: readonly ["summary", "event"];
    };
    readonly "memory.citation.referenced": {
        readonly schema: "pilibala.memory.citation.v1";
        readonly idKey: "citationId";
        readonly name: "memory";
        readonly summaryKeys: readonly ["label"];
    };
    readonly "safety.review.started": {
        readonly schema: "pilibala.safety.review.v1";
        readonly idKey: "reviewId";
        readonly name: "safety";
        readonly summaryKeys: readonly ["summary", "decision"];
    };
    readonly "safety.review.completed": {
        readonly schema: "pilibala.safety.review.v1";
        readonly idKey: "reviewId";
        readonly name: "safety";
        readonly summaryKeys: readonly ["summary", "decision"];
    };
    readonly "terminal.input.sent": {
        readonly schema: "pilibala.terminal.input_sent.v1";
        readonly idKey: "executionId";
        readonly name: "terminal";
        readonly summaryKeys: readonly ["inputClass"];
    };
    readonly "wait.started": {
        readonly schema: "pilibala.wait.v1";
        readonly idKey: "waitId";
        readonly name: "wait";
        readonly summaryKeys: readonly ["reason"];
    };
    readonly "wait.completed": {
        readonly schema: "pilibala.wait.v1";
        readonly idKey: "waitId";
        readonly name: "wait";
        readonly summaryKeys: readonly ["reason"];
    };
    readonly "provider.notice.recorded": {
        readonly schema: "pilibala.provider.notice.v1";
        readonly idKey: "noticeId";
        readonly name: "Provider notice";
        readonly summaryKeys: readonly ["summary"];
    };
};
export type ProviderActivityEventType = keyof typeof PROVIDER_ACTIVITY_PRESENTATIONS;
export declare const foldableProviderActivities: [string, {
    readonly schema: "pilibala.plan.updated.v1";
    readonly idKey: "planId";
    readonly name: "plan";
    readonly summaryKeys: readonly ["explanation"];
} | {
    readonly schema: "pilibala.research.v1";
    readonly idKey: "researchId";
    readonly name: "research";
    readonly summaryKeys: readonly ["query", "pattern", "url"];
} | {
    readonly schema: "pilibala.research.v1";
    readonly idKey: "researchId";
    readonly name: "research";
    readonly summaryKeys: readonly ["query", "pattern", "url"];
} | {
    readonly schema: "pilibala.research.v1";
    readonly idKey: "researchId";
    readonly name: "research";
    readonly summaryKeys: readonly ["query", "pattern", "url"];
} | {
    readonly schema: "pilibala.delegation.v1";
    readonly idKey: "delegationId";
    readonly name: "delegation";
    readonly summaryKeys: readonly ["action"];
} | {
    readonly schema: "pilibala.delegation.v1";
    readonly idKey: "delegationId";
    readonly name: "delegation";
    readonly summaryKeys: readonly ["action"];
} | {
    readonly schema: "pilibala.delegation.v1";
    readonly idKey: "delegationId";
    readonly name: "delegation";
    readonly summaryKeys: readonly ["action"];
} | {
    readonly schema: "pilibala.model.route_changed.v1";
    readonly idKey: "routeId";
    readonly name: "model";
    readonly summaryKeys: readonly ["reason", "effectiveModel"];
} | {
    readonly schema: "pilibala.model.verification.v1";
    readonly idKey: "verificationId";
    readonly name: "model";
    readonly summaryKeys: readonly ["summary"];
} | {
    readonly schema: "pilibala.context.compacted.v1";
    readonly idKey: "compactionId";
    readonly name: "context";
    readonly summaryKeys: readonly ["reason"];
} | {
    readonly schema: "pilibala.artifact.viewed.v1";
    readonly idKey: "artifactId";
    readonly name: "artifact";
    readonly summaryKeys: readonly ["title", "reference"];
} | {
    readonly schema: "pilibala.artifact.generated.v1";
    readonly idKey: "artifactId";
    readonly name: "artifact";
    readonly summaryKeys: readonly ["failure", "reference"];
} | {
    readonly schema: "pilibala.review.mode_changed.v1";
    readonly idKey: "reviewId";
    readonly name: "review";
    readonly summaryKeys: readonly ["scope", "state"];
} | {
    readonly schema: "pilibala.hook.v1";
    readonly idKey: "hookId";
    readonly name: "hook";
    readonly summaryKeys: readonly ["summary", "event"];
} | {
    readonly schema: "pilibala.hook.v1";
    readonly idKey: "hookId";
    readonly name: "hook";
    readonly summaryKeys: readonly ["summary", "event"];
} | {
    readonly schema: "pilibala.memory.citation.v1";
    readonly idKey: "citationId";
    readonly name: "memory";
    readonly summaryKeys: readonly ["label"];
} | {
    readonly schema: "pilibala.safety.review.v1";
    readonly idKey: "reviewId";
    readonly name: "safety";
    readonly summaryKeys: readonly ["summary", "decision"];
} | {
    readonly schema: "pilibala.safety.review.v1";
    readonly idKey: "reviewId";
    readonly name: "safety";
    readonly summaryKeys: readonly ["summary", "decision"];
} | {
    readonly schema: "pilibala.terminal.input_sent.v1";
    readonly idKey: "executionId";
    readonly name: "terminal";
    readonly summaryKeys: readonly ["inputClass"];
} | {
    readonly schema: "pilibala.wait.v1";
    readonly idKey: "waitId";
    readonly name: "wait";
    readonly summaryKeys: readonly ["reason"];
} | {
    readonly schema: "pilibala.wait.v1";
    readonly idKey: "waitId";
    readonly name: "wait";
    readonly summaryKeys: readonly ["reason"];
} | {
    readonly schema: "pilibala.provider.notice.v1";
    readonly idKey: "noticeId";
    readonly name: "Provider notice";
    readonly summaryKeys: readonly ["summary"];
}][];
//# sourceMappingURL=provider-activity-presentations.d.ts.map