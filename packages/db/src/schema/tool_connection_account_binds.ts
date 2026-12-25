import { foreignKey, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companies } from "./companies.js";
import { toolConnections } from "./tool_access.js";

/**
 * Who bound an upstream broker account, recorded at bind completion (G3).
 * One row per broker managed connection; the newest successful bind wins.
 * Historical bindings recorded before this table exist simply have no row,
 * which the UI renders as an unknown (pre-migration) binder.
 */
export const toolConnectionAccountBinds = pgTable("tool_connection_account_binds", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull(),
  /** Broker service slug (e.g. "gmail"); matches the broker's ManagedConnectionSummary.service. */
  service: text("service").notNull(),
  /** Broker connection id (its stable managed-connection identity). */
  accountKey: text("account_key").notNull(),
  boundByUserId: text("bound_by_user_id"),
  /** Display-name snapshot taken at bind time; survives later profile renames. */
  boundByLabel: text("bound_by_label"),
  boundAt: timestamp("bound_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("tool_connection_account_binds_account_uq").on(t.companyId, t.connectionId, t.service, t.accountKey),
  foreignKey({ columns: [t.companyId, t.connectionId], foreignColumns: [toolConnections.companyId, toolConnections.id], name: "tool_connection_account_binds_company_connection_fk" }).onDelete("cascade"),
]);
