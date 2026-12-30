import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { companies, companyMemberships, companySecrets, companySecretVersions, createDb } from "@pilibalaai/db";
import { createConnectorBrokerUserTokens } from "../services/tool-access/connector-broker/user-tokens.js";
import {
  brokerSubjectForUser,
  connectorBrokerLegacyUserTokenSecretKey,
  connectorBrokerUserTokenSecretKey,
  scopeForCompany,
  scopeForUser,
} from "../services/tool-access/connector-broker/enrollment.js";
import { ConnectorBrokerClientError, type ConnectorBrokerClient, type ConnectorBrokerTokenSummary } from "../services/tool-access/connector-broker/broker-client.js";
import { accessService, setMembershipAccessEndedListener } from "../services/access.js";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";

const support = await getEmbeddedPostgresTestSupport();
const describePostgres = support.supported ? describe : describe.skip;

function tokenSummary(input: { id: string; name: string; scope: string; subjectId?: string }): ConnectorBrokerTokenSummary {
  return {
    id: input.id,
    name: input.name,
    scope: input.scope,
    ...(input.subjectId ? { subjectId: input.subjectId } : {}),
    allowConnect: true,
    createdAt: new Date().toISOString(),
  };
}

function fakeBroker() {
  const client = {
    baseUrl: "https://broker.example.test",
    health: vi.fn(async () => ({ ok: true as const })),
    listTokens: vi.fn(async (): Promise<ConnectorBrokerTokenSummary[]> => []),
    createToken: vi.fn(async (input: { name: string; scope?: string; subjectId?: string; allowConnect?: boolean }) => ({
      token: `oct_${randomUUID()}`,
      record: tokenSummary({ id: randomUUID(), name: input.name, scope: input.scope ?? "", subjectId: input.subjectId }),
    })),
    revokeToken: vi.fn(async (id: string) => ({ id, revoked: true as const })),
  };
  return client satisfies ConnectorBrokerClient;
}

