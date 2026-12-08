import postgres from "postgres";
export function connectPostgres(connectionString, options = {}) {
    let url;
    try {
        url = new URL(connectionString);
    }
    catch {
        return postgres(connectionString, options);
    }
    const host = url.searchParams.get("host");
    if (!host)
        return postgres(connectionString, options);
    url.searchParams.delete("host");
    return postgres(url.toString(), { host, ...options });
}
//# sourceMappingURL=postgres-connection.js.map