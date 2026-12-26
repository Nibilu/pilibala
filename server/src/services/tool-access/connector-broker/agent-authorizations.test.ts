import { describe, expect, it } from "vitest";
import { findActiveAgentUserAuthorization } from "./agent-authorizations.js";

/**
 * Stub db: the SQL WHERE clause (company/agent/user match, status='active',
 * expiry) is emulated by pre-filtering; only the JS-side services whitelist
 * logic is under test here.
 */
function dbWith(rows: Array<{ status: string; services: string[] | null; expiresAt?: Date }>) {
  const active = rows.filter((row) => row.status === "active");
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => active.map((row) => ({ companyId: "co-1", agentId: "agent-1", userId: "user-1", grantedBy: null, ...row })),
        }),
      }),
    }),
  } as never;
}

const base = { companyId: "co-1", agentId: "agent-1", userId: "user-1" } as const;

describe("findActiveAgentUserAuthorization", () => {
  it("returns null when no active grant exists", async () => {
    expect(await findActiveAgentUserAuthorization(dbWith([]), { ...base, service: "gmail" })).toBeNull();
    expect(await findActiveAgentUserAuthorization(dbWith([{ status: "revoked", services: null }]), { ...base, service: "gmail" })).toBeNull();
  });

  it("accepts a null-services grant as covering every per_user service", async () => {
    const grant = await findActiveAgentUserAuthorization(dbWith([{ status: "active", services: null }]), { ...base, service: "gmail" });
    expect(grant?.services).toBeNull();
  });

  it("accepts a whitelist grant that includes the requested service", async () => {
    const grant = await findActiveAgentUserAuthorization(dbWith([{ status: "active", services: ["slack", "gmail"] }]), { ...base, service: "gmail" });
    expect(grant).not.toBeNull();
  });

  it("rejects a whitelist grant that excludes the requested service", async () => {
    expect(await findActiveAgentUserAuthorization(dbWith([{ status: "active", services: ["slack"] }]), { ...base, service: "gmail" })).toBeNull();
  });

  it("prefers a null-services grant over a non-matching whitelist", async () => {
    const grant = await findActiveAgentUserAuthorization(
      dbWith([{ status: "active", services: ["slack"] }, { status: "active", services: null }]),
      { ...base, service: "gmail" },
    );
    expect(grant?.services).toBeNull();
  });
});
