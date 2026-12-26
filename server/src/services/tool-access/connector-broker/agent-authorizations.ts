import { and, eq, isNull, or, sql } from "drizzle-orm";
import { agentUserAuthorizations, type Db } from "@pilibalaai/db";

export type AgentUserAuthorization = typeof agentUserAuthorizations.$inferSelect;

/**
 * Resolve the active "agent acts on behalf of user" authorization for a broker
 * call (AMB-523 G4 design §1.2). Active means: status='active', not expired,
 * and (services null = all per_user services) or the requested service is
 * whitelisted. Null when no grant covers this (agent, user, service) triple.
 */
export async function findActiveAgentUserAuthorization(
  db: Pick<Db, "select">,
  input: { companyId: string; agentId: string; userId: string; service?: string | null },
): Promise<AgentUserAuthorization | null> {
  const { companyId, agentId, userId, service } = input;
  const rows = await db
    .select()
    .from(agentUserAuthorizations)
    .where(
      and(
        eq(agentUserAuthorizations.companyId, companyId),
        eq(agentUserAuthorizations.agentId, agentId),
        eq(agentUserAuthorizations.userId, userId),
        eq(agentUserAuthorizations.status, "active"),
        or(isNull(agentUserAuthorizations.expiresAt), sql`${agentUserAuthorizations.expiresAt} > now()`),
      ),
    )
    .limit(8);
  if (!rows.length) return null;
  const open = rows.filter((row) => !row.services?.length);
  const whitelists = rows.filter((row) => row.services?.length);
  // Without a service context any active grant covers "acting for this user";
  // the per-call service check only narrows when a specific service is known.
  if (!service) return open[0] ?? whitelists[0] ?? null;
  if (open.length) return open[0];
  return whitelists.find((row) => row.services!.includes(service)) ?? null;
}
