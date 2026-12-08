/**
 * The one rule for reading a slash command as a real user request.
 *
 * Source of trust: the caller passes only text the signed-in user typed and
 * submitted themselves in Pilibala's task composer (a comment body, or the
 * body of a new task). Never pass agent-authored text, chat or connector
 * messages, API-posted text, issue descriptions written by someone else, or
 * any prompt Pilibala assembles for an agent. Those stay ordinary text, and
 * harness guards (for example Antigravity's native-command neutraliser) keep
 * them from acting as commands.
 *
 * Within that text, only a command at the very start counts: optional
 * whitespace, then `/name`, then whitespace or the end. The name is exact and
 * lower-case, and must be in the caller's allowlist. Whitespace follows the
 * Python rules the Antigravity server uses (U+001C-U+001F count, U+FEFF does
 * not), so this never accepts a command boundary the server would not.
 */
export interface LeadingUserCommand<Name extends string = string> {
    command: Name;
    /** The rest of the message, trimmed. Empty when only the command was sent. */
    argument: string;
}
export declare function parseLeadingUserCommand<Name extends string>(userAuthoredText: string, allowlist: readonly Name[]): LeadingUserCommand<Name> | null;
/**
 * The longest `/swarm` request (the text after the command) a swarm accepts,
 * in UTF-16 code units. The composer and the server refuse longer requests up
 * front; the Pilibala Runner enforces the same bound on its own.
 */
export declare const SWARM_REQUEST_MAX_CHARS = 16000;
/** A Google Antigravity agent: the only kind of agent that runs a /swarm. */
export declare function isAntigravityAgent(agent: {
    adapterType: string;
    adapterConfig: unknown;
} | null | undefined): boolean;
/** Helpers change files, so only a standard task runs a swarm (an allow-list; Plan, Ask and others never do). */
export declare function antigravitySwarmWorkModeAllows(workMode: string | null | undefined): boolean;
/**
 * Whether `/swarm` reaches this assignee as a swarm: a Google Antigravity agent,
 * the instance's experimental Antigravity swarm setting on, and a standard
 * task. The composer uses it for its hint; the server checks the same rule
 * (and more, such as a remote environment) on send.
 */
export declare function antigravitySwarmAvailable(agent: {
    adapterType: string;
    adapterConfig: unknown;
} | null | undefined, experimental: {
    enableAntigravitySwarm?: boolean;
} | null | undefined, workMode: string | null | undefined): boolean;
//# sourceMappingURL=leading-user-command.d.ts.map