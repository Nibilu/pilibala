import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { agents } from "./agents.js";
import { companies } from "./companies.js";

/**
 * Standing "agent acts on behalf of this user" authorizations for OpenConnector
 * per-user services (AMB-523 G4). One row per (company, agent, user); run
 * scoping is enforcement-time (the agent run's responsible user is matched
 * against the active row), not row-per-run.
 */
export const agentUserAuthorizations = pgTable(
  "agent_user_authorizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    status: text("status").$type<"active" | "revoked">().notNull().default("active"),
    /** Allowed per_user services; null = every per_user service of this user. */
    services: jsonb("services").$type<string[] | null>(),
    grantedBy: text("granted_by"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    uniqueGrantIdx: uniqueIndex("agent_user_authorizations_company_agent_user_uq").on(
      table.companyId,
      table.agentId,
      table.userId,
    ),
    companyAgentIdx: index("agent_user_authorizations_company_agent_idx").on(table.companyId, table.agentId),
  }),
);
