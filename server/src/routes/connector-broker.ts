/**
 * AMB-508 S5a — operator management endpoints for the automatic OpenConnector
 * Broker enrollment service (AMB-502 plan rev 9 §13.2, rev 7 question ②).
 *
 * Every route requires an instance admin (same guard as the tailscale
 * operator routes), asserts company access, and writes an audit event via the
 * activity log. Operations:
 *   GET  …/enrollment          status snapshot + admin-authenticated broker health
 *   POST …/enrollment/pause    stop automatic enrollment (operator switch)
 *   POST …/enrollment/resume   re-enable automatic enrollment
 *   POST …/enrollment/retry    run an enrollment attempt now (bypasses backoff)
 *   POST …/enrollment/rotate   revoke + mint the scoped runtime token and
 *                              rewrite the connection credential
 *   POST …/enrollment/manual   G6 paste fallback: build/repair the managed
 *                              gateway connection from a runtime token the
 *                              admin pasted from the broker console
 *
 * The S5d management page consumes these; the manual rotation path doubles as
 * the human fallback for the 401 self-heal.
 */
import { Router, type Request } from "express";
import { z } from "zod";
import type { Db } from "@pilibalaai/db";
import { badRequest, forbidden } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { logActivity } from "../services/activity-log.js";
import { toolAccessService } from "../services/tool-access.js";
import { ConnectorBrokerManualRestoreError } from "../services/tool-access/connector-broker/enrollment.js";
import { assertBoard, assertCompanyAccess, getActorInfo } from "./authz.js";

const companyIdSchema = z.string().uuid();
const reasonSchema = z.object({ reason: z.string().trim().max(1000).optional() }).strict();
const manualRestoreSchema = z.object({
  token: z.string().trim().min(1).max(500),
  mcpUrl: z.string().url().max(2000).optional(),
  reason: z.string().trim().max(1000).optional(),
}).strict();

function operator(req: Request): { actorType: "user" | "agent"; userId: string; agentId: string | null } {
  assertBoard(req);
  if (req.actor.source !== "local_implicit" && !req.actor.isInstanceAdmin) {
    throw forbidden("Instance admin access required");
  }
  const actor = getActorInfo(req);
  return { actorType: actor.actorType === "agent" ? "agent" : "user", userId: actor.actorId, agentId: actor.agentId ?? null };
}

export function connectorBrokerRoutes(db: Db) {
  const router = Router();
  const enrollment = toolAccessService(db).connectorBrokerEnrollment;

  router.get("/companies/:companyId/connector-broker/enrollment", async (req, res) => {
    const actor = operator(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    const status = await enrollment.status(companyId);
    let broker: { ok: true; baseUrl: string; tokenSource: string } | { ok: false; error: string };
    try {
      broker = await enrollment.brokerHealth(companyId);
    } catch (error) {
      broker = { ok: false, error: error instanceof Error ? error.message.slice(0, 300) : String(error) };
    }
    res.json({ enrollment: status, broker, operatorUserId: actor.userId });
  });

  router.post("/companies/:companyId/connector-broker/enrollment/pause", validate(reasonSchema), async (req, res) => {
    const actor = operator(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    const result = await enrollment.pause(companyId, actor, req.body.reason);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.userId,
      action: "connector_broker.enrollment_paused",
      entityType: "connector_broker_enrollment",
      entityId: companyId,
      ...(req.body.reason ? { details: { reason: req.body.reason } } : {}),
    });
    res.json({ enrollment: result });
  });

  router.post("/companies/:companyId/connector-broker/enrollment/resume", async (req, res) => {
    const actor = operator(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    const result = await enrollment.resume(companyId, actor);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.userId,
      action: "connector_broker.enrollment_resumed",
      entityType: "connector_broker_enrollment",
      entityId: companyId,
    });
    res.json({ enrollment: result });
  });

  router.post("/companies/:companyId/connector-broker/enrollment/retry", async (req, res) => {
    const actor = operator(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    const result = await enrollment.retry(companyId, actor);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.userId,
      action: "connector_broker.enrollment_retry",
      entityType: "connector_broker_enrollment",
      entityId: companyId,
      details: { state: result.state, lastErrorCode: result.lastErrorCode },
    });
    res.json({ enrollment: result });
  });

  router.post("/companies/:companyId/connector-broker/enrollment/manual", validate(manualRestoreSchema), async (req, res) => {
    const actor = operator(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    let result;
    try {
      result = await enrollment.manualRestore(companyId, {
        token: req.body.token,
        ...(req.body.mcpUrl ? { mcpUrl: req.body.mcpUrl } : {}),
        operator: actor,
      });
    } catch (error) {
      if (error instanceof ConnectorBrokerManualRestoreError) throw badRequest(error.message);
      throw error;
    }
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.userId,
      action: "connector_broker.enrollment_manual_restored",
      entityType: "connector_broker_enrollment",
      entityId: companyId,
      details: { state: result.state, lastErrorCode: result.lastErrorCode, ...(req.body.reason ? { reason: req.body.reason } : {}) },
    });
    res.json({ enrollment: result });
  });

  router.post("/companies/:companyId/connector-broker/enrollment/rotate", validate(reasonSchema), async (req, res) => {
    const actor = operator(req);
    const companyId = companyIdSchema.parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    const result = await enrollment.rotate(companyId, { reason: req.body.reason, operator: actor });
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.userId,
      action: "connector_broker.token_rotated",
      entityType: "connector_broker_enrollment",
      entityId: companyId,
      ...(req.body.reason ? { details: { reason: req.body.reason } } : {}),
    });
    res.json({ enrollment: result });
  });

  return router;
}
