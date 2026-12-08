export const PREPARED_QUERY_TEXT_LIMIT = 1_000;
export const PREPARED_QUERY_TEXT_MAX_LENGTH = 8_192;
export function createPreparedQueryState(options = {}) {
    return {
        limit: options.limit ?? PREPARED_QUERY_TEXT_LIMIT,
        maxLength: options.maxLength ?? PREPARED_QUERY_TEXT_MAX_LENGTH,
        texts: new Set(),
        demoted: new Set(),
        stats: { unprepared: 0, demoted: 0, retried: 0, restartedTransactions: 0 },
    };
}
export function preparedQueryStats(state) {
    return { texts: state.texts.size, ...state.stats };
}
export function isPreparedStatementFailure(error) {
    if (typeof error !== "object" || error === null)
        return false;
    const { code, routine, message } = error;
    if (code === "26000" || code === "42P05")
        return true;
    return code === "0A000" && (routine === "RevalidateCachedQuery"
        || (typeof message === "string" && message.includes("cached plan must not change result type")));
}
function shouldPrepare(state, text) {
    if (state.texts.has(text))
        return true;
    if (state.demoted.has(text) || text.length > state.maxLength || state.texts.size >= state.limit) {
        state.stats.unprepared++;
        return false;
    }
    state.texts.add(text);
    return true;
}
function demote(state, text) {
    if (state.demoted.has(text))
        return;
    state.texts.delete(text);
    state.demoted.add(text);
    state.stats.demoted++;
}
const TRANSACTION_SETUP = /^\s*set\s+transaction\b/i;
function scope(retry, begin, counts = { created: 0, executed: 0, setup: [] }) {
    return { retry, begin, counts };
}
function track(query, current, text, decide) {
    current.created++;
    let explicit = "prepare" in query.options ? query.options.prepare : undefined;
    const execution = { started: false, first: false };
    Object.defineProperty(query.options, "prepare", {
        enumerable: true,
        configurable: true,
        get: () => {
            if (!execution.started) {
                execution.started = true;
                execution.first = current.executed === current.setup.length;
                current.executed++;
                if (execution.first && text !== undefined && query.options.simple && TRANSACTION_SETUP.test(text))
                    current.setup.push(text);
            }
            return explicit ?? decide();
        },
        set: (value) => { explicit = value; },
    });
    return { execution, explicit: () => explicit };
}
export function installPreparedQueries(client, state = createPreparedQueryState()) {
    const visited = new WeakSet();
    function visit(value, current) {
        if ((typeof value !== "object" || value === null) && typeof value !== "function")
            return;
        if (visited.has(value))
            return;
        visited.add(value);
        const target = value;
        const unsafe = target.unsafe;
        if (typeof unsafe === "function") {
            target.unsafe = function (...args) {
                const index = args.length === 2 && !Array.isArray(args[1]) ? 1 : 2;
                const options = args[index];
                if (options !== undefined && (options === null || typeof options !== "object")) {
                    return Reflect.apply(unsafe, this, args);
                }
                if (index === 2 && args.length < 2)
                    args[1] = [];
                const text = args[0];
                args[index] = { prepare: true, ...options };
                if (typeof text !== "string")
                    return Reflect.apply(unsafe, this, args);
                const query = Reflect.apply(unsafe, this, args);
                const caller = (options !== undefined && "prepare" in options) || query.options.simple;
                if (!caller)
                    delete query.options.prepare;
                const tracked = track(query, current.counts, text, () => shouldPrepare(state, text));
                const reject = query.reject;
                query.reject = (error) => {
                    if (tracked.explicit() !== undefined || !isPreparedStatementFailure(error))
                        return reject(error);
                    demote(state, text);
                    if (query.cursorFn || query.forEachFn || query.onlyDescribe || options?.onexecute)
                        return reject(error);
                    const params = index === 2 ? args[1] : [];
                    const unprepared = { ...options, prepare: false };
                    if (current.retry === "statement") {
                        state.stats.retried++;
                        const retry = Reflect.apply(unsafe, this, [text, params, unprepared]);
                        retry.isRaw = query.isRaw;
                        retry.then(query.resolve, reject);
                        return;
                    }
                    if (current.retry !== "restart" || !tracked.execution.first || current.counts.created !== current.counts.executed)
                        return reject(error);
                    state.stats.restartedTransactions++;
                    const run = (sql, ...rest) => Reflect.apply(unsafe, this, [sql, ...rest]);
                    const steps = [run("rollback"), run(`begin ${current.begin ?? ""}`.trim()), ...current.counts.setup.map(setup => run(setup))];
                    const retry = run(text, params, unprepared);
                    retry.isRaw = query.isRaw;
                    Promise.all([...steps, retry]).then(results => query.resolve(results[results.length - 1]), reject);
                };
                return query;
            };
        }
        for (const method of ["begin", "savepoint"]) {
            const original = target[method];
            if (typeof original !== "function")
                continue;
            target[method] = function (...args) {
                const begin = method === "begin" && typeof args[0] === "string" ? args[0].replace(/[^a-z ]/ig, "") : undefined;
                const inner = method === "begin" ? scope("restart", begin) : scope("none", undefined, current.counts);
                const wrapped = args.map(arg => typeof arg !== "function" ? arg : function (...params) {
                    visit(params[0], inner);
                    return Reflect.apply(arg, this, [counted(params[0], inner), ...params.slice(1)]);
                });
                return Reflect.apply(original, this, wrapped);
            };
        }
        const reserve = target.reserve;
        if (typeof reserve === "function") {
            target.reserve = function (...args) {
                return Promise.resolve(Reflect.apply(reserve, this, args)).then(reserved => {
                    visit(reserved, scope("none"));
                    return reserved;
                });
            };
        }
    }
    function counted(sql, current) {
        if (typeof sql !== "function")
            return sql;
        return new Proxy(sql, {
            apply(target, self, args) {
                const result = Reflect.apply(target, self, args);
                const strings = args[0];
                if (Array.isArray(strings?.raw) && result instanceof Promise && "options" in result) {
                    track(result, current.counts, undefined, () => true);
                }
                return result;
            },
        });
    }
    visit(client, scope("statement"));
}
//# sourceMappingURL=prepared-queries.js.map