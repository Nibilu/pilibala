import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, chatConversations, chatEndpoints, chatPublications, companies, createDb, heartbeatRuns, issueComments, issues, toolApplications, toolConnections } from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "../../__tests__/helpers/embedded-postgres.js";
import {
  chatDeliveryCommentCountsAsDisposition,
  hasChatConversationDelivery,
} from "./chat-delivery-disposition.js";

const support = await getEmbeddedPostgresTestSupport();
const companyId = "32000000-0000-4000-8000-000000000001";
const agentId = "32000000-0000-4000-8000-000000000002";
const issueId = "32000000-0000-4000-8000-000000000003";
const endpointId = "32000000-0000-4000-8000-000000000004";
const conversationId = "32000000-0000-4000-8000-000000000005";
const stampedRunId = "32000000-0000-4000-8000-000000000006";
const mirrorOnlyRunId = "32000000-0000-4000-8000-000000000007";
const mirrorRunId = "32000000-0000-4000-8000-000000000008";
const mirrorCommentId = "32000000-0000-4000-8000-000000000009";
const stampedCommentId = "32000000-0000-4000-8000-00000000000a";
const mirrorOnlyCommentId = "32000000-0000-4000-8000-00000000000b";

describe.skipIf(!support.supported)("chat conversation delivery disposition (R14, AMB-477)", () => {
  let temporary: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;

  beforeAll(async () => {
    temporary = await startEmbeddedPostgresTestDatabase("pilibala-chat-delivery-");
    db = createDb(temporary.connectionString);
    await db.insert(companies).values({ id: companyId, name: "Delivery", issuePrefix: "DEL" });
    await db.insert(agents).values({ id: agentId, companyId, name: "Delivery agent" });
    await db.insert(issues).values({ id: issueId, companyId, title: "Chat delivery" });
    const connectionId = randomUUID();
    const applicationId = randomUUID();
    await db.insert(toolApplications).values({
      id: applicationId, companyId, applicationKey: `chat:discord:${endpointId}`,
      name: "pili22 discord", type: "chat", status: "active",
    });
    await db.insert(toolConnections).values({
      id: connectionId, companyId, applicationId, name: "pili22",
      uid: `chat-discord-${endpointId}`, connectionPurpose: "channel",
      transport: "chat_sdk", status: "active", enabled: true,
    });
    await db.insert(chatEndpoints).values({
      id: endpointId, companyId, connectionId, provider: "discord",
      publicId: "pili22", assignedAgentId: agentId, status: "active",
    });
    await db.insert(chatConversations).values({
      id: conversationId, companyId, endpointId, issueId,
      externalConversationId: "dm-1", externalLabel: "DM", state: "active",
    });
    await db.insert(heartbeatRuns).values([
      { id: stampedRunId, companyId, agentId, issueId, scopeKind: "issue", status: "succeeded" },
      { id: mirrorOnlyRunId, companyId, agentId, issueId, scopeKind: "issue", status: "succeeded" },
      { id: mirrorRunId, companyId, agentId, issueId, scopeKind: "issue", status: "succeeded" },
    ]);
    // AMB-477 recorded forms. The run-final mirror the hermes lane always
    // writes (internal_agent_write) must NOT count on its own; the comment the
    // control plane presented to the conversation carries the stamp.
    await db.insert(issueComments).values([
      {
        id: mirrorCommentId, companyId, issueId, authorType: "agent", authorAgentId: agentId,
        body: "收到 DM 01。…", createdByRunId: mirrorRunId,
        metadata: { authorizationReason: "internal_agent_write", presentation: { surface: "chat" } },
      },
      {
        id: stampedCommentId, companyId, issueId, authorType: "agent", authorAgentId: agentId,
        body: "Hello from akaaaa! 👋", createdByRunId: stampedRunId,
        metadata: { authorizationReason: "allow_chat_run_presentation" },
      },
      {
        id: mirrorOnlyCommentId, companyId, issueId, authorType: "agent", authorAgentId: agentId,
        body: "run-final mirror", createdByRunId: mirrorOnlyRunId,
        metadata: { authorizationReason: "internal_agent_write" },
      },
    ]);
  });

  afterAll(async () => {
    await temporary?.cleanup();
  });

  it("accepts a chat-presentation-stamped run comment (AMB-477 form 1)", async () => {
    expect(await hasChatConversationDelivery(db, { companyId, issueId, runId: stampedRunId })).toBe(true);
  });

  it("accepts a mirror comment whose chat publication reached published (AMB-477 form 2)", async () => {
    await db.insert(chatPublications).values({
      id: "32000000-0000-4000-8000-00000000000c", companyId, endpointId, conversationId, issueId,
      commentId: mirrorCommentId, idempotencyKey: `run:${mirrorRunId}:completed:${endpointId}`,
      payload: { text: "收到 DM 01。…", classification: "external", source: "safe_milestone" },
      state: "published",
    });
    expect(await hasChatConversationDelivery(db, { companyId, issueId, runId: mirrorRunId })).toBe(true);
  });

  it("never accepts the run-final mirror comment alone", async () => {
    expect(await hasChatConversationDelivery(db, { companyId, issueId, runId: mirrorOnlyRunId })).toBe(false);
  });

  it("does not accept a publication that never reached published", async () => {
    await db.insert(chatPublications).values({
      id: "32000000-0000-4000-8000-00000000000d", companyId, endpointId, conversationId, issueId,
      commentId: mirrorOnlyCommentId, idempotencyKey: `run:${mirrorOnlyRunId}:working:${endpointId}`,
      payload: { text: "working", classification: "external", source: "safe_milestone" },
      state: "pending",
    });
    expect(await hasChatConversationDelivery(db, { companyId, issueId, runId: mirrorOnlyRunId })).toBe(false);
  });

  it("stops counting a deleted stamped comment", async () => {
    await db.update(issueComments).set({ deletedAt: new Date() }).where(eq(issueComments.id, stampedCommentId));
    expect(await hasChatConversationDelivery(db, { companyId, issueId, runId: stampedRunId })).toBe(false);
  });

  it("keeps the run-final mirror unrecognized at the predicate level", () => {
    expect(chatDeliveryCommentCountsAsDisposition({
      authorType: "agent", deletedAt: null, authorizationReason: "allow_chat_run_presentation",
    })).toBe(true);
    // The mirror of every lane exists for every run; accepting it would
    // disable the ladder (upstream 99c9fec1b1 design decision).
    expect(chatDeliveryCommentCountsAsDisposition({
      authorType: "agent", deletedAt: null, authorizationReason: "internal_agent_write",
    })).toBe(false);
    expect(chatDeliveryCommentCountsAsDisposition({
      authorType: "user", deletedAt: null, authorizationReason: "allow_chat_run_presentation",
    })).toBe(false);
    expect(chatDeliveryCommentCountsAsDisposition({
      authorType: "agent", deletedAt: new Date(), authorizationReason: "allow_chat_run_presentation",
    })).toBe(false);
    expect(chatDeliveryCommentCountsAsDisposition(null)).toBe(false);
  });
});
