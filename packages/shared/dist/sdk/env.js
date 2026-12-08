export function sameOriginUrl(a, b) {
    if (!a || !b)
        return false;
    try {
        return new URL(a).origin === new URL(b).origin;
    }
    catch {
        return false;
    }
}
export function isNodeRuntime() {
    return (typeof process !== "undefined" &&
        typeof process.versions === "object" &&
        process.versions !== null &&
        typeof process.versions.node === "string");
}
function getNodeBuiltin(name) {
    if (!isNodeRuntime())
        return null;
    const proc = process;
    if (typeof proc.getBuiltinModule !== "function")
        return null;
    try {
        return (proc.getBuiltinModule(`node:${name}`) ??
            proc.getBuiltinModule(name) ??
            null);
    }
    catch {
        return null;
    }
}
function readJsonFileSync(filePath) {
    const fs = getNodeBuiltin("fs");
    if (!fs)
        return null;
    try {
        const raw = fs.readFileSync(filePath, "utf8");
        const parsed = JSON.parse(raw);
        return typeof parsed === "object" && parsed !== null ? parsed : null;
    }
    catch {
        return null;
    }
}
function normalizeContextRecord(raw, opts = {}) {
    if (!raw)
        return null;
    const allowCreds = opts.allowCredentials !== false;
    if (raw.profiles && typeof raw.profiles === "object") {
        const activeName = (typeof raw.currentProfile === "string" && raw.currentProfile.trim()) ||
            "default";
        const entry = raw.profiles[activeName] ??
            raw.profiles.default ??
            Object.values(raw.profiles)[0];
        if (entry && typeof entry === "object") {
            const envKey = allowCreds && typeof entry.apiKeyEnvVarName === "string" && isNodeRuntime()
                ? process.env?.[entry.apiKeyEnvVarName]?.trim() || undefined
                : undefined;
            return {
                apiBase: entry.apiBase ?? entry.apiUrl,
                apiKey: allowCreds ? (entry.apiKey ?? entry.token ?? envKey ?? raw.apiKey) : undefined,
                companyId: entry.companyId ?? raw.companyId,
            };
        }
    }
    return {
        apiBase: raw.apiBase ?? raw.apiUrl,
        apiUrl: raw.apiUrl,
        apiKey: allowCreds ? raw.apiKey : undefined,
        token: allowCreds ? raw.token : undefined,
        companyId: raw.companyId ?? raw.company,
        defaultCompanyId: raw.defaultCompanyId,
        profile: raw.profile,
    };
}
function findRepoLocalContext(fs, path) {
    if (typeof process.cwd !== "function")
        return null;
    let dir = path.resolve(process.cwd());
    let dotFileFallback = null;
    for (let depth = 0; depth < 12; depth++) {
        const localCtx = normalizeContextRecord(readJsonFileSync(path.join(dir, ".pilibala", "context.json")), { allowCredentials: false });
        if (localCtx && (localCtx.apiBase || localCtx.companyId)) {
            return { ...localCtx, fromRepoLocal: true };
        }
        if (!dotFileFallback) {
            const dotFile = normalizeContextRecord(readJsonFileSync(path.join(dir, ".pilibala.json")), { allowCredentials: false });
            if (dotFile && (dotFile.apiBase || dotFile.companyId)) {
                dotFileFallback = { ...dotFile, fromRepoLocal: true };
            }
        }
        if (fs.existsSync(path.join(dir, ".git"))) {
            break;
        }
        const parent = path.dirname(dir);
        if (parent === dir)
            break;
        dir = parent;
    }
    return dotFileFallback;
}
export function readTrustedContext(homeDirOverride) {
    if (!isNodeRuntime())
        return null;
    const fs = getNodeBuiltin("fs");
    const os = getNodeBuiltin("os");
    const path = getNodeBuiltin("path");
    if (!fs || !os || !path)
        return null;
    if (homeDirOverride !== undefined) {
        if (!homeDirOverride)
            return null;
        return normalizeContextRecord(readJsonFileSync(path.join(homeDirOverride, ".pilibala", "context.json")));
    }
    const envContextPath = process.env?.PILIBALA_CONTEXT?.trim();
    if (envContextPath) {
        const fromEnvPath = normalizeContextRecord(readJsonFileSync(envContextPath));
        if (fromEnvPath)
            return fromEnvPath;
    }
    const home = os.homedir();
    if (!home)
        return null;
    return normalizeContextRecord(readJsonFileSync(path.join(home, ".pilibala", "context.json")));
}
function normalizeStoreApiBase(apiBase) {
    return apiBase.trim().replace(/\/+$/, "");
}
export function readStoredBoardAuthToken(apiBase, homeDirOverride) {
    if (!isNodeRuntime() || !apiBase.trim())
        return undefined;
    const os = getNodeBuiltin("os");
    const path = getNodeBuiltin("path");
    if (!os || !path)
        return undefined;
    let authPath = null;
    if (homeDirOverride !== undefined) {
        if (!homeDirOverride)
            return undefined;
        authPath = path.join(homeDirOverride, ".pilibala", "auth.json");
    }
    else {
        const envAuthStore = process.env?.PILIBALA_AUTH_STORE?.trim();
        if (envAuthStore) {
            authPath = path.resolve(envAuthStore);
        }
        else {
            const envHome = process.env?.PILIBALA_HOME?.trim();
            if (envHome) {
                authPath = path.join(path.resolve(envHome), "auth.json");
            }
            else {
                const home = os.homedir();
                if (!home)
                    return undefined;
                authPath = path.join(home, ".pilibala", "auth.json");
            }
        }
    }
    const parsed = readJsonFileSync(authPath);
    const credentials = parsed?.credentials;
    if (!credentials || typeof credentials !== "object")
        return undefined;
    const targetBase = normalizeStoreApiBase(apiBase);
    for (const [key, entry] of Object.entries(credentials)) {
        if (!entry || typeof entry !== "object")
            continue;
        const token = typeof entry.token === "string" && entry.token.trim() ? entry.token.trim() : undefined;
        if (!token)
            continue;
        const entryBase = typeof entry.apiBase === "string" && entry.apiBase.trim()
            ? normalizeStoreApiBase(entry.apiBase)
            : normalizeStoreApiBase(key);
        if (entryBase === targetBase) {
            return token;
        }
    }
    return undefined;
}
export function readStoredContext(homeDirOverride) {
    if (!isNodeRuntime())
        return null;
    const fs = getNodeBuiltin("fs");
    const os = getNodeBuiltin("os");
    const path = getNodeBuiltin("path");
    if (!fs || !os || !path)
        return null;
    if (homeDirOverride !== undefined) {
        return readTrustedContext(homeDirOverride);
    }
    const envHome = process.env?.PILIBALA_HOME?.trim();
    if (!envHome) {
        const repoLocal = findRepoLocalContext(fs, path);
        if (repoLocal)
            return repoLocal;
    }
    return readTrustedContext();
}
export function readStoredProfile(profile, homeDirOverride) {
    if (!isNodeRuntime() || !profile)
        return null;
    const fs = getNodeBuiltin("fs");
    const os = getNodeBuiltin("os");
    const path = getNodeBuiltin("path");
    if (!fs || !os || !path)
        return null;
    const safeName = profile.replace(/[^a-zA-Z0-9._-]/g, "");
    if (!safeName)
        return null;
    if (homeDirOverride !== undefined) {
        if (!homeDirOverride)
            return null;
        return readJsonFileSync(path.join(homeDirOverride, ".pilibala", "profiles", `${safeName}.json`));
    }
    const envHome = process.env?.PILIBALA_HOME?.trim();
    if (envHome) {
        const fromEnvHome = readJsonFileSync(path.join(envHome, "profiles", `${safeName}.json`));
        if (fromEnvHome)
            return fromEnvHome;
    }
    let dir = path.resolve(process.cwd());
    for (let depth = 0; depth < 12; depth++) {
        if (fs.existsSync(path.join(dir, ".pilibala", "context.json"))) {
            const localProfile = readJsonFileSync(path.join(dir, ".pilibala", "profiles", `${safeName}.json`));
            if (localProfile)
                return localProfile;
            break;
        }
        if (fs.existsSync(path.join(dir, ".git")))
            break;
        const parent = path.dirname(dir);
        if (parent === dir)
            break;
        dir = parent;
    }
    return readJsonFileSync(path.join(os.homedir(), ".pilibala", "profiles", `${safeName}.json`));
}
export function extractProfileApiKey(cfg) {
    if (!cfg)
        return undefined;
    return cfg.agent_api_key ?? cfg.agentApiKey ?? cfg.apiKey ?? cfg.token;
}
export function readNodeEnv() {
    if (!isNodeRuntime())
        return {};
    const env = process.env ?? {};
    return {
        apiBase: env.PILIBALA_API_URL || undefined,
        apiKey: env.PILIBALA_API_KEY || undefined,
        company: env.PILIBALA_COMPANY_ID || undefined,
        profile: env.PILIBALA_PROFILE || undefined,
    };
}
//# sourceMappingURL=env.js.map