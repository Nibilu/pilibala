import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
import { agentUserAuthorizations, agents, companyMemberships, type Db } from "@pilibalaai/db";
import { updateAgentUserAuthorizationSchema, isUuidLike } from "@pilibalaai/shared";
import { badRequest, conflict, forbidden, notFound } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { accessService } from "../services/access.js";
import { logActivity, publishActivity, type ActivityPublication } from "../services/activity-log.js";
import { assertAuthenticated, assertBoard, assertCompanyAccess, hasCompanyAccess } from "./authz.js";

/**
 * Board-managed "agent acts on behalf of user" connector authorizations
 * (AMB-523 G4 design §1.4). Grants and revocations are immediate: routing
 * re-reads the standing row on every broker call.
 */
export function agentUserAuthorizationRoutes(db: Db) {
  const router = Router();

  router.get("/agents/:id/user-authorizations", async (req, res) => {
    assertAuthenticated(req);
    assertBoard(req);
    const id = req.params.id as string;
    if (!isUuidLike(id)) throw badRequest("Agent ID must be a UUID");
    const agent = await db.select({ id: agents.id, companyId: agents.companyId })
      .from(agents).where(eq(agents.id, id)).then(rows => rows[0]);
    if (!agent || !hasCompanyAccess(req, agent.companyId)) throw notFound("Agent not found");
    assertCompanyAccess(req, agent.companyId);
    const rows = await db.select().from(agentUserAuthorizations)
      .where(and(eq(agentUserAuthorizations.companyId, agent.companyId), eq(agentUserAuthorizations.agentId, agent.id)))
      .orderBy(desc(agentUserAuthorizations.updatedAt));
    res.json(rows);
  });

  router.patch("/agents/:id/user-authorizations", validate(updateAgentUserAuthorizationSchema), async (req, res) => {
    assertAuthenticated(req);
    assertBoard(req);
    const id = req.params.id as string;
    if (!isUuidLike(id)) throw badRequest("Agent ID must be a UUID");
    const { userId, enabled, services } = req.body;
    const publications: ActivityPublication[] = [];
    const result = await db.transaction(async (tx) => {
      const agent = await tx.select({ id: agents.id, companyId: agents.companyId, status: agents.status })
        .from(agents).where(eq(agents.id, id)).for("update").then(rows => rows[0]);
      if (!agent || !hasCompanyAccess(req, agent.companyId)) throw notFound("Agent not found");
      assertCompanyAccess(req, agent.companyId);
      const txDb = tx as unknown as Db;
      const access = accessService(txDb);
      if (req.actor.source !== "local_implicit"
        && !await access.canUser(agent.companyId, req.actor.userId, "users:manage_permissions")) {
        throw forbidden("Missing permission: users:manage_permissions");
      }
      if (enabled) {
        if (agent.status === "pending_approval" || agent.status === "terminated") {
          throw conflict("Cannot authorize an unapproved or terminated agent");
        }
        const [userMembership] = await tx.select({ status: companyMemberships.status })
          .from(companyMemberships)
          .where(and(
            eq(companyMemberships.companyId, agent.companyId),
            eq(companyMemberships.principalType, "user"),
            eq(companyMemberships.principalId, userId),
          ))
          .limit(1);
        if (!userMembership || userMembership.status !== "active") {
          throw conflict("The authorized user must be an active company member");
        }
        await tx.insert(agentUserAuthorizations).values({
          companyId: agent.companyId,
          agentId: agent.id,
          userId,
          status: "active",
          services: services ?? null,
          grantedBy: req.actor.userId ?? null,
          updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: [agentUserAuthorizations.companyId, agentUserAuthorizations.agentId, agentUserAuthorizations.userId],
          set: { status: "active", services: services ?? null, grantedBy: req.actor.userId ?? null, updatedAt: new Date() },
        });
      } else {
        await tx.update(agentUserAuthorizations).set({ status: "revoked", grantedBy: req.actor.userId ?? null, updatedAt: new Date() })
          .where(and(
            eq(agentUserAuthorizations.companyId, agent.companyId),
            eq(agentUserAuthorizations.agentId, agent.id),
            eq(agentUserAuthorizations.userId, userId),
          ));
      }
      await logActivity(txDb, {
        companyId: agent.companyId, actorType: "user", actorId: req.actor.userId ?? "board",
        action: "agent.user_authorization_updated", entityType: "agent", entityId: agent.id,
        details: { userId, enabled, services: services ?? null },
      }, publications);
      return { agentId: agent.id, companyId: agent.companyId, userId, enabled, services: services ?? null };
    });
    for (const publication of publications) publishActivity(publication);
    res.json(result);
  });

  return router;
}
