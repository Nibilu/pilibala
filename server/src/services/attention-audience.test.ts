import { describe, expect, it } from "vitest";
import {
  audienceMatchesView,
  escalateStaleAudience,
  resolveAttentionAudience,
  type AttentionAudienceInput,
  type IssueAudienceContext,
} from "./attention.js";

const EMPTY_CTX: IssueAudienceContext = {
  conversationUserId: null,
  assigneeUserId: null,
  instigatorUserId: null,
};

function input(overrides: Partial<AttentionAudienceInput> = {}): AttentionAudienceInput {
  return { issueId: "issue-1", ...overrides };
}

function ctx(overrides: Partial<IssueAudienceContext> = {}): IssueAudienceContext {
  return { ...EMPTY_CTX, ...overrides };
}

describe("resolveAttentionAudience — audience steps (PAP-749 plan §1, Rule 2)", () => {
  it("routes an explicit user addressee to that user (step 1)", () => {
    expect(resolveAttentionAudience(input({ addresseeUserId: "scott" }), ctx({ instigatorUserId: "dotta" })))
      .toEqual({ kind: "user", userId: "scott", reason: "addressee" });
  });

  it("routes ownerless agent-chain cards to the agent's owner user before the project ladder (AMB-534)", () => {
    expect(resolveAttentionAudience(input({ agentOwnerUserId: "ting" }), ctx({ projectOwnerUserId: "mgr" })))
      .toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
  });

  it("falls back down the project ladder: decision owner → personal owner → company default (AMB-534)", () => {
    expect(resolveAttentionAudience(input({}), ctx({ projectOwnerUserId: "mgr" })))
      .toEqual({ kind: "user", userId: "mgr", reason: "project_owner" });
    expect(resolveAttentionAudience(input({}), ctx({ personalOwnerUserId: "own" })))
      .toEqual({ kind: "user", userId: "own", reason: "project_personal_owner" });
    expect(resolveAttentionAudience(input({}), ctx({}), { defaultDecisionOwnerUserId: "admin" }))
      .toEqual({ kind: "user", userId: "admin", reason: "escalation_owner" });
  });

  it("self-system cards ride the same ladder as every card: creator first, company default last (AMB-534, AMB-536, AMB-538)", () => {
    // Dev: the capable creator hop fires before the configured company default.
    expect(resolveAttentionAudience(
      input({ selfSystem: true, agentOwnerUserId: "ting" }),
      ctx({ projectOwnerUserId: "mgr" }),
      { defaultDecisionOwnerUserId: "admin" },
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
    // No creator hop (none passed) -> project decision owner, then the default.
    expect(resolveAttentionAudience(
      input({ selfSystem: true }),
      ctx({ projectOwnerUserId: "mgr" }),
      { defaultDecisionOwnerUserId: "admin" },
    )).toEqual({ kind: "user", userId: "mgr", reason: "project_owner" });
    expect(resolveAttentionAudience(
      input({ selfSystem: true }),
      ctx({}),
      { defaultDecisionOwnerUserId: "admin" },
    )).toEqual({ kind: "user", userId: "admin", reason: "escalation_owner" });
    // Nobody anywhere on the ladder → the claimable pool (was Company-only).
    expect(resolveAttentionAudience(input({ selfSystem: true }), ctx({})))
      .toEqual({ kind: "pool", userId: null, reason: "none" });
  });

  it("issue-chain humans still outrank the agent owner (AMB-534)", () => {
    expect(resolveAttentionAudience(input({ agentOwnerUserId: "ting", requestedByUserId: "scott" }), ctx({})))
      .toEqual({ kind: "user", userId: "scott", reason: "requester" });
    expect(resolveAttentionAudience(input({ agentOwnerUserId: "ting" }), ctx({ assigneeUserId: "scott" })))
      .toEqual({ kind: "user", userId: "scott", reason: "assignee" });
  });

  it("routes an approval to its requester", () => {
    expect(resolveAttentionAudience(input({ requestedByUserId: "scott" }), null))
      .toEqual({ kind: "user", userId: "scott", reason: "requester" });
  });

  it("routes a blocker/recovery card to its named user owner", () => {
    expect(resolveAttentionAudience(input({ ownerUserId: "scott" }), null))
      .toEqual({ kind: "user", userId: "scott", reason: "assignee" });
  });

  it("routes a chat card to the conversation user (step 2)", () => {
    expect(resolveAttentionAudience(input(), ctx({ conversationUserId: "scott" })))
      .toEqual({ kind: "user", userId: "scott", reason: "conversation" });
  });

  it("routes a review to its current human participant (step 3)", () => {
    expect(resolveAttentionAudience(input({ reviewParticipantUserId: "scott" }), ctx({ assigneeUserId: "dotta" })))
      .toEqual({ kind: "user", userId: "scott", reason: "reviewer" });
  });

  it("routes to the human assignee when no participant is named (step 3)", () => {
    expect(resolveAttentionAudience(input(), ctx({ assigneeUserId: "scott" })))
      .toEqual({ kind: "user", userId: "scott", reason: "assignee" });
  });

  it("routes to the instigator of the originating human work (step 4)", () => {
    expect(resolveAttentionAudience(input(), ctx({ instigatorUserId: "scott" })))
      .toEqual({ kind: "user", userId: "scott", reason: "instigator" });
  });

  it("sends company-operations alerts to the Company view", () => {
    expect(resolveAttentionAudience(input({ issueId: null, companyScoped: true }), null))
      .toEqual({ kind: "company", userId: null, reason: "none" });
  });

  it("sends a card with no owner to the claimable Unassigned pool (step 6)", () => {
    expect(resolveAttentionAudience(input(), EMPTY_CTX))
      .toEqual({ kind: "pool", userId: null, reason: "none" });
  });
});

describe("resolveAttentionAudience — precedence", () => {
  it("an explicit addressee beats every chain signal", () => {
    expect(resolveAttentionAudience(
      input({ addresseeUserId: "scott", requestedByUserId: "dotta", reviewParticipantUserId: "riley" }),
      ctx({ conversationUserId: "dotta", assigneeUserId: "riley", instigatorUserId: "dotta" }),
    )).toMatchObject({ userId: "scott", reason: "addressee" });
  });

  it("the conversation user beats a reviewer, assignee, and instigator", () => {
    expect(resolveAttentionAudience(
      input({ reviewParticipantUserId: "riley" }),
      ctx({ conversationUserId: "scott", assigneeUserId: "riley", instigatorUserId: "dotta" }),
    )).toMatchObject({ userId: "scott", reason: "conversation" });
  });

  it("a reviewer beats the assignee and the instigator", () => {
    expect(resolveAttentionAudience(
      input({ reviewParticipantUserId: "scott" }),
      ctx({ assigneeUserId: "riley", instigatorUserId: "dotta" }),
    )).toMatchObject({ userId: "scott", reason: "reviewer" });
  });

  it("the assignee beats the instigator", () => {
    expect(resolveAttentionAudience(
      input(),
      ctx({ assigneeUserId: "scott", instigatorUserId: "dotta" }),
    )).toMatchObject({ userId: "scott", reason: "assignee" });
  });
});

describe("resolveAttentionAudience — default decision owner (PAP-749 task 1d-lite, step 5)", () => {
  it("routes an ownerless card to the company default decision owner", () => {
    expect(resolveAttentionAudience(input(), EMPTY_CTX, { defaultDecisionOwnerUserId: "scott" }))
      .toEqual({ kind: "user", userId: "scott", reason: "escalation_owner" });
  });

  it("falls back to Unassigned when no default decision owner is set", () => {
    expect(resolveAttentionAudience(input(), EMPTY_CTX, { defaultDecisionOwnerUserId: null }))
      .toEqual({ kind: "pool", userId: null, reason: "none" });
    // Omitting the config entirely behaves the same as an unset owner.
    expect(resolveAttentionAudience(input(), EMPTY_CTX))
      .toEqual({ kind: "pool", userId: null, reason: "none" });
  });

  it("does not override an earlier chain step with the default owner", () => {
    // A card that already resolves to a person keeps that person; the default
    // owner only catches cards that would otherwise fall through to the pool.
    expect(resolveAttentionAudience(
      input({ addresseeUserId: "dotta" }),
      ctx({ instigatorUserId: "riley" }),
      { defaultDecisionOwnerUserId: "scott" },
    )).toEqual({ kind: "user", userId: "dotta", reason: "addressee" });
    expect(resolveAttentionAudience(
      input(),
      ctx({ instigatorUserId: "riley" }),
      { defaultDecisionOwnerUserId: "scott" },
    )).toEqual({ kind: "user", userId: "riley", reason: "instigator" });
  });

  it("never pulls a company-operations alert onto the default owner", () => {
    expect(resolveAttentionAudience(
      input({ issueId: null, companyScoped: true }),
      null,
      { defaultDecisionOwnerUserId: "scott" },
    )).toEqual({ kind: "company", userId: null, reason: "none" });
  });

  it("the default owner's card lands in that user's `mine` view, not Unassigned", () => {
    const audience = resolveAttentionAudience(input(), EMPTY_CTX, { defaultDecisionOwnerUserId: "scott" });
    expect(audienceMatchesView(audience, "mine", "scott")).toBe(true);
    expect(audienceMatchesView(audience, "unassigned", "scott")).toBe(false);
    expect(audienceMatchesView(audience, "company", "scott")).toBe(false);
  });
});

describe("resolveAttentionAudience — project and budget owners (PAP-749 task 1d)", () => {
  it("routes an ownerless card to its project's decision owner before the company default", () => {
    expect(resolveAttentionAudience(input(), ctx({ projectOwnerUserId: "riley" }), { defaultDecisionOwnerUserId: "scott" }))
      .toEqual({ kind: "user", userId: "riley", reason: "project_owner" });
  });

  it("keeps earlier chain steps ahead of the project owner", () => {
    expect(resolveAttentionAudience(input(), ctx({ instigatorUserId: "dotta", projectOwnerUserId: "riley" })))
      .toEqual({ kind: "user", userId: "dotta", reason: "instigator" });
  });

  it("falls back to the default decision owner, then Unassigned, without a project owner", () => {
    expect(resolveAttentionAudience(input(), ctx({ projectOwnerUserId: null }), { defaultDecisionOwnerUserId: "scott" }))
      .toEqual({ kind: "user", userId: "scott", reason: "escalation_owner" });
    expect(resolveAttentionAudience(input(), ctx({ projectOwnerUserId: null })))
      .toEqual({ kind: "pool", userId: null, reason: "none" });
  });

  it("gives a budget hard stop to the budget owner and keeps it in Company", () => {
    const audience = resolveAttentionAudience(
      input({ issueId: null, companyScoped: true, escalatesToBudgetOwner: true }),
      null,
      { budgetOwnerUserId: "scott", defaultDecisionOwnerUserId: "dotta" },
    );
    expect(audience).toEqual({ kind: "user", userId: "scott", reason: "budget_owner", alsoInCompany: true });
    expect(audienceMatchesView(audience, "mine", "scott")).toBe(true);
    expect(audienceMatchesView(audience, "mine", "dotta")).toBe(false);
    // Critical incidents always show in Company, for every operator (Rule 3).
    expect(audienceMatchesView(audience, "company", "scott")).toBe(true);
    expect(audienceMatchesView(audience, "company", "dotta")).toBe(true);
    expect(audienceMatchesView(audience, "unassigned", "dotta")).toBe(false);
  });

  it("leaves a budget hard stop in Company only when no budget owner is set", () => {
    expect(resolveAttentionAudience(
      input({ issueId: null, companyScoped: true, escalatesToBudgetOwner: true }),
      null,
      { defaultDecisionOwnerUserId: "dotta" },
    )).toEqual({ kind: "company", userId: null, reason: "none" });
  });

  it("never gives other company alerts to the budget owner", () => {
    expect(resolveAttentionAudience(
      input({ issueId: null, companyScoped: true }),
      null,
      { budgetOwnerUserId: "scott" },
    )).toEqual({ kind: "company", userId: null, reason: "none" });
  });

  it("escalates a required card waiting 30 days to its project owner, then the default owner", () => {
    const now = Date.parse("2026-10-30T00:00:00Z");
    const since = new Date(now - 31 * 86_400_000);
    const audience = { kind: "user" as const, userId: "dotta", reason: "requester" as const };
    expect(escalateStaleAudience({
      audience, since, required: true, now,
      companyConfig: { defaultDecisionOwnerUserId: "scott" },
      ctx: ctx({ projectOwnerUserId: "riley" }),
    })).toEqual({ kind: "user", userId: "riley", reason: "project_owner" });
    expect(escalateStaleAudience({
      audience, since, required: true, now,
      companyConfig: { defaultDecisionOwnerUserId: "scott" },
      ctx: ctx(),
    })).toEqual({ kind: "user", userId: "scott", reason: "escalation_owner" });
    expect(escalateStaleAudience({ audience, since, required: true, now, ctx: ctx() }))
      .toEqual({ kind: "company", userId: null, reason: "none" });
  });
});

describe("resolveAttentionAudience — creator permission gate + self-system routing mode (AMB-538, AMB-539)", () => {
  it("the capability gate arms only for self-system cards — every other card escalates to its creator regardless of role", () => {
    // Self-system + capable creator (active non-viewer member) -> the hop fires.
    expect(resolveAttentionAudience(
      input({ selfSystem: true, agentOwnerUserId: "ting" }), ctx({}), { decisionCapableUserIds: new Set(["ting"]) },
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
    // Self-system + incapable creator (viewer / archived) -> hop skipped, ladder continues.
    expect(resolveAttentionAudience(
      input({ selfSystem: true, agentOwnerUserId: "ting" }), ctx({ projectOwnerUserId: "mgr" }), { decisionCapableUserIds: new Set() },
    )).toEqual({ kind: "user", userId: "mgr", reason: "project_owner" });
    expect(resolveAttentionAudience(
      input({ selfSystem: true, agentOwnerUserId: "ting" }), ctx({}), { decisionCapableUserIds: new Set() },
    )).toEqual({ kind: "pool", userId: null, reason: "none" });
    // Capability set not loaded (legacy callers / unit tests) -> gate not armed.
    expect(resolveAttentionAudience(
      input({ selfSystem: true, agentOwnerUserId: "ting" }), ctx({}),
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
    // AMB-539: a NON-self-system card escalates to its creator even when the
    // creator could not decide a platform edit (viewer creators approve
    // low-risk operations like web views and small test scripts).
    expect(resolveAttentionAudience(
      input({ agentOwnerUserId: "viewer-creator" }), ctx({}), { decisionCapableUserIds: new Set() },
    )).toEqual({ kind: "user", userId: "viewer-creator", reason: "agent_owner" });
  });

  it("with creator routing off, a self-system card keeps the company tier and never reaches the creator", () => {
    process.env.PILIBALA_SELF_SYSTEM_CREATOR_ROUTING = "false";
    try {
      expect(resolveAttentionAudience(
        input({ selfSystem: true, agentOwnerUserId: "ting" }), ctx({}), { defaultDecisionOwnerUserId: "admin" },
      )).toEqual({ kind: "user", userId: "admin", reason: "self_system_company_owner", alsoInCompany: true });
      expect(resolveAttentionAudience(
        input({ selfSystem: true, agentOwnerUserId: "ting" }), ctx({}),
      )).toEqual({ kind: "company", userId: null, reason: "self_system_unowned" });
    } finally {
      delete process.env.PILIBALA_SELF_SYSTEM_CREATOR_ROUTING;
    }
  });

  it("PILIBALA_SELF_SYSTEM_CREATOR_ROUTING=true opts the company tier back out even when the default would be off", () => {
    process.env.PILIBALA_SELF_SYSTEM_CREATOR_ROUTING = "true";
    try {
      expect(resolveAttentionAudience(
        input({ selfSystem: true, agentOwnerUserId: "ting" }), ctx({}), { defaultDecisionOwnerUserId: "admin" },
      )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
    } finally {
      delete process.env.PILIBALA_SELF_SYSTEM_CREATOR_ROUTING;
    }
  });

  it("with creator routing off, a self-system alert stays in Company (no ladder hop)", () => {
    process.env.PILIBALA_SELF_SYSTEM_CREATOR_ROUTING = "false";
    try {
      expect(resolveAttentionAudience(
        input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting", selfSystem: true }),
        EMPTY_CTX,
      )).toEqual({ kind: "company", userId: null, reason: "none" });
    } finally {
      delete process.env.PILIBALA_SELF_SYSTEM_CREATOR_ROUTING;
    }
  });
});

describe("resolveAttentionAudience — alert personalization + irreversible gate (AMB-545, AMB-546)", () => {
  it("a failed run on human-created work reaches the instigator, still visible in Company (AMB-545)", () => {
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true }),
      ctx({ instigatorUserId: "author" }),
    )).toEqual({ kind: "user", userId: "author", reason: "instigator", alsoInCompany: true });
    // ownerless chains keep the AMB-532 R3 ladder (this is covered by its own tests).
  });

  it("an irreversible card escalates only to a creator who may operate (AMB-546)", () => {
    // operator+ creator -> the hop fires.
    expect(resolveAttentionAudience(
      input({ agentOwnerUserId: "ting", irreversible: true }), ctx({}),
      { decisionCapableUserIds: new Set(["ting"]), irreversibleCapableUserIds: new Set(["ting"]) },
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
    // viewer/member creator -> hop skipped, ladder continues.
    expect(resolveAttentionAudience(
      input({ agentOwnerUserId: "ting", irreversible: true }), ctx({ projectOwnerUserId: "mgr" }),
      { irreversibleCapableUserIds: new Set(["boss"]) },
    )).toEqual({ kind: "user", userId: "mgr", reason: "project_owner" });
    // capability set not loaded -> gate not armed (legacy callers).
    expect(resolveAttentionAudience(
      input({ agentOwnerUserId: "ting", irreversible: true }), ctx({}),
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
    // non-irreversible cards are unaffected by the operator set.
    expect(resolveAttentionAudience(
      input({ agentOwnerUserId: "ting" }), ctx({}),
      { irreversibleCapableUserIds: new Set() },
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
  });
});

describe("resolveAttentionAudience — forbidden routing signals", () => {
  // `responsibleUserId`, the routine creator, the connected account, the agent
  // owner, and a manual routine starter are deliberately not inputs, so a card
  // whose only human signal would be one of them resolves to Unassigned, never
  // to a person (PAP-749 plan §1, Rule 2).
  it("does not route a card that has no addressee/owner/participant/instigator", () => {
    expect(resolveAttentionAudience(input(), EMPTY_CTX))
      .toEqual({ kind: "pool", userId: null, reason: "none" });
  });

  it("ignores a falsy owner/addressee rather than inventing a user", () => {
    expect(resolveAttentionAudience(
      input({ addresseeUserId: null, requestedByUserId: null, ownerUserId: null }),
      EMPTY_CTX,
    )).toEqual({ kind: "pool", userId: null, reason: "none" });
  });
});

describe("audienceMatchesView (PAP-749 plan §1, Rule 3)", () => {
  const userAudience = { kind: "user" as const, userId: "scott", reason: "addressee" as const };
  const otherUserAudience = { kind: "user" as const, userId: "dotta", reason: "instigator" as const };
  const poolAudience = { kind: "pool" as const, userId: null, reason: "none" as const };
  const companyAudience = { kind: "company" as const, userId: null, reason: "none" as const };

  it("`all` keeps every audience (the pre-PAP-749 superset)", () => {
    for (const audience of [userAudience, otherUserAudience, poolAudience, companyAudience]) {
      expect(audienceMatchesView(audience, "all", "scott")).toBe(true);
    }
  });

  it("`mine` keeps only the requesting user's cards", () => {
    expect(audienceMatchesView(userAudience, "mine", "scott")).toBe(true);
    expect(audienceMatchesView(otherUserAudience, "mine", "scott")).toBe(false);
    expect(audienceMatchesView(poolAudience, "mine", "scott")).toBe(false);
    expect(audienceMatchesView(companyAudience, "mine", "scott")).toBe(false);
  });

  it("`mine` keeps nothing when the requesting user is unknown", () => {
    expect(audienceMatchesView(userAudience, "mine", null)).toBe(false);
  });

  it("`unassigned` keeps only pool cards", () => {
    expect(audienceMatchesView(poolAudience, "unassigned", "scott")).toBe(true);
    expect(audienceMatchesView(userAudience, "unassigned", "scott")).toBe(false);
    expect(audienceMatchesView(companyAudience, "unassigned", "scott")).toBe(false);
  });

  it("`company` keeps only company-operations cards", () => {
    expect(audienceMatchesView(companyAudience, "company", "scott")).toBe(true);
    expect(audienceMatchesView(poolAudience, "company", "scott")).toBe(false);
    expect(audienceMatchesView(userAudience, "company", "scott")).toBe(false);
  });
});

describe("ladderFallback — ownerless-chain alerts find a person before Company (AMB-532 R3)", () => {
  it("routes an ownerless chain's failed run to the agent's creator, still visible in Company", () => {
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting" }),
      EMPTY_CTX,
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner", alsoInCompany: true });
  });

  it("keeps a company-scoped default when the ladder finds nobody", () => {
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true }),
      EMPTY_CTX,
    )).toEqual({ kind: "company", userId: null, reason: "none" });
  });

  it("falls through the ladder: project decision owner → personal owner → company default", () => {
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true }), ctx({ projectOwnerUserId: "mgr" }),
    )).toEqual({ kind: "user", userId: "mgr", reason: "project_owner", alsoInCompany: true });
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true }), ctx({ personalOwnerUserId: "own" }),
    )).toEqual({ kind: "user", userId: "own", reason: "project_personal_owner", alsoInCompany: true });
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true }), EMPTY_CTX,
      { defaultDecisionOwnerUserId: "admin" },
    )).toEqual({ kind: "user", userId: "admin", reason: "escalation_owner", alsoInCompany: true });
  });

  it("a chain with a human requester/reviewer keeps the Company default; the instigator personally holds failed runs (AMB-545)", () => {
    // AMB-545: the instigator (the task's human author) personally holds the
    // failed-run alert with Company beside it; assignee/reviewer/requester
    // chains keep the Company-only default (their humans are not the author).
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting" }),
      ctx({ instigatorUserId: "scott" }),
    )).toEqual({ kind: "user", userId: "scott", reason: "instigator", alsoInCompany: true });
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting" }),
      ctx({ assigneeUserId: "scott" }),
    )).toEqual({ kind: "company", userId: null, reason: "none" });
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting" }),
      ctx({ projectOwnerUserId: "mgr" }),
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner", alsoInCompany: true });
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting", requestedByUserId: "scott" }),
      EMPTY_CTX,
    )).toEqual({ kind: "company", userId: null, reason: "none" });
  });

  it("self-system alerts ride the same ladder in dev: capable creator first, configured default last (AMB-538)", () => {
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting", selfSystem: true }),
      EMPTY_CTX,
      { defaultDecisionOwnerUserId: "admin" },
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner", alsoInCompany: true });
    // No company default configured: the ladder's agent-owner hop evaluates
    // instead of leaving the alert Company-only (AMB-536).
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting", selfSystem: true }),
      EMPTY_CTX,
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner", alsoInCompany: true });
    // An incapable creator skips the hop; the configured company default is
    // the next rung (escalation_owner), still pinned to Company (alert lane).
    expect(resolveAttentionAudience(
      input({ companyScoped: true, ladderFallback: true, agentOwnerUserId: "ting", selfSystem: true }),
      EMPTY_CTX,
      { defaultDecisionOwnerUserId: "admin", decisionCapableUserIds: new Set() },
    )).toEqual({ kind: "user", userId: "admin", reason: "escalation_owner", alsoInCompany: true });
  });

  it("without ladderFallback the flag is inert — company stays company", () => {
    expect(resolveAttentionAudience(
      input({ companyScoped: true, agentOwnerUserId: "ting" }),
      EMPTY_CTX,
    )).toEqual({ kind: "company", userId: null, reason: "none" });
  });

  it("a provider-limited run (not company-scoped) reaches the agent owner via the plain ladder", () => {
    expect(resolveAttentionAudience(
      input({ companyScoped: false, agentOwnerUserId: "ting" }),
      EMPTY_CTX,
    )).toEqual({ kind: "user", userId: "ting", reason: "agent_owner" });
  });
});
