import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { applyPendingMigrations, closeRegisteredClients } from "./client.js";
export const QUIET_TEST_DATABASE_SQL = (databaseName) => `ALTER DATABASE "${databaseName}" SET client_min_messages = warning`;
export function testPostgresAdminUrl() {
    const value = process.env.PILIBALA_TEST_POSTGRES_ADMIN_URL?.trim();
    if (!value)
        return undefined;
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
        throw new Error("PILIBALA_TEST_POSTGRES_ADMIN_URL must be a PostgreSQL URL");
    }
    return value;
}
export async function checkTestPostgresAdmin(url) {
    const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice() { } });
    try {
        await sql `SELECT 1`;
    }
    finally {
        await sql.end({ timeout: 1 });
    }
}
export async function startTestPostgresDatabase(adminUrl) {
    const name = `pilibala_test_${randomUUID().replaceAll("-", "")}`;
    const setting = process.env.PILIBALA_TEST_POSTGRES_TEMPLATE;
    const template = setting === "0" ? undefined : setting;
    if (template && !/^pilibala_test_template_[a-f0-9]+$/.test(template)) {
        throw new Error("Invalid disposable test template name");
    }
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    const connectionString = url.toString();
    let cleaning = null;
    const cleanup = () => cleaning ??= (async () => {
        const dropAdmin = postgres(adminUrl, { max: 1, connect_timeout: 5, onnotice() { } });
        try {
            await closeRegisteredClients(connectionString, { scope: "database" });
            await dropAdmin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        }
        finally {
            await dropAdmin.end({ timeout: 1 });
        }
    })();
    const setupAdmin = postgres(adminUrl, { max: 1, connect_timeout: 5, onnotice() { } });
    let created = false;
    try {
        await setupAdmin.unsafe(`CREATE DATABASE "${name}"${template ? ` TEMPLATE "${template}"` : ""}`);
        created = true;
        await setupAdmin.unsafe(QUIET_TEST_DATABASE_SQL(name));
    }
    catch (error) {
        await setupAdmin.end({ timeout: 1 }).catch(() => { });
        if (created)
            await cleanup();
        throw error;
    }
    await setupAdmin.end({ timeout: 1 });
    try {
        await applyPendingMigrations(connectionString);
        return { connectionString, cleanup };
    }
    catch (error) {
        await cleanup();
        throw error;
    }
}
//# sourceMappingURL=test-postgres-admin.js.map