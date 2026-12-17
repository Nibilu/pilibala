import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activityLog, agents, companies, createDb, issues } from "@pilibalaai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { issueRoutes } from "../routes/issues.js";
import { errorHandler } from "../middleware/index.js";

const support = await getEmbeddedPostgresTestSupport();
const describePostgres = support.supported ? describe : describe.skip;

describePostgres("parent done soft gate over open subtasks", () => {
  let db: ReturnType<typeof createDb>;
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  const companyId = randomUUID();
  const agentId = randomUUID();
  const parentId = randomUUID();
  const openChildTodoId = randomUUID();
  const openChildInProgressId = randomUUID();
  const doneChildId = randomUUID();
  const cancelParentId = randomUUID();
  const cancelChildId = randomUUID();

  beforeAll(async () => {
    database = await startEmbeddedPostgresTestDatabase("pilibala-parent-done-gate-");
    db = createDb(database.connectionString);
    await db.insert(companies).values({
      id: companyId, name: "Pilibala", issuePrefix: "PDG", defaultResponsibleUserId: "board-user",
      requireBoardApprovalForNewAgents: false,
    });
    await db.insert(agents).values({ id: agentId, companyId, name: "Coder", role: "engineer", adapterType: "codex_local", status: "active" });
    await db.insert(issues).values([
      { id: parentId, companyId, title: "Ship the release", identifier: "PDG-1", issueNumber: 1, status: "in_progress", assigneeAgentId: agentId },
      { id: openChildTodoId, companyId, parentId, title: "Write the notes", identifier: "PDG-2", issueNumber: 2, status: "todo", assigneeAgentId: agentId },
      { id: openChildInProgressId, companyId, parentId, title: "Build the API", identifier: "PDG-3", issueNumber: 3, status: "in_progress", assigneeAgentId: agentId },
      { id: doneChildId, companyId, parentId, title: "Merge the branch", identifier: "PDG-4", issueNumber: 4, status: "done", assigneeAgentId: agentId },
      { id: cancelParentId, companyId, title: "Drop the experiment", identifier: "PDG-5", issueNumber: 5, status: "in_progress", assigneeAgentId: agentId },
      { id: cancelChildId, companyId, parentId: cancelParentId, title: "Try the flag", identifier: "PDG-6", issueNumber: 6, status: "todo", assigneeAgentId: agentId },
    ]);
  }, 30_000);
  afterAll(async () => { await database?.cleanup(); });

  const boardActor = { type: "board", userId: "board-user", source: "local_implicit", isInstanceAdmin: true } as Express.Request["actor"];
  function app() {
    const instance = express();
    instance.use(express.json());
    instance.use((req, _res, next) => { req.actor = boardActor; next(); });
    instance.use("/api", issueRoutes(db, {} as never));
    instance.use(errorHandler);
    return instance;
  }

  async function issueStatus(id: string): Promise<string | null> {
    const [row] = await db.select({ status: issues.status }).from(issues).where(eq(issues.id, id));
    return row?.status ?? null;
  }

  it("returns derived subtask progress on the parent list row", async () => {
    const list = await request(app()).get(`/api/companies/${companyId}/issues`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const parent = (list.body.issues ?? list.body).find((row: { id: string }) => row.id === parentId);
    expect(parent?.subtaskProgress).toEqual({ completed: 1, total: 3 });
    const doneChild = (list.body.issues ?? list.body).find((row: { id: string }) => row.id === doneChildId);
    expect(doneChild?.subtaskProgress).toBeUndefined();
  });

  it("rejects completing a parent while a subtask is open, naming the open children", async () => {
    const res = await request(app()).patch(`/api/issues/${parentId}`).send({ status: "done" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("issue_open_children");
    expect(res.body.error).toContain("PDG-2");
    expect(res.body.error).toContain("PDG-3");
    expect(res.body.error).not.toContain("PDG-4");
    expect(res.body.error).toMatch(/force: true/);
    expect(res.body.details.openChildren).toEqual([
      { id: openChildTodoId, identifier: "PDG-2", title: "Write the notes", status: "todo" },
      { id: openChildInProgressId, identifier: "PDG-3", title: "Build the API", status: "in_progress" },
    ]);
    expect(await issueStatus(parentId)).toBe("in_progress");
  });

  it("completes the parent when the request forces past the gate, and audits it", async () => {
    const res = await request(app()).patch(`/api/issues/${parentId}`).send({ status: "done", force: true });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.status).toBe("done");
    expect(await issueStatus(parentId)).toBe("done");
    const [activity] = await db.select().from(activityLog)
      .where(and(eq(activityLog.entityId, parentId), eq(activityLog.action, "issue.updated")))
      .orderBy(activityLog.id);
    expect(activity?.details).toMatchObject({ force: true, forcedOpenChildren: ["PDG-2", "PDG-3"] });
  });

  it("lets a parent be cancelled with open subtasks", async () => {
    const res = await request(app()).patch(`/api/issues/${cancelParentId}`).send({ status: "cancelled" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.status).toBe("cancelled");
    expect(await issueStatus(cancelParentId)).toBe("cancelled");
    expect(await issueStatus(cancelChildId)).toBe("todo");
  });

  it("requires status done when force is sent", async () => {
    const res = await request(app()).patch(`/api/issues/${cancelChildId}`).send({ status: "todo", force: true });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("force requires status: done");
    expect(res.body.code).toBeUndefined();
  });

  it("rejects a non-true force flag", async () => {
    const res = await request(app()).patch(`/api/issues/${cancelChildId}`).send({ status: "done", force: false });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("force must be true when provided");
  });
});
