const WHITESPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const LEADING = new RegExp(`^[${WHITESPACE}]*\\/([a-z]+)(?=[${WHITESPACE}]|$)`);
const TRIM = new RegExp(`^[${WHITESPACE}]+|[${WHITESPACE}]+$`, "g");
export function parseLeadingUserCommand(userAuthoredText, allowlist) {
    const match = LEADING.exec(userAuthoredText);
    if (!match || !allowlist.includes(match[1]))
        return null;
    return { command: match[1], argument: userAuthoredText.slice(match[0].length).replace(TRIM, "") };
}
/**
 * The longest `/swarm` request (the text after the command) a swarm accepts,
 * in UTF-16 code units. The composer and the server refuse longer requests up
 * front; the Pilibala Runner enforces the same bound on its own.
 */
export const SWARM_REQUEST_MAX_CHARS = 16_000;
/** A Google Antigravity agent: the only kind of agent that runs a /swarm. */
export function isAntigravityAgent(agent) {
    const config = agent?.adapterConfig !== null && typeof agent?.adapterConfig === "object" && !Array.isArray(agent.adapterConfig)
        ? agent.adapterConfig : {};
    return agent?.adapterType === "pilibala_runner" && config.provider === "acpx" && config.acpxAgent === "antigravity";
}
/** Helpers change files, so only a standard task runs a swarm (an allow-list; Plan, Ask and others never do). */
export function antigravitySwarmWorkModeAllows(workMode) {
    return workMode === "standard";
}
/**
 * Whether `/swarm` reaches this assignee as a swarm: a Google Antigravity agent,
 * the instance's experimental Antigravity swarm setting on, and a standard
 * task. The composer uses it for its hint; the server checks the same rule
 * (and more, such as a remote environment) on send.
 */
export function antigravitySwarmAvailable(agent, experimental, workMode) {
    return experimental?.enableAntigravitySwarm === true && isAntigravityAgent(agent) && antigravitySwarmWorkModeAllows(workMode);
}
//# sourceMappingURL=leading-user-command.js.map