/**
 * AMB-508 S5a — server-side client for the company's OpenConnector broker
 * admin API (runtime token management).
 *
 * The broker's own source (`open-connector`, `src/server/api/policy-routes.ts`)
 * defines the contract this client speaks — all admin-scoped, all verified
 * against the live dev deployment (connector-clip.nibilu.in, 2026-12-22):
 *   GET    /api/runtime-tokens        → RuntimeTokenSummary[]
 *   POST   /api/runtime-tokens        → { token, record }  (token value only
 *                                        ever returned by creation)
 *   DELETE /api/runtime-tokens/:id    → { id, revoked: true }
 * `/v1/health` exists but is runtime-token-scoped and rejects the admin
 * credential, so liveness is checked through the admin token list instead.
 * A runtime token's `scope` and `allowConnect` are immutable; rotation is
 * revoke + create. Administration requires the deployment's admin token
 * (`OOMOL_CONNECT_ADMIN_TOKEN`) as a Bearer credential.
 *
 * Everything the broker returns is untrusted: responses are shape-checked
 * before use, and error codes are classified so the enrollment service can
 * apply its fixed retry policy (transient → backoff retry; auth/permanent →
 * escalate once) without string-matching human messages.
 */

export type ConnectorBrokerTokenSummary = {
  id: string;
  name: string;
  scope?: string;
  /** AMB-561: member identity inside `scope`; absent on company and legacy tokens. */
  subjectId?: string;
  allowConnect?: boolean;
  createdAt: string;
  lastUsedAt?: string;
};

export type ConnectorBrokerTokenCreation = {
  /** The minted token value (`oct_…`); the broker never returns it again. */
  token: string;
  record: ConnectorBrokerTokenSummary;
};

/** Stable machine codes the enrollment service branches on. */
export type ConnectorBrokerErrorCode =
  | "transport_error"
  | "response_timeout"
  | "malformed_response"
  | "broker_admin_unauthorized"
  | "broker_token_not_found"
  | "broker_invalid_input"
  | "broker_unavailable"
  | "broker_error";

export class ConnectorBrokerClientError extends Error {
  constructor(
    readonly code: ConnectorBrokerErrorCode,
    message: string,
    readonly status?: number,
    /** True when a retry with backoff can plausibly succeed (network/5xx/429). */
    readonly transient: boolean = false,
  ) {
    super(message);
    this.name = "ConnectorBrokerClientError";
  }
}

export interface ConnectorBrokerClient {
  readonly baseUrl: string;
  /** Admin-authenticated health of the broker deployment. */
  health(): Promise<{ ok: true }>;
  listTokens(): Promise<ConnectorBrokerTokenSummary[]>;
  createToken(input: {
    name: string;
    scope?: string;
    subjectId?: string;
    allowConnect?: boolean;
  }): Promise<ConnectorBrokerTokenCreation>;
  revokeToken(id: string): Promise<{ id: string; revoked: boolean }>;
}

export interface ConnectorBrokerClientOptions {
  /** Broker origin, e.g. `https://connector-clip.nibilu.in` (dev) or `https://connector.pilibala.in` (prod). HTTPS only. */
  baseUrl: string;
  /** The deployment's admin token (`OOMOL_CONNECT_ADMIN_TOKEN`). */
  adminToken: string;
  /** Test seam. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Per-request deadline. Defaults to 10s. */
  timeoutMs?: number;
}

