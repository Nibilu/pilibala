/**
 * AMB-561 — agent execution against a member's private broker accounts.
 *
 * The company gateway credential sees only the company's shared broker
 * connections. When an agent runs for a responsible user and that user has
 * authorized the agent for the call's service (`agent_user_authorizations`),
 * the call is sent with the user's own broker token instead. The broker then
 * also resolves that user's private connections, and never another member's.
 *
 * Every other case keeps the company credential (shared accounts only), so a
 * missing authorization or enrollment fails closed rather than widening access.
 */
import type { Db } from "@pilibalaai/db";
import { OPEN_CONNECTOR_SERVICE_PATTERN } from "@pilibalaai/shared";
import { findActiveAgentUserAuthorization } from "./agent-authorizations.js";

const BROKER_SERVICE_PATTERN = OPEN_CONNECTOR_SERVICE_PATTERN;

/**
 * The service a broker MCP tool call targets, read from its arguments:
 * `service` (list_connections / search_actions) or the `<service>.` prefix of
 * `actionId` (get_action_guide / execute_action). Null when the call names no
 * single service.
 */
export function brokerCallService(toolName: string, parameters: unknown): string | null {
  if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) return null;
  const args = parameters as Record<string, unknown>;
  let service: string | null = null;
  if (toolName === "execute_action" || toolName === "get_action_guide") {
    const actionId = typeof args.actionId === "string" ? args.actionId : "";
    const dot = actionId.indexOf(".");
    service = dot > 0 ? actionId.slice(0, dot) : null;
  } else if (toolName === "list_connections" || toolName === "search_actions") {
    service = typeof args.service === "string" ? args.service : null;
  }
  return service && BROKER_SERVICE_PATTERN.test(service) ? service : null;
}

export function isOpenConnectorBrokerConnection(connection: {
  transport: string;
  config?: { sourceTemplateKey?: unknown } | null;
}): boolean {
  return connection.transport === "mcp_remote" && connection.config?.sourceTemplateKey === "open-connector";
}

export type BrokerMemberAuthorizationInput = {
  companyId: string;
  agentId: string | null | undefined;
  responsibleUserId: string | null | undefined;
  toolName: string;
  parameters: unknown;
};

export function createBrokerMemberExecution(
  db: Pick<Db, "select">,
  deps: { userTokenValue: (companyId: string, userId: string) => Promise<string | null> },
) {
  /**
   * `Bearer <member token>` when the agent may act for its responsible user on
   * this call's service; otherwise null (keep the company credential).
   */
  return async function brokerMemberAuthorization(input: BrokerMemberAuthorizationInput): Promise<string | null> {
    const { companyId, agentId, responsibleUserId } = input;
    if (!agentId || !responsibleUserId) return null;
    const service = brokerCallService(input.toolName, input.parameters);
    if (!service) return null;
    const grant = await findActiveAgentUserAuthorization(db, { companyId, agentId, userId: responsibleUserId, service });
    if (!grant) return null;
    const token = await deps.userTokenValue(companyId, responsibleUserId).catch(() => null);
    return token ? `Bearer ${token}` : null;
  };
}
