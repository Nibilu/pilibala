import type {
  ConnectorBrokerEnrollmentSnapshot,
  ConnectorBrokerEnrollmentStatusResponse,
  ConnectorBrokerManualRestoreInput,
} from "@pilibalaai/shared";
import { api } from "./client";

/**
 * Operator endpoints for the OpenConnector Broker enrollment service
 * (AMB-502 S5a routes + the AMB-519 G6 paste fallback). Every route is
 * instance-admin gated server-side; the management card mirrors that gate.
 */
export const connectorBrokerApi = {
  status: (companyId: string) =>
    api.get<ConnectorBrokerEnrollmentStatusResponse>(`/companies/${companyId}/connector-broker/enrollment`),
  pause: (companyId: string, reason?: string) =>
    api.post<{ enrollment: ConnectorBrokerEnrollmentSnapshot }>(`/companies/${companyId}/connector-broker/enrollment/pause`, reason ? { reason } : {}),
  resume: (companyId: string) =>
    api.post<{ enrollment: ConnectorBrokerEnrollmentSnapshot }>(`/companies/${companyId}/connector-broker/enrollment/resume`, {}),
  retry: (companyId: string) =>
    api.post<{ enrollment: ConnectorBrokerEnrollmentSnapshot }>(`/companies/${companyId}/connector-broker/enrollment/retry`, {}),
  rotate: (companyId: string, reason?: string) =>
    api.post<{ enrollment: ConnectorBrokerEnrollmentSnapshot }>(`/companies/${companyId}/connector-broker/enrollment/rotate`, reason ? { reason } : {}),
  manualRestore: (companyId: string, input: ConnectorBrokerManualRestoreInput) =>
    api.post<{ enrollment: ConnectorBrokerEnrollmentSnapshot }>(`/companies/${companyId}/connector-broker/enrollment/manual`, input),
};
