import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { getTableName, is, Table } from "drizzle-orm";
const GROUP_PAGE_SIZE = 128;
const SAMPLE_EVERY = 16;
const MAX_SAMPLE_CELLS = 256;
const MAX_SAMPLE_STRING_LENGTH = 16_384;
const MAX_SAMPLE_STRING_UNITS = 65_536;
const MAX_SAMPLE_BYTES = 65_536;
let operationScope = new AsyncLocalStorage();
const captureWindows = new Set();
export function withDatabaseOperation(owner, action) {
    for (const armed of captureWindows) {
        if (armed())
            return operationScope.run(owner, action);
    }
    return action();
}
export function responseCaptureWindow(value, now = Date.now()) {
    if (!value)
        return;
    const parts = value.split("/");
    if (parts.length !== 2 || parts.some(part => !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(part)))
        return;
    const start = Date.parse(parts[0]), end = Date.parse(parts[1]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 60_000 || end <= now || start > now + 30 * 60_000)
        return;
    return { start, end };
}
export function publicDatabaseCallers(stack, bundled = false) {
    const callers = [];
    for (const line of (stack ?? "").split("\n")) {
        const match = line.match(/[/\\]server[/\\](?:src|dist)[/\\]((?:services|routes|modules|middleware)[/\\][A-Za-z0-9_./\\-]+\.[cm]?[jt]s):(\d+):(\d+)/);
        if (!match) {
            const bundledMatch = line.match(/[/\\]server[/\\]dist-runtime[/\\]((?:server|index|chunk-[A-Z0-9]{8})\.mjs):([1-9]\d{0,8}):([1-9]\d{0,8})\)?$/);
            // The wrapper boundary makes the first generated frame the application
            // call site. Deeper frames may be capture/transaction helpers in this same
            // chunk, so retain only this build-specific anchor without source maps.
            if (bundledMatch && bundled) {
                callers.push(`dist-runtime/${bundledMatch[1]}:${bundledMatch[2]}:${bundledMatch[3]}`);
                break;
            }
            continue;
        }
        const relative = match[1].replaceAll("\\", "/");
        if (relative.split("/").includes(".."))
            continue;
        const caller = `${relative}:${match[2]}:${match[3]}`;
        if (!callers.includes(caller))
            callers.push(caller);
        if (callers.length === 4)
            break;
    }
    return callers;
}
function responseValueSize(value) {
    const columns = value && typeof value === "object" ? value.columns : undefined;
    if (!Array.isArray(value) || !Array.isArray(columns)) {
        return { bytes: 0, measuredValues: 0, unmeasuredValues: 1 };
    }
    let bytes = 0, measuredValues = 0, visitedValues = 0, stringUnits = 0;
    const totalValues = value.length * columns.length;
    if (columns.length === 0)
        return { bytes: 0, measuredValues: 0, unmeasuredValues: 0 };
    for (const row of value) {
        for (let index = 0; index < columns.length; index += 1) {
            if (visitedValues >= MAX_SAMPLE_CELLS || bytes >= MAX_SAMPLE_BYTES) {
                return { bytes, measuredValues, unmeasuredValues: totalValues - measuredValues };
            }
            visitedValues += 1;
            const cell = Array.isArray(row) ? row[index] : row[columns[index].name];
            let size;
            if (cell === null || cell === undefined)
                size = 0;
            else if (typeof cell === "string") {
                if (cell.length > MAX_SAMPLE_STRING_LENGTH || stringUnits + cell.length > MAX_SAMPLE_STRING_UNITS)
                    continue;
                stringUnits += cell.length;
                size = Buffer.byteLength(cell);
            }
            else if (typeof cell === "boolean")
                size = 1;
            else if (typeof cell === "number")
                size = Buffer.byteLength(String(cell));
            else if (typeof cell === "bigint" && cell >= -9223372036854775808n && cell <= 9223372036854775807n)
                size = Buffer.byteLength(String(cell));
            else
                continue;
            if (bytes + size > MAX_SAMPLE_BYTES)
                continue;
            measuredValues += 1;
            bytes += size;
        }
    }
    return { bytes, measuredValues, unmeasuredValues: totalValues - measuredValues };
}
export function createDatabaseResponseCapture(window, emit, now = Date.now) {
    if (!Number.isFinite(new Date(window.start).getTime()) || !Number.isFinite(new Date(window.end).getTime()) ||
        window.end <= window.start || window.end - window.start > 60_000)
        throw new Error("Invalid database response capture window");
    const id = randomUUID(), entries = new Map();
    const roots = new WeakSet(), queries = new WeakSet(), factories = new WeakSet();
    const clients = new WeakSet(), driverQueries = new WeakSet();
    const scope = new AsyncLocalStorage();
    let closed = false, inFlight = 0, started = 0, completed = 0, overflowCalls = 0;
    const send = (event) => { try {
        emit(event);
    }
    catch { } };
    const expired = () => closed || now() >= window.end;
    const active = () => !expired() && now() >= window.start;
    const armed = () => !expired();
    captureWindows.add(armed);
    const flush = () => {
        if (closed)
            return;
        closed = true;
        clearTimeout(timer);
        captureWindows.delete(armed);
        if (captureWindows.size === 0) {
            operationScope.disable();
            operationScope = new AsyncLocalStorage();
        }
        scope.disable();
        const ordered = [...entries.values()].sort((a, b) => b.calls - a.calls);
        for (const [groupIndex, entry] of ordered.entries())
            send({ event: "pilibala.db_response_capture.entry.v2", captureId: id,
                groupIndex, groupPage: Math.floor(groupIndex / GROUP_PAGE_SIZE),
                ...entry });
        send({ event: "pilibala.db_response_capture.summary.v2", captureId: id,
            windowStart: new Date(window.start).toISOString(), windowEnd: new Date(window.end).toISOString(),
            closedAt: new Date(now()).toISOString(),
            startedQueries: started, completedQueries: completed, inFlightAtEnd: inFlight, groups: entries.size,
            groupPageSize: GROUP_PAGE_SIZE, groupPages: Math.ceil(ordered.length / GROUP_PAGE_SIZE),
            overflowCalls, rows: ordered.reduce((sum, entry) => sum + entry.rows, 0),
            sampledResults: ordered.reduce((sum, entry) => sum + entry.sampledResults, 0),
            sampledValueBytes: ordered.reduce((sum, entry) => sum + entry.sampledValueBytes, 0),
            sizingWallMs: ordered.reduce((sum, entry) => sum + entry.sizingWallMs, 0),
            sampleEvery: SAMPLE_EVERY, sampling: "first-and-every-16th-successful-result-per-group",
            maxSampleCells: MAX_SAMPLE_CELLS, maxSampleStringLength: MAX_SAMPLE_STRING_LENGTH,
            maxSampleStringUnits: MAX_SAMPLE_STRING_UNITS, maxSampleBytes: MAX_SAMPLE_BYTES,
            rowValuesLogged: false, sqlOrParametersLogged: false, wireBytesMeasured: false,
            measurementBoundary: "postgres-js results before Drizzle column decoding",
            wallTimeBoundary: "first query consumption to driver result; includes queue, database, network and event-loop waits; not CPU",
            byteMeasurement: "sampled primitive values only; complex/oversized/budget-exceeding values unmeasured; no extrapolation",
            relationalQueriesMeasured: true, unsafeDriverQueriesMeasured: true,
            taggedDriverQueriesMeasured: false, streamingQueriesMeasured: false });
        entries.clear();
    };
    const timer = setTimeout(flush, Math.max(0, window.end - now()));
    timer.unref();
    function finish(metadata, value, failed, startedAt) {
        if (!active())
            return;
        inFlight -= 1;
        completed += 1;
        try {
            let key = JSON.stringify(metadata);
            if (!entries.has(key) && entries.size >= 2047) {
                overflowCalls += 1;
                metadata = { owner: "other", operation: "other", table: "other", callers: [] };
                key = "overflow";
            }
            let entry = entries.get(key);
            if (!entry) {
                entry = { ...metadata, calls: 0, rows: 0, queryErrors: 0, totalWallMs: 0, maxWallMs: 0,
                    sampledResults: 0, sampledRows: 0, sampledValueBytes: 0, maxSampledValueBytes: 0,
                    measuredValues: 0, unmeasuredValues: 0, incompleteSamples: 0, sizingWallMs: 0 };
                entries.set(key, entry);
            }
            entry.calls += 1;
            const wallMs = performance.now() - startedAt;
            entry.totalWallMs += wallMs;
            entry.maxWallMs = Math.max(entry.maxWallMs, wallMs);
            if (failed) {
                entry.queryErrors += 1;
                return;
            }
            entry.rows += Array.isArray(value) ? value.length : 0;
            if ((entry.calls - entry.queryErrors - 1) % SAMPLE_EVERY !== 0)
                return;
            entry.sampledResults += 1;
            entry.sampledRows += Array.isArray(value) ? value.length : 0;
            const sizingStartedAt = performance.now();
            try {
                const size = responseValueSize(value);
                entry.sampledValueBytes += size.bytes;
                entry.maxSampledValueBytes = Math.max(entry.maxSampledValueBytes, size.bytes);
                entry.measuredValues += size.measuredValues;
                entry.unmeasuredValues += size.unmeasuredValues;
                if (size.unmeasuredValues)
                    entry.incompleteSamples += 1;
            }
            catch {
                entry.incompleteSamples += 1;
            }
            finally {
                entry.sizingWallMs += performance.now() - sizingStartedAt;
            }
        }
        catch { }
    }
    function execute(action, metadata) {
        if (!active())
            return action();
        inFlight += 1;
        started += 1;
        const owned = { ...metadata, owner: operationScope.getStore() ?? "unattributed" };
        const startedAt = performance.now();
        let result;
        try {
            result = action();
        }
        catch (error) {
            finish(owned, undefined, true, startedAt);
            throw error;
        }
        let asynchronous = false;
        try {
            asynchronous = Boolean(result && typeof result.then === "function");
        }
        catch { }
        if (asynchronous) {
            return Promise.resolve(result).then(value => { finish(owned, value, false, startedAt); return value; }, error => { finish(owned, undefined, true, startedAt); throw error; });
        }
        finish(owned, result, false, startedAt);
        return result;
    }
    return { window, roots, queries, factories, clients, driverQueries, scope, active, expired, execute, flush };
}
let environmentCapture;
function pacedCaptureLogger() {
    const pending = [];
    let timer;
    const drain = () => {
        timer = undefined;
        for (const event of pending.splice(0, 64)) {
            try {
                console.info(JSON.stringify(event));
            }
            catch { }
        }
        if (pending.length) {
            timer = setTimeout(drain, 1_000);
            timer.unref();
        }
    };
    return (event) => {
        pending.push(event);
        if (!timer) {
            timer = setTimeout(drain, 0);
            timer.unref();
        }
    };
}
export function databaseResponseCaptureFromEnv(env = process.env) {
    const key = env.PILIBALA_DB_RESPONSE_CAPTURE_WINDOW;
    const window = responseCaptureWindow(key);
    if (!key || !window)
        return;
    if (environmentCapture?.key === key)
        return environmentCapture.capture;
    const capture = createDatabaseResponseCapture(window, pacedCaptureLogger());
    environmentCapture = { key, capture };
    return capture;
}
export function installDatabaseResponseCapture(db, schema, capture = databaseResponseCaptureFromEnv()) {
    if (!capture || capture.expired())
        return db;
    const tables = new Set(Object.values(schema).filter(value => is(value, Table)).map(table => getTableName(table)));
    const object = (value) => value !== null && typeof value === "object";
    function replace(target, name, replacement) {
        const original = target[name];
        if (typeof original !== "function")
            return;
        try {
            target[name] = replacement(original);
        }
        catch { }
    }
    function tableName(value) {
        try {
            if (is(value, Table)) {
                const name = getTableName(value);
                if (tables.has(name))
                    return name;
            }
        }
        catch { }
        return "other";
    }
    function query(value, metadata) {
        if (!object(value) || capture.queries.has(value))
            return;
        capture.queries.add(value);
        replace(value, "execute", original => function (...args) {
            if (capture.expired())
                return Reflect.apply(original, this, args);
            return capture.scope.run(metadata, () => Reflect.apply(original, this, args));
        });
        replace(value, "prepare", original => function (...args) {
            const prepared = Reflect.apply(original, this, args);
            try {
                query(prepared, metadata);
            }
            catch { }
            return prepared;
        });
    }
    function factory(value, step, metadata, from = false) {
        if (!object(value) || capture.factories.has(value))
            return;
        capture.factories.add(value);
        replace(value, step, original => function (...args) {
            const result = Reflect.apply(original, this, args);
            try {
                query(result, { ...metadata, table: from ? tableName(args[0]) : metadata.table });
            }
            catch { }
            return result;
        });
    }
    function driverQuery(value, metadata) {
        if (!object(value) || capture.driverQueries.has(value))
            return;
        capture.driverQueries.add(value);
        let consumed = false;
        replace(value, "then", original => function (...handlers) {
            if (consumed || !capture.active()) {
                consumed = true;
                return Reflect.apply(original, this, handlers);
            }
            consumed = true;
            const result = capture.execute(() => Reflect.apply(original, this, []), metadata);
            return Reflect.apply(result.then, result, handlers);
        });
        for (const method of ["execute", "cursor", "forEach", "readable", "writable"]) {
            replace(value, method, original => function (...args) {
                consumed = true;
                return Reflect.apply(original, this, args);
            });
        }
    }
    function callers(boundary, bundled) {
        if (!capture.active())
            return [];
        const owner = operationScope.getStore();
        if (owner && owner !== "http.request")
            return [];
        const error = {};
        Error.captureStackTrace(error, boundary);
        return publicDatabaseCallers(error.stack, bundled);
    }
    function sqlMetadata(value, boundary) {
        const scoped = capture.scope.getStore();
        const text = typeof value === "string" ? value : "";
        let table = "other";
        for (const match of text.matchAll(/\b(?:from|update|into)\s+"([A-Za-z0-9_]+)"/gi)) {
            if (tables.has(match[1])) {
                table = match[1];
                break;
            }
        }
        return scoped ? { ...scoped, table: scoped.table === "other" ? table : scoped.table }
            : { operation: text.match(/^\s*(select|insert|update|delete)\b/i)?.[1]?.toLowerCase() ?? "execute",
                // Unscoped driver calls can come through bundled ORM helpers. Their
                // generated locations are not trustworthy application construction sites.
                table, callers: callers(boundary, false) };
    }
    function client(value) {
        if ((!object(value) && typeof value !== "function") || capture.clients.has(value))
            return;
        capture.clients.add(value);
        const target = value;
        replace(target, "unsafe", original => function capturedUnsafe(...args) {
            const result = Reflect.apply(original, this, args);
            if (!capture.expired()) {
                try {
                    driverQuery(result, sqlMetadata(args[0], capturedUnsafe));
                }
                catch { }
            }
            return result;
        });
        for (const method of ["begin", "savepoint"]) {
            replace(target, method, original => function (...args) {
                const wrapped = args.map(arg => typeof arg !== "function" ? arg : function (...inner) {
                    try {
                        client(inner[0]);
                    }
                    catch { }
                    return Reflect.apply(arg, this, inner);
                });
                return Reflect.apply(original, this, wrapped);
            });
        }
        replace(target, "reserve", original => function (...args) {
            return Promise.resolve(Reflect.apply(original, this, args)).then(reserved => {
                try {
                    client(reserved);
                }
                catch { }
                return reserved;
            });
        });
    }
    function root(value) {
        if (!object(value) || capture.roots.has(value))
            return;
        capture.roots.add(value);
        for (const method of ["select", "selectDistinct", "selectDistinctOn", "insert", "update", "delete", "execute", "with"]) {
            replace(value, method, original => function capturedRoot(...args) {
                const result = Reflect.apply(original, this, args);
                if (capture.expired())
                    return result;
                try {
                    if (method === "with") {
                        root(result);
                        return result;
                    }
                    const operation = method.startsWith("select") ? "select" : method;
                    const metadata = { operation, table: operation === "select" || method === "execute" ? "other" : tableName(args[0]),
                        callers: callers(capturedRoot, true) };
                    if (operation === "select")
                        factory(result, "from", metadata, true);
                    else if (method === "insert")
                        factory(result, "values", metadata);
                    else if (method === "update")
                        factory(result, "set", metadata);
                    else
                        query(result, metadata);
                }
                catch { }
                return result;
            });
        }
        replace(value, "transaction", original => function (callback, ...options) {
            if (typeof callback !== "function" || capture.expired())
                return Reflect.apply(original, this, [callback, ...options]);
            return Reflect.apply(original, this, [function (...args) {
                    try {
                        root(args[0]);
                    }
                    catch { }
                    return Reflect.apply(callback, this, args);
                }, ...options]);
        });
    }
    try {
        client(db.$client);
        root(db);
    }
    catch { }
    return db;
}
//# sourceMappingURL=response-capture.js.map