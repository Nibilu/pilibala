import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { activityLog, agentUserAuthorizations, authUsers, agents, companies, companyMemberships, createDb,
  principalPermissionGrants, EMBEDDED_POSTGRES_TEST_TIMEOUT_MS } from "@pilibalaai/db";
import { agentUserAuthorizationRoutes } from "../routes/agent-user-authorizations.js";
import { errorHandler } from "../middleware/error-handler.js";
import { startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import * as activityLogging from "../services/activity-log.js";

describe("Board agent user authorizations (G4)", () => {
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;
  beforeAll(async () => {
    database = await startEmbeddedPostgresTestDatabase("agent-user-authorizations-");
    db = createDb(database.connectionString);
    vi.spyOn(activityLogging, "publishActivity").mockImplementation(() => undefined);
  }, EMBEDDED_POSTGRES_TEST_TIMEOUT_MS);
  afterAll(async () => { await db?.$client.end(); await database?.cleanup(); vi.restoreAllMocks(); });

  async function seed() {
    const companyId = randomUUID(), agentId = randomUUID(), userId = randomUUID();
    await db.insert(companies).values({ id: companyId, name: "User authorizations", issuePrefix: `U${companyId.slice(0, 6)}` });
    await db.insert(authUsers).values({ id: userId, name: "Owner", email: `${userId}@example.com`,
      createdAt: new Date(), updatedAt: new Date() });
    await db.insert(agents).values({ id: agentId, companyId, name: "Connector runner", adapterType: "process", status: "idle" });
    await db.insert(companyMemberships).values([
      { companyId, principalType: "user", principalId: userId, membershipRole: "owner", status: "active" },
      { companyId, principalType: "agent", principalId: agentId, membershipRole: "member", status: "active" },
    ]);
    await db.insert(principalPermissionGrants).values({ companyId, principalType: "user",
      principalId: userId, permissionKey: "users:manage_permissions" });
    return { companyId, agentId, userId };
  }
  type Fixture = Awaited<ReturnType<typeof seed>>;
  function app(actor: express.Request["actor"]) {
    const api = express();
    api.use(express.json());
    api.use((req, _res, next) => { req.actor = actor; next(); });
    api.use(agentUserAuthorizationRoutes(db));
    api.use(errorHandler);
    return api;
  }
  function owner(f: Fixture) {
    return app({ type: "board", source: "session", userId: f.userId, companyIds: [f.companyId],
      memberships: [{ companyId: f.companyId, membershipRole: "owner", status: "active" }] });
  }
  const path = (f: Fixture) => `/agents/${f.agentId}/user-authorizations`;
  const rows = (f: Fixture) => db.select().from(agentUserAuthorizations).where(and(
    eq(agentUserAuthorizations.companyId, f.companyId), eq(agentUserAuthorizations.agentId, f.agentId),
  ));

  it("grants, lists, and revokes an on-behalf-of authorization with operator attribution", async () => {
    const f = await seed();
    const grant = await request(owner(f)).patch(path(f)).send({ userId: f.userId, enabled: true, services: ["gmail"] });
    expect(grant.status).toBe(200);
    expect(grant.body).toMatchObject({ userId: f.userId, enabled: true, services: ["gmail"] });
    const saved = await rows(f);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ status: "active", services: ["gmail"], grantedBy: f.userId });

    const list = await request(owner(f)).get(path(f));
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);

    const revoke = await request(owner(f)).patch(path(f)).send({ userId: f.userId, enabled: false });
    expect(revoke.status).toBe(200);
    expect((await rows(f))[0]).toMatchObject({ status: "revoked", grantedBy: f.userId });

    const acts = await db.select().from(activityLog).where(and(
      eq(activityLog.companyId, f.companyId), eq(activityLog.action, "agent.user_authorization_updated"),
    ));
    expect(acts).toHaveLength(2);
  });

  it("rejects grants to non-member users, keeps the whitelist updatable, and blocks non-board callers", async () => {
    const f = await seed();
    const outsider = randomUUID();
    const noMember = await request(owner(f)).patch(path(f)).send({ userId: outsider, enabled: true });
    expect(noMember.status).toBe(409);

    const whitelist = await request(owner(f)).patch(path(f)).send({ userId: f.userId, enabled: true, services: ["gmail", "slack"] });
    expect(whitelist.status).toBe(200);
    expect((await rows(f))[0]).toMatchObject({ services: ["gmail", "slack"] });

    const nonBoard = await request(app({ type: "agent", source: "agent_key", agentId: f.agentId, companyIds: [f.companyId] }))
      .patch(path(f)).send({ userId: f.userId, enabled: true });
    expect(nonBoard.status).toBe(403);

    const bad = await request(owner(f)).patch(path(f)).send({ userId: f.userId, enabled: true, services: ["BAD SLUG"] });
    expect(bad.status).toBe(400);
  });
});
