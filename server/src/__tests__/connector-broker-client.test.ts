import { describe, expect, it, vi } from "vitest";
import {
  ConnectorBrokerClientError,
  createConnectorBrokerClient,
} from "../services/tool-access/connector-broker/broker-client.js";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const summary = {
  id: "tok-1",
  name: "pilibala-12345678",
  scope: "pilibala-12345678",
  allowConnect: true,
  allowedActions: [],
  blockedActions: [],
  allowedProxies: [],
  allowedConnections: [],
  createdAt: "2026-12-22T00:00:00.000Z",
};

function client(fetchImpl: typeof fetch) {
  return createConnectorBrokerClient({
    baseUrl: "https://broker.example.test",
    adminToken: "admin-secret",
    fetchImpl,
    timeoutMs: 1_000,
  });
}

describe("connector broker admin client", () => {
  it("rejects non-HTTPS base URLs", () => {
    expect(() =>
      createConnectorBrokerClient({ baseUrl: "http://broker.example.test", adminToken: "x" }),
    ).toThrow(ConnectorBrokerClientError);
  });

  it("checks health through the admin token list (verified live: /v1/health is runtime-scoped)", async () => {
    const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
      expect(String(url)).toBe("https://broker.example.test/api/runtime-tokens");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer admin-secret");
      return jsonResponse(200, [summary]);
    });
    await expect(client(fetchImpl).health()).resolves.toEqual({ ok: true });
  });

  it("lists tokens and validates the summary shape", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, [summary]));
    const tokens = await client(fetchImpl).listTokens();
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({ id: "tok-1", name: "pilibala-12345678", scope: "pilibala-12345678" });
  });

  it("mints a scoped allowConnect token and returns the one-time secret", async () => {
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toEqual({ name: "pilibala-12345678", scope: "pilibala-12345678", allowConnect: true });
      return jsonResponse(200, { token: "oct_secret", record: summary });
    });
    const created = await client(fetchImpl).createToken({ name: "pilibala-12345678", scope: "pilibala-12345678", allowConnect: true });
    expect(created.token).toBe("oct_secret");
    expect(created.record.id).toBe("tok-1");
  });

  it("classifies admin rejection as a permanent auth failure", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(401, { error: "unauthorized" }));
    const error = await client(fetchImpl).health().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConnectorBrokerClientError);
    expect((error as ConnectorBrokerClientError).code).toBe("broker_admin_unauthorized");
    expect((error as ConnectorBrokerClientError).transient).toBe(false);
  });

  it("classifies 5xx as transient and 4xx input errors as permanent", async () => {
    const unavailable = await client(vi.fn(async () => jsonResponse(503, "down"))).listTokens().catch((caught: unknown) => caught);
    expect((unavailable as ConnectorBrokerClientError).transient).toBe(true);
    const invalid = await client(
      vi.fn(async () => jsonResponse(400, { error: "invalid_input" })),
    )
      .createToken({ name: "" })
      .catch((caught: unknown) => caught);
    expect((invalid as ConnectorBrokerClientError).code).toBe("broker_invalid_input");
    expect((invalid as ConnectorBrokerClientError).transient).toBe(false);
  });

  it("treats transport failures as transient", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("connect ECONNREFUSED");
    });
    const error = await client(fetchImpl).health().catch((caught: unknown) => caught);
    expect((error as ConnectorBrokerClientError).code).toBe("transport_error");
    expect((error as ConnectorBrokerClientError).transient).toBe(true);
  });

  it("rejects malformed responses instead of trusting them", async () => {
    const notArray = await client(vi.fn(async () => jsonResponse(200, { tokens: [] }))).listTokens().catch((caught: unknown) => caught);
    expect((notArray as ConnectorBrokerClientError).code).toBe("malformed_response");
    const noToken = await client(
      vi.fn(async () => jsonResponse(200, { record: summary })),
    )
      .createToken({ name: "x" })
      .catch((caught: unknown) => caught);
    expect((noToken as ConnectorBrokerClientError).code).toBe("malformed_response");
  });

  it("revokes by id", async () => {
    const fetchImpl = vi.fn(async (url: unknown) => {
      expect(String(url)).toBe("https://broker.example.test/api/runtime-tokens/tok-1");
      return jsonResponse(200, { id: "tok-1", revoked: true });
    });
    await expect(client(fetchImpl).revokeToken("tok-1")).resolves.toEqual({ id: "tok-1", revoked: true });
  });
});
