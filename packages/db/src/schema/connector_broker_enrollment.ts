import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { companies } from "./companies.js";

/**
 * One row per company for the OpenConnector Broker auto-enrollment service
 * (AMB-508 S5a). The service mints a company-scoped runtime token on the
 * broker and creates/refreshes the company's "OpenConnector Broker" tool
 * connection. This table carries the idempotency and escalation state that
 * must survive restarts: whether enrollment is paused, how far the retry
 * backoff has advanced, which broker token record the stored credential
 * corresponds to, and which failure was last escalated so the same failure is
 * only announced once until it is fixed.
 */
export const connectorBrokerEnrollments = pgTable("connector_broker_enrollments", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  /** Operator pause switch for the automatic enrollment service. */
  paused: boolean("paused").notNull().default(false),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  pausedByUserId: text("paused_by_user_id"),
  /**
   * idle: never attempted. enrolled: token + connection verified in place.
   * waiting_credentials: the broker admin token secret is missing.
   * error: the last attempt exhausted its retries.
   */
  status: text("status").notNull().default("idle"),
  lastError: text("last_error"),
  lastErrorCode: text("last_error_code"),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  /** Read-path triggers stay silent until this moment (exponential backoff). */
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
  /** Consecutive failed enrollment operations; resets on success. */
  failureCount: integer("failure_count").notNull().default(0),
  /** Broker-side runtime token record (id + immutable scope) for rotation. */
  brokerTokenId: text("broker_token_id"),
  brokerTokenName: text("broker_token_name"),
  brokerScope: text("broker_scope"),
  brokerMcpUrl: text("broker_mcp_url"),
  /** The "OpenConnector Broker" tool connection this service manages. */
  connectionId: uuid("connection_id"),
  /** Consecutive failed periodic health checks of the broker connection. */
  consecutiveHealthFailures: integer("consecutive_health_failures").notNull().default(0),
  /**
   * Failure fingerprint (code) already escalated to the inbox. The same
   * failure is escalated once and stays quiet until this key is cleared by a
   * recovery or changed by a different failure.
   */
  escalatedFailureKey: text("escalated_failure_key"),
  escalatedAt: timestamp("escalated_at", { withTimezone: true }),
  lastEnrolledAt: timestamp("last_enrolled_at", { withTimezone: true }),
  lastRotationAt: timestamp("last_rotation_at", { withTimezone: true }),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ConnectorBrokerEnrollmentRow = typeof connectorBrokerEnrollments.$inferSelect;
export type NewConnectorBrokerEnrollment = typeof connectorBrokerEnrollments.$inferInsert;
