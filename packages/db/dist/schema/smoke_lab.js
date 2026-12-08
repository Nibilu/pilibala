import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { companies } from "./companies.js";
export const smokeRuns = pgTable("smoke_runs", {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    trigger: text("trigger").$type().notNull(),
    status: text("status").$type().notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    summary: jsonb("summary").$type().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
    index("smoke_runs_company_started_idx").on(table.companyId, table.startedAt),
    index("smoke_runs_company_status_idx").on(table.companyId, table.status),
]);
export const smokeRunSteps = pgTable("smoke_run_steps", {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    runId: uuid("run_id").notNull().references(() => smokeRuns.id, { onDelete: "cascade" }),
    path: text("path").$type().notNull(),
    scenarioStep: text("scenario_step").notNull(),
    status: text("status").$type().notNull(),
    detail: text("detail"),
    screenshotArtifactRef: jsonb("screenshot_artifact_ref").$type(),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
    index("smoke_run_steps_company_run_idx").on(table.companyId, table.runId),
    index("smoke_run_steps_company_path_idx").on(table.companyId, table.path),
]);
//# sourceMappingURL=smoke_lab.js.map