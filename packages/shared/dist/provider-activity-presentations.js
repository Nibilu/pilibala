export const PROVIDER_ACTIVITY_PRESENTATIONS = {
    "plan.updated": {
        schema: "pilibala.plan.updated.v1",
        idKey: "planId",
        name: "plan",
        summaryKeys: ["explanation"],
    },
    "research.started": {
        schema: "pilibala.research.v1",
        idKey: "researchId",
        name: "research",
        summaryKeys: ["query", "pattern", "url"],
    },
    "research.progressed": {
        schema: "pilibala.research.v1",
        idKey: "researchId",
        name: "research",
        summaryKeys: ["query", "pattern", "url"],
    },
    "research.completed": {
        schema: "pilibala.research.v1",
        idKey: "researchId",
        name: "research",
        summaryKeys: ["query", "pattern", "url"],
    },
    "delegation.started": {
        schema: "pilibala.delegation.v1",
        idKey: "delegationId",
        name: "delegation",
        summaryKeys: ["action"],
    },
    "delegation.updated": {
        schema: "pilibala.delegation.v1",
        idKey: "delegationId",
        name: "delegation",
        summaryKeys: ["action"],
    },
    "delegation.completed": {
        schema: "pilibala.delegation.v1",
        idKey: "delegationId",
        name: "delegation",
        summaryKeys: ["action"],
    },
    "model.route.changed": {
        schema: "pilibala.model.route_changed.v1",
        idKey: "routeId",
        name: "model",
        summaryKeys: ["reason", "effectiveModel"],
    },
    "model.verification.updated": {
        schema: "pilibala.model.verification.v1",
        idKey: "verificationId",
        name: "model",
        summaryKeys: ["summary"],
    },
    "context.compacted": {
        schema: "pilibala.context.compacted.v1",
        idKey: "compactionId",
        name: "context",
        summaryKeys: ["reason"],
    },
    "artifact.viewed": {
        schema: "pilibala.artifact.viewed.v1",
        idKey: "artifactId",
        name: "artifact",
        summaryKeys: ["title", "reference"],
    },
    "artifact.generated": {
        schema: "pilibala.artifact.generated.v1",
        idKey: "artifactId",
        name: "artifact",
        summaryKeys: ["failure", "reference"],
    },
    "review.mode.changed": {
        schema: "pilibala.review.mode_changed.v1",
        idKey: "reviewId",
        name: "review",
        summaryKeys: ["scope", "state"],
    },
    "hook.started": {
        schema: "pilibala.hook.v1",
        idKey: "hookId",
        name: "hook",
        summaryKeys: ["summary", "event"],
    },
    "hook.completed": {
        schema: "pilibala.hook.v1",
        idKey: "hookId",
        name: "hook",
        summaryKeys: ["summary", "event"],
    },
    "memory.citation.referenced": {
        schema: "pilibala.memory.citation.v1",
        idKey: "citationId",
        name: "memory",
        summaryKeys: ["label"],
    },
    "safety.review.started": {
        schema: "pilibala.safety.review.v1",
        idKey: "reviewId",
        name: "safety",
        summaryKeys: ["summary", "decision"],
    },
    "safety.review.completed": {
        schema: "pilibala.safety.review.v1",
        idKey: "reviewId",
        name: "safety",
        summaryKeys: ["summary", "decision"],
    },
    "terminal.input.sent": {
        schema: "pilibala.terminal.input_sent.v1",
        idKey: "executionId",
        name: "terminal",
        summaryKeys: ["inputClass"],
    },
    "wait.started": {
        schema: "pilibala.wait.v1",
        idKey: "waitId",
        name: "wait",
        summaryKeys: ["reason"],
    },
    "wait.completed": {
        schema: "pilibala.wait.v1",
        idKey: "waitId",
        name: "wait",
        summaryKeys: ["reason"],
    },
    "provider.notice.recorded": {
        schema: "pilibala.provider.notice.v1",
        idKey: "noticeId",
        name: "Provider notice",
        summaryKeys: ["summary"],
    },
};
// Provider notices and compaction dividers have their own rows outside a work disclosure.
export const foldableProviderActivities = Object.entries(PROVIDER_ACTIVITY_PRESENTATIONS)
    .filter(([type]) => type !== "provider.notice.recorded" && type !== "context.compacted");
//# sourceMappingURL=provider-activity-presentations.js.map