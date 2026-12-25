/**
 * AMB-519 G6 — contract types for the OpenConnector Broker enrollment status
 * surfaced by `GET /companies/:id/connector-broker/enrollment` and consumed by
 * the Settings connector management page (S5d). Mirrors the snapshot built by
 * `server/src/services/tool-access/connector-broker/enrollment.ts`.
 */
export type ConnectorBrokerEnrollmentState = "idle" | "enrolled" | "waiting_credentials" | "error";
export type ConnectorBrokerEnrollmentSnapshot = {
    companyId: string;
    state: ConnectorBrokerEnrollmentState;
    paused: boolean;
    brokerTokenId: string | null;
    brokerScope: string | null;
    connectionId: string | null;
    lastError: string | null;
    lastErrorCode: string | null;
    nextAttemptAt: string | null;
    consecutiveHealthFailures: number;
    lastEnrolledAt: string | null;
    lastRotationAt: string | null;
};
/** Admin-authenticated broker probe result: origin + where the admin token lives. */
export type ConnectorBrokerHealth = {
    ok: true;
    baseUrl: string;
    tokenSource: "company_secret" | "env" | "none";
} | {
    ok: false;
    error: string;
};
export type ConnectorBrokerEnrollmentStatusResponse = {
    enrollment: ConnectorBrokerEnrollmentSnapshot;
    broker: ConnectorBrokerHealth;
    operatorUserId: string;
};
/**
 * Manual restore (G6 paste fallback): the operator pastes a runtime `oc_…`
 * token from the broker console and, when the default endpoint is wrong, the
 * broker MCP URL. The server builds or repairs the managed gateway connection
 * with it and flips the enrollment back to a verified state.
 */
export type ConnectorBrokerManualRestoreInput = {
    token: string;
    mcpUrl?: string;
    reason?: string;
};
//# sourceMappingURL=connector-broker.d.ts.map