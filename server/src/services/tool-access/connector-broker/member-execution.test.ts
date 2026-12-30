import { describe, expect, it, vi } from "vitest";
import { brokerCallService, createBrokerMemberExecution, isOpenConnectorBrokerConnection } from "./member-execution.js";

/** Stub db returning the given active grants (the SQL filter is emulated by the caller). */
function dbWith(rows: Array<{ services: string[] | null }>) {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => rows.map((row) => ({ companyId: "co-1", agentId: "agent-1", userId: "user-1", status: "active", ...row })),
        }),
      }),
    }),
  } as never;
}

const call = { companyId: "co-1", agentId: "agent-1", responsibleUserId: "user-1" } as const;

describe("brokerCallService", () => {
  it("reads the service from actionId or the service argument", () => {
    expect(brokerCallService("execute_action", { actionId: "gmail.send_email", input: {} })).toBe("gmail");
    expect(brokerCallService("get_action_guide", { actionId: "github.get_issue" })).toBe("github");
    expect(brokerCallService("list_connections", { service: "gmail" })).toBe("gmail");
    expect(brokerCallService("search_actions", { query: "mail", service: "gmail" })).toBe("gmail");
  });

  it("names no service for unscoped or malformed calls", () => {
    expect(brokerCallService("list_apps", { service: "gmail" })).toBeNull();
    expect(brokerCallService("search_actions", { query: "mail" })).toBeNull();
    expect(brokerCallService("execute_action", { actionId: "nodot" })).toBeNull();
    expect(brokerCallService("execute_action", { actionId: "Bad Service.x" })).toBeNull();
    expect(brokerCallService("execute_action", null)).toBeNull();
  });
});

describe("isOpenConnectorBrokerConnection", () => {
  it("matches only the remote-MCP open-connector template", () => {
    expect(isOpenConnectorBrokerConnection({ transport: "mcp_remote", config: { sourceTemplateKey: "open-connector" } })).toBe(true);
    expect(isOpenConnectorBrokerConnection({ transport: "mcp_remote", config: { sourceTemplateKey: "github" } })).toBe(false);
    expect(isOpenConnectorBrokerConnection({ transport: "rest_api", config: { sourceTemplateKey: "open-connector" } })).toBe(false);
  });
});

describe("createBrokerMemberExecution", () => {
  it("uses the member token when the agent is authorized for the call's service", async () => {
    const userTokenValue = vi.fn(async () => "member-token");
    const resolve = createBrokerMemberExecution(dbWith([{ services: ["gmail"] }]), { userTokenValue });
    await expect(resolve({ ...call, toolName: "execute_action", parameters: { actionId: "gmail.send_email" } }))
      .resolves.toBe("Bearer member-token");
    expect(userTokenValue).toHaveBeenCalledWith("co-1", "user-1");
  });

  it("keeps the company credential without a grant for that service (fail closed)", async () => {
    const userTokenValue = vi.fn(async () => "member-token");
    const resolve = createBrokerMemberExecution(dbWith([{ services: ["github"] }]), { userTokenValue });
    await expect(resolve({ ...call, toolName: "execute_action", parameters: { actionId: "gmail.send_email" } })).resolves.toBeNull();
    const none = createBrokerMemberExecution(dbWith([]), { userTokenValue });
    await expect(none({ ...call, toolName: "list_connections", parameters: { service: "gmail" } })).resolves.toBeNull();
    expect(userTokenValue).not.toHaveBeenCalled();
  });

  it("keeps the company credential without an agent, a responsible user, a service, or an enrolled token", async () => {
    const userTokenValue = vi.fn(async () => null);
    const resolve = createBrokerMemberExecution(dbWith([{ services: null }]), { userTokenValue });
    const parameters = { actionId: "gmail.send_email" };
    await expect(resolve({ ...call, agentId: null, toolName: "execute_action", parameters })).resolves.toBeNull();
    await expect(resolve({ ...call, responsibleUserId: null, toolName: "execute_action", parameters })).resolves.toBeNull();
    await expect(resolve({ ...call, toolName: "list_apps", parameters: {} })).resolves.toBeNull();
    await expect(resolve({ ...call, toolName: "execute_action", parameters })).resolves.toBeNull();
    const failing = createBrokerMemberExecution(dbWith([{ services: null }]), { userTokenValue: async () => { throw new Error("broker down"); } });
    await expect(failing({ ...call, toolName: "execute_action", parameters })).resolves.toBeNull();
  });
});
