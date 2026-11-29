import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { agents, companies, companyMemberships, createDb } from "@pilibalaai/db";
import { agentRoutes } from "../routes/agents.js";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

const support = await getEmbeddedPostgresTestSupport();
const describePostgres = support.supported ? describe : describe.skip;

// AMB-392 end to end: an agent whose stored (provider, model) pair predates the
// persistence-boundary write-guard (a model without a provider) must still save
// an UNRELATED edit — the runtime/harness quiet toggle — while the guard keeps
// rejecting NEW incoherent pairs on the same write path.
describePostgres("hermes config save grandfathers the stored provider↔model pair (AMB-392)", () => {
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: ReturnType<typeof createDb>;
  let home: string;
  let app: express.Express;
  let agent: typeof agents.$inferSelect;
  let fixtureNumber = 0;
  const userId = randomUUID();
  const readAgent = async () => (await db.select().from(agents).where(eq(agents.id, agent.id)))[0];

  beforeAll(async () => {
    home = await realpath(await mkdtemp(path.join(os.tmpdir(), "pilibala-hermes-grandfather-")));
    // The orphan-model guard reads the host default through
    // detectModel() → $HOME/.hermes/config.yaml; os.homedir() honors $HOME on
    // POSIX, so a fixture config makes the detection deterministic.
    await mkdir(path.join(home, ".hermes"), { recursive: true });
    await writeFile(path.join(home, ".hermes", "config.yaml"), "model:\n  default: z-ai/glm-5.3-flash\n");
    vi.stubEnv("HOME", home);
    vi.stubEnv("PILIBALA_HOME", home);
    database = await startEmbeddedPostgresTestDatabase("pilibala-hermes-grandfather-db-");
    db = createDb(database.connectionString);
  }, 90_000);

  beforeEach(async () => {
    const companyId = randomUUID();
    await db.insert(companies).values({ id: companyId, name: "Hermes grandfather", issuePrefix: `HG${++fixtureNumber}` });
    await db.insert(companyMemberships).values({ companyId, principalId: userId, principalType: "user", status: "active", membershipRole: "member" });
    // The stored pair predates the guard: a model set without a provider.
    [agent] = await db.insert(agents).values({
      companyId,
      name: "HM-Cli",
      adapterType: "hermes_local",
      adapterConfig: { model: "minimaxai/minimax-m3.1-flash", quiet: false },
    }).returning();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("A save must not contact the provider"));
    app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.actor = { type: "board", source: "local_implicit", userId, companyIds: [companyId] }; next(); });
    app.use("/api", agentRoutes(db));
    app.use((error: { status?: number; message: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(error.status ?? 500).json({ error: error.message });
    });
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await database?.cleanup();
    vi.unstubAllEnvs();
    if (home) await rm(home, { recursive: true, force: true });
  });

  it("saves an unrelated harness toggle on a stored pair that predates the guard", async () => {
    const response = await request(app).patch(`/api/agents/${agent.id}`).send({ adapterConfig: { quiet: true } });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const saved = await readAgent();
    expect(saved.adapterConfig.quiet).toBe(true);
    // The pair itself is untouched by this edit.
    expect(saved.adapterConfig.model).toBe("minimaxai/minimax-m3.1-flash");
  });

  it("still rejects a NEW model-only pair the host default cannot resolve", async () => {
    const response = await request(app).patch(`/api/agents/${agent.id}`).send({ adapterConfig: { model: "01-ai/yi-large" } });
    expect(response.status, JSON.stringify(response.body)).toBe(400);
    expect(String(response.body.error ?? response.body.message)).toContain("without a provider");
    expect((await readAgent()).adapterConfig.model).toBe("minimaxai/minimax-m3.1-flash");
  });

  it("accepts a changed model the host default resolves without a provider", async () => {
    const response = await request(app).patch(`/api/agents/${agent.id}`).send({ adapterConfig: { model: "z-ai/glm-5.3-flash" } });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect((await readAgent()).adapterConfig.model).toBe("z-ai/glm-5.3-flash");
  });
});