describePostgres("connector broker user tokens (AMB-516 G1)", () => {
  let db: ReturnType<typeof createDb>;
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;

  const delays: number[] = [];
  const env: Record<string, string> = {};

  function build(broker: ConnectorBrokerClient) {
    return createConnectorBrokerUserTokens(db, {
      now: () => new Date(),
      delay: async (ms) => {
        delays.push(ms);
      },
      env,
      createBrokerClient: () => broker,
    });
  }

  async function seedCompany(): Promise<string> {
    const companyId = randomUUID();
    await db.insert(companies).values({
      id: companyId,
      name: `Broker user tokens ${companyId.slice(0, 6)}`,
      issuePrefix: `BUT${companyId.slice(0, 6).toUpperCase()}`,
    });
    return companyId;
  }

  async function seedMember(companyId: string, userId = randomUUID()): Promise<string> {
    await db.insert(companyMemberships).values({
      companyId,
      principalType: "user",
      principalId: userId,
      status: "active",
      membershipRole: "operator",
    });
    return userId;
  }

  async function tokenRow(companyId: string, userId: string) {
    const [found] = await db
      .select()
      .from(companySecrets)
      .where(and(
        eq(companySecrets.companyId, companyId),
        eq(companySecrets.key, connectorBrokerUserTokenSecretKey(userId)),
      ))
      .limit(1);
    return found ?? null;
  }

  beforeAll(async () => {
    database = await startEmbeddedPostgresTestDatabase("pilibala-connector-broker-user-tokens-");
    db = createDb(database.connectionString);
  }, 30_000);
  afterAll(async () => {
    setMembershipAccessEndedListener(null);
    await db?.$client.end({ timeout: 5 });
    await database?.cleanup();
  });

  it("does not mint for a user without an active company membership", async () => {
    const companyId = await seedCompany();
    const broker = fakeBroker();
    const service = build(broker);
    const snapshot = await service.ensureUserEnrollment(companyId, randomUUID(), { trigger: "manual" });
    expect(snapshot.state).toBe("not_a_member");
    expect(broker.listTokens).not.toHaveBeenCalled();
    expect(broker.createToken).not.toHaveBeenCalled();
    expect(await tokenRow(companyId, snapshot.userId)).toBeNull();
  });

  it("mints one company-scope allowConnect token carrying the user's subject into a server-only vault secret, idempotently across concurrent triggers", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const service = build(broker);
    const [first, second, third] = await Promise.all([
      service.ensureUserEnrollment(companyId, userId, { trigger: "read" }),
      service.ensureUserEnrollment(companyId, userId, { trigger: "read" }),
      service.ensureUserEnrollment(companyId, userId, { trigger: "manual" }),
    ]);
    const scope = scopeForCompany(companyId);
    const subjectId = brokerSubjectForUser(userId);
    expect(broker.createToken).toHaveBeenCalledTimes(1);
    expect(broker.createToken).toHaveBeenCalledWith({ name: scopeForUser(companyId, userId), scope, subjectId, allowConnect: true });
    expect(first.state).toBe("enrolled");
    expect(second.state).toBe("enrolled");
    expect(third.state).toBe("enrolled");

    const stored = await tokenRow(companyId, userId);
    expect(stored).not.toBeNull();
    expect(stored!.systemPurpose).toBe("connector_broker_user_token");
    expect(stored!.scope).toBe("company");
    const meta = (stored!.providerMetadata as Record<string, any>).connectorBrokerUserToken;
    expect(meta.state).toBe("enrolled");
    expect(meta.tokenId).toBeTruthy();
    expect(meta.scope).toBe(scope);
    expect(meta.subjectId).toBe(subjectId);
    expect(first.subjectId).toBe(subjectId);
    // The token value never lands in the metadata; the value stays in the
    // encrypted version row and resolves only through the vault API.
    expect(JSON.stringify(stored!.providerMetadata)).not.toContain("oct_");
    const versions = await db.select().from(companySecretVersions).where(eq(companySecretVersions.secretId, stored!.id));
    expect(versions).toHaveLength(1);

    // A later touch is a pure fast path: no broker calls at all.
    broker.listTokens.mockClear();
    const again = await service.ensureUserEnrollment(companyId, userId, { trigger: "read" });
    expect(again.state).toBe("enrolled");
    expect(again.tokenId).toBe(meta.tokenId);
    expect(broker.listTokens).not.toHaveBeenCalled();
    expect(broker.createToken).toHaveBeenCalledTimes(1);
  });

  it("reports waiting credentials without minting when the admin token is missing", async () => {
    delete env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN;
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const service = build(broker);
    const snapshot = await service.ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    expect(snapshot.state).toBe("waiting_credentials");
    expect(broker.listTokens).not.toHaveBeenCalled();
    expect(broker.createToken).not.toHaveBeenCalled();
    expect(await tokenRow(companyId, userId)).toBeNull();
  });

  it("retries transient failures with the S5a policy and throttles read triggers", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    broker.listTokens.mockRejectedValue(new ConnectorBrokerClientError("broker_unavailable", "HTTP 503", 503, true));
    const service = build(broker);
    const snapshot = await service.ensureUserEnrollment(companyId, userId, { trigger: "read" });
    expect(snapshot.state).toBe("error");
    expect(broker.listTokens).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([1_000, 2_000]);
    // A later read trigger inside the backoff window stays silent.
    await service.ensureUserEnrollment(companyId, userId, { trigger: "read" });
    expect(broker.listTokens).toHaveBeenCalledTimes(3);
    // A manual trigger bypasses the throttle.
    await service.ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    expect(broker.listTokens).toHaveBeenCalledTimes(6);
  });

  it("revokes the scope token and removes the vault secret when membership ends", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const service = build(broker);
    const enrolled = await service.ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    expect(enrolled.state).toBe("enrolled");
    expect(await tokenRow(companyId, userId)).not.toBeNull();

    const revoked = await service.revokeUserToken(companyId, userId);
    expect(revoked.state).toBe("not_a_member");
    expect(broker.revokeToken).toHaveBeenCalledWith(enrolled.tokenId);
    expect(await tokenRow(companyId, userId)).toBeNull();
    // End the membership, then a later touch mints nothing.
    await db
      .update(companyMemberships)
      .set({ status: "archived" })
      .where(and(
        eq(companyMemberships.companyId, companyId),
        eq(companyMemberships.principalType, "user"),
        eq(companyMemberships.principalId, userId),
      ));
    const after = await service.ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    expect(after.state).toBe("not_a_member");
    expect(broker.createToken).toHaveBeenCalledTimes(1);
  });

  it("rotates by revoking and minting, rewriting the vault value in place", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const service = build(broker);
    const enrolled = await service.ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    const rotated = await service.rotateUserToken(companyId, userId, { reason: "test" });
    expect(rotated.state).toBe("enrolled");
    expect(rotated.tokenId).not.toBe(enrolled.tokenId);
    expect(rotated.scope).toBe(enrolled.scope);
    expect(broker.revokeToken).toHaveBeenCalledWith(enrolled.tokenId);
    expect(broker.createToken).toHaveBeenCalledTimes(2);
    const stored = await tokenRow(companyId, userId);
    expect(stored!.id).toBe(enrolled.secretId);
    const meta = (stored!.providerMetadata as Record<string, any>).connectorBrokerUserToken;
    expect(meta.tokenId).toBe(rotated.tokenId);
    expect(meta.lastRotationAt).toBeTruthy();
    expect(meta.operations.at(-1)?.operation).toBe("rotate");
  });

  it("re-mints after the broker rejects the stored token, but ignores a stale rejected value", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const service = build(broker);
    const first = await service.ensureUserTokenValue(companyId, userId);
    expect(first).toBeTruthy();
    // A value that is not the stored one (already replaced) changes nothing.
    expect(await service.invalidateRejectedUserToken(companyId, userId, "some-other-value")).toBe(false);
    expect(await service.ensureUserTokenValue(companyId, userId)).toBe(first);
    expect(broker.createToken).toHaveBeenCalledTimes(1);
    // The stored value rejected by the broker: the enrollment drops and the next read mints fresh.
    expect(await service.invalidateRejectedUserToken(companyId, userId, first!)).toBe(true);
    const second = await service.ensureUserTokenValue(companyId, userId);
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    expect(broker.createToken).toHaveBeenCalledTimes(2);
    const meta = ((await tokenRow(companyId, userId))!.providerMetadata as Record<string, any>).connectorBrokerUserToken;
    expect(meta.state).toBe("enrolled");
    expect(meta.operations.map((op: { operation: string }) => op.operation)).toContain("rejected");
  });

  it("revokes through the membership access ended listener (O1 wiring)", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const service = build(broker);
    const enrolled = await service.ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    const revokedByListener = vi.fn(async (endedCompanyId: string, endedUserId: string) => {
      await service.revokeUserToken(endedCompanyId, endedUserId);
    });
    setMembershipAccessEndedListener(revokedByListener);
    try {
      const access = accessService(db);
      const [member] = await db
        .select()
        .from(companyMemberships)
        .where(and(
          eq(companyMemberships.companyId, companyId),
          eq(companyMemberships.principalId, userId),
          eq(companyMemberships.principalType, "user"),
        ))
        .limit(1);
      expect(member).toBeTruthy();
      const result = await access.archiveMember(companyId, member!.id);
      expect(result).not.toBeNull();
      // The fire is post-commit; give the listener's promise a tick.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(revokedByListener).toHaveBeenCalledWith(companyId, userId);
      expect(broker.revokeToken).toHaveBeenCalledWith(enrolled.tokenId);
      expect(await tokenRow(companyId, userId)).toBeNull();
    } finally {
      setMembershipAccessEndedListener(null);
    }
  });
  it("never revokes the company gateway token or another member's token while reconciling", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const scope = scopeForCompany(companyId);
    broker.listTokens.mockResolvedValue([
      tokenSummary({ id: "company-token", name: scope, scope }),
      tokenSummary({ id: "other-member", name: "other", scope, subjectId: brokerSubjectForUser(randomUUID()) }),
      tokenSummary({ id: "stale-own", name: "own", scope, subjectId: brokerSubjectForUser(userId) }),
    ]);
    await build(broker).ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    expect(broker.revokeToken.mock.calls.map(([id]) => id)).toEqual(["stale-own"]);
  });

  it("upgrades a pre-subject personal-scope token once, keeping it as a read-only legacy token until retired", async () => {
    env.PILIBALA_CONNECTOR_BROKER_ADMIN_TOKEN = "admin-secret";
    const companyId = await seedCompany();
    const userId = await seedMember(companyId);
    const broker = fakeBroker();
    const service = build(broker);
    // Seed the AMB-516 state: an enrolled token in the personal scope.
    const legacyScope = scopeForUser(companyId, userId);
    broker.createToken.mockImplementationOnce(async (input) => ({
      token: "oct_legacy_value",
      record: tokenSummary({ id: "legacy-token", name: input.name, scope: legacyScope }),
    }));
    await service.ensureUserEnrollment(companyId, userId, { trigger: "manual" });
    const seeded = await tokenRow(companyId, userId);
    const seededMeta = (seeded!.providerMetadata as Record<string, any>).connectorBrokerUserToken;
    seededMeta.scope = legacyScope;
    delete seededMeta.subjectId;
    await db.update(companySecrets).set({ providerMetadata: { connectorBrokerUserToken: seededMeta } }).where(eq(companySecrets.id, seeded!.id));
    broker.listTokens.mockResolvedValue([tokenSummary({ id: "legacy-token", name: legacyScope, scope: legacyScope })]);
    broker.revokeToken.mockClear();

    const upgraded = await service.ensureUserEnrollment(companyId, userId, { trigger: "read" });
    expect(upgraded).toMatchObject({ state: "enrolled", scope: scopeForCompany(companyId), subjectId: brokerSubjectForUser(userId) });
    // The legacy token is not revoked: its scope's accounts are only reachable through it.
    expect(broker.revokeToken).not.toHaveBeenCalled();
    expect(await service.legacyUserTokenValue(companyId, userId)).toBe("oct_legacy_value");
    expect(await service.ensureUserTokenValue(companyId, userId)).not.toBe("oct_legacy_value");
    const [legacySecret] = await db.select().from(companySecrets).where(and(
      eq(companySecrets.companyId, companyId),
      eq(companySecrets.key, connectorBrokerLegacyUserTokenSecretKey(userId)),
    ));
    expect(legacySecret?.systemPurpose).toBe("connector_broker_user_token");

    // Upgrading is one-shot: the next touch is a fast path.
    broker.createToken.mockClear();
    await service.ensureUserEnrollment(companyId, userId, { trigger: "read" });
    expect(broker.createToken).not.toHaveBeenCalled();

    await service.retireLegacyUserToken(companyId, userId);
    expect(broker.revokeToken).toHaveBeenCalledWith("legacy-token");
    expect(await service.legacyUserTokenValue(companyId, userId)).toBeNull();
  });
});
