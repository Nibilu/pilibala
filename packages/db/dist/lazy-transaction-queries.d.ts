import { type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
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
export declare function drizzleWithLazyTransactionQueries<TSchema extends Record<string, unknown>, TClient extends postgres.Sql<any>>(client: TClient, schema: TSchema): PostgresJsDatabase<TSchema> & {
    $client: TClient;
};
//# sourceMappingURL=lazy-transaction-queries.d.ts.map