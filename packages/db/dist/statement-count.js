let statements = 0;
export const statementCountingLogger = {
    logQuery() {
        statements += 1;
    },
};
export function databaseStatementCount() {
    return statements;
}
//# sourceMappingURL=statement-count.js.map