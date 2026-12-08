import { PgDialect } from "drizzle-orm/pg-core";
import { RelationalQueryBuilder } from "drizzle-orm/pg-core/query-builders/query";
import { drizzle } from "drizzle-orm/postgres-js";
import { statementCountingLogger } from "./statement-count.js";
/**
 * `drizzle(client, { schema })` whose transactions build `tx.query` on first
 * read instead of at `BEGIN`.
 *
 * Drizzle constructs one relational query builder per schema table for every
 * database object it creates, and it creates one for each transaction and each
 * savepoint. With the Pilibala schema that is about 100 KB per transaction,
 * for an API that almost no transaction reads.
 *
 * Transactions are therefore opened through a second Drizzle client on the same
 * postgres.js client, created without the schema. `BEGIN`, `SAVEPOINT`, commit,
 * rollback and connection handling stay Drizzle's and the driver's own. A
 * transaction that does read `tx.query` gets the builders Drizzle would have
 * built, bound to that transaction's session, and `tx._` still describes the
 * schema.
 *
 * Both clients count each statement through `statementCountingLogger`, and
 * otherwise both clients and the builders' dialect take Drizzle's defaults. A
 * Drizzle option added here (`casing`, `cache`) must go to all three.
 */
export function drizzleWithLazyTransactionQueries(client, schema) {
    const db = drizzle(client, { schema, logger: statementCountingLogger });
    const tables = db._.schema;
    if (!tables)
        return db;
    const { fullSchema, tableNamesMap } = db._;
    const transactions = drizzle(client, { logger: statementCountingLogger });
    const dialect = new PgDialect();
    const resolved = (value) => ({ value, writable: true, enumerable: true, configurable: true });
    const lazyQuery = {
        enumerable: true,
        configurable: true,
        get() {
            const query = {};
            for (const [name, table] of Object.entries(tables)) {
                query[name] = new RelationalQueryBuilder(fullSchema, tables, tableNamesMap, fullSchema[name], table, dialect, this._.session);
            }
            Object.defineProperty(this, "query", resolved(query));
            return query;
        },
        set(value) {
            Object.defineProperty(this, "query", resolved(value));
        },
    };
    const within = (callback) => (tx) => {
        tx._.schema = tables;
        tx._.fullSchema = fullSchema;
        tx._.tableNamesMap = tableNamesMap;
        Object.defineProperty(tx, "query", lazyQuery);
        const savepoint = tx.transaction;
        tx.transaction = function (nested, ...rest) {
            return Reflect.apply(savepoint, this, [within(nested), ...rest]);
        };
        return callback(tx);
    };
    db.transaction = (callback, ...rest) => transactions.transaction(within(callback), ...rest);
    return db;
}
//# sourceMappingURL=lazy-transaction-queries.js.map