function assertHttpsBaseUrl(baseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl.trim());
  } catch {
    throw new ConnectorBrokerClientError("broker_invalid_input", "Broker base URL is not a valid URL");
  }
  if (parsed.protocol !== "https:") {
    throw new ConnectorBrokerClientError("broker_invalid_input", "Broker base URL must use HTTPS");
  }
  return parsed.origin;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function summarizeFromRecord(value: unknown): ConnectorBrokerTokenSummary {
  if (!isRecord(value)) {
    throw new ConnectorBrokerClientError("malformed_response", "Broker token record is not an object");
  }
  const id = value.id;
  const name = value.name;
  const createdAt = value.createdAt;
  if (typeof id !== "string" || !id) {
    throw new ConnectorBrokerClientError("malformed_response", "Broker token record is missing id");
  }
  if (typeof name !== "string" || !name) {
    throw new ConnectorBrokerClientError("malformed_response", "Broker token record is missing name");
  }
  if (typeof createdAt !== "string" || !createdAt) {
    throw new ConnectorBrokerClientError("malformed_response", "Broker token record is missing createdAt");
  }
  return {
    id,
    name,
    ...(typeof value.scope === "string" ? { scope: value.scope } : {}),
    ...(typeof value.subjectId === "string" ? { subjectId: value.subjectId } : {}),
    ...(value.allowConnect === true ? { allowConnect: true } : {}),
    createdAt,
    ...(typeof value.lastUsedAt === "string" ? { lastUsedAt: value.lastUsedAt } : {}),
  };
}

function errorFromStatus(status: number, bodyText: string): ConnectorBrokerClientError {
  const detail = bodyText.slice(0, 300);
  if (status === 401 || status === 403) {
    return new ConnectorBrokerClientError(
      "broker_admin_unauthorized",
      `Broker rejected the admin credential (HTTP ${status}).`,
      status,
    );
  }
  if (status === 404) {
    return new ConnectorBrokerClientError("broker_token_not_found", "Broker token not found (HTTP 404).", status);
  }
  if (status === 400 || status === 422) {
    return new ConnectorBrokerClientError("broker_invalid_input", `Broker rejected the request (HTTP ${status}): ${detail}`, status);
  }
  if (status === 429 || status >= 500) {
    return new ConnectorBrokerClientError(
      "broker_unavailable",
      `Broker temporarily unavailable (HTTP ${status}).`,
      status,
      true,
    );
  }
  return new ConnectorBrokerClientError("broker_error", `Broker request failed (HTTP ${status}): ${detail}`, status);
}

export function createConnectorBrokerClient(options: ConnectorBrokerClientOptions): ConnectorBrokerClient {
  const baseUrl = assertHttpsBaseUrl(options.baseUrl);
  const adminToken = options.adminToken;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? 10_000;

  async function request(path: string, init: RequestInit): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
          ...(isRecord(init.headers) ? init.headers as Record<string, string> : {}),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ConnectorBrokerClientError(
        /abort/i.test(message) ? "response_timeout" : "transport_error",
        `Broker request failed: ${message}`,
        undefined,
        true,
      );
    } finally {
      clearTimeout(timer);
    }
    const bodyText = await response.text().catch(() => "");
    if (!response.ok) throw errorFromStatus(response.status, bodyText);
    if (!bodyText) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      throw new ConnectorBrokerClientError("malformed_response", "Broker response is not valid JSON", response.status);
    }
    return parsed;
  }

  return {
    baseUrl,
    async health() {
      // /v1/health is runtime-token-scoped on real deployments; the admin token
      // proves liveness through the admin token list instead.
      await this.listTokens();
      return { ok: true as const };
    },
    async listTokens() {
      const body = await request("/api/runtime-tokens", { method: "GET" });
      if (!Array.isArray(body)) {
        throw new ConnectorBrokerClientError("malformed_response", "Broker token list is not an array");
      }
      return body.map(summarizeFromRecord);
    },
    async createToken(input) {
      const body = await request("/api/runtime-tokens", {
        method: "POST",
        body: JSON.stringify({
          name: input.name,
          ...(input.scope !== undefined ? { scope: input.scope } : {}),
          ...(input.subjectId !== undefined ? { subjectId: input.subjectId } : {}),
          ...(input.allowConnect !== undefined ? { allowConnect: input.allowConnect } : {}),
        }),
      });
      if (!isRecord(body) || typeof body.token !== "string" || !body.token) {
        throw new ConnectorBrokerClientError("malformed_response", "Broker token creation response is missing the token value");
      }
      return { token: body.token, record: summarizeFromRecord(body.record) };
    },
    async revokeToken(id) {
      const body = await request(`/api/runtime-tokens/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!isRecord(body) || body.revoked !== true) {
        throw new ConnectorBrokerClientError("malformed_response", "Broker token revocation response missing revoked flag");
      }
      return { id, revoked: true };
    },
  };
}
