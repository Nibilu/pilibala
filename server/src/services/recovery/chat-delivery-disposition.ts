import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@pilibalaai/db";
import { chatPublications, issueComments } from "@pilibalaai/db";

/**
 * R14 (v1.4, AMB-477): a succeeded run whose turn output was delivered to a
 * chat conversation has recorded its post-interaction disposition. The
 * disposition-repair ladder ("A final message alone does not record
 * disposition") stays in force for ordinary work issues, and the run-final
 * auto mirror every lane produces (internal_agent_write) stays unrecognized —
 * accepting it for all runs would disable the ladder. What it misses is the
 * chat-shaped delivery evidence: a comment presented to a chat conversation,
 * or a mirror comment whose chat_publications row reached `published`.
 *
 * Two evidence forms, either suffices:
 * 1. the run's comment carries the chat-presentation stamp
 *    (metadata.authorizationReason = allow_chat_run_presentation);
 * 2. the run-final mirror comment exists and a chat_publications row for it
 *    reached `published` — the durable receipt of the actual provider send.
 *
 * Fails toward the ladder: without either form the caller proceeds exactly as
 * before, so this can only suppress repair, never delay a genuine one.
 */

export const CHAT_DELIVERY_AUTHORIZATION_REASON = "allow_chat_run_presentation";

export type ChatDeliveryCommentEvidence = {
  /** The column is nullable; null simply never counts as the agent's presented turn. */
  authorType: string | null;
  deletedAt: Date | string | null;
  authorizationReason: string | null;
};

/** The stamp marks a comment the control plane presented to a chat
 * conversation as the run's turn output. */
export function chatDeliveryCommentCountsAsDisposition(
  comment: ChatDeliveryCommentEvidence | null | undefined,
): boolean {
  return Boolean(
    comment &&
    comment.authorType === "agent" &&
    !comment.deletedAt &&
    comment.authorizationReason === CHAT_DELIVERY_AUTHORIZATION_REASON,
  );
}

export async function hasChatConversationDelivery(
  db: Db,
  scope: { companyId: string; issueId: string; runId: string },
): Promise<boolean> {
  // Form 1: the run's own comment was presented to a chat conversation.
  const comments = await db.select({
    authorType: issueComments.authorType,
    deletedAt: issueComments.deletedAt,
    authorizationReason: sql<string | null>`${issueComments.metadata}->>'authorizationReason'`,
  }).from(issueComments).where(and(
    eq(issueComments.companyId, scope.companyId),
    eq(issueComments.issueId, scope.issueId),
    eq(issueComments.createdByRunId, scope.runId),
  )).orderBy(desc(issueComments.createdAt)).limit(5);
  if (comments.some(chatDeliveryCommentCountsAsDisposition)) return true;

  // Form 2: the run-final mirror comment exists and its chat publication
  // reached `published` — the durable receipt of the actual provider send.
  const [published] = await db.select({ id: chatPublications.id }).from(chatPublications)
    .innerJoin(issueComments, and(
      eq(issueComments.id, chatPublications.commentId),
      eq(issueComments.companyId, chatPublications.companyId),
      eq(issueComments.issueId, chatPublications.issueId),
      eq(issueComments.createdByRunId, scope.runId),
      isNull(issueComments.deletedAt),
    ))
    .where(and(
      eq(chatPublications.companyId, scope.companyId),
      eq(chatPublications.issueId, scope.issueId),
      eq(chatPublications.state, "published"),
    ))
    .limit(1);
  return Boolean(published);
}
