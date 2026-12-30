/**
 * Server-side execution logic for the Hermes Agent adapter.
 *
 * Spawns `hermes chat -q "..." -Q` as a child process, streams output,
 * and returns structured results to Pilibala.
 *
 * Verified CLI flags (hermes chat):
 *   -q/--query         single query (non-interactive)
 *   -Q/--quiet         quiet mode (no banner/spinner, only response + session_id)
 *   -m/--model         model name (e.g. anthropic/claude-sonnet-4)
 *   -t/--toolsets      comma-separated toolsets to enable
 *   --provider         inference provider (auto, openrouter, nous, etc.)
 *   -r/--resume        resume session by ID
 *   -w/--worktree      isolated git worktree
 *   -v/--verbose       verbose output
 *   --checkpoints      filesystem checkpoints
 *   --yolo             bypass dangerous-command approval prompts (agents have no TTY)
 *   --source           session source tag for filtering
 */

import fs from "node:fs/promises";
import path from "node:path";

import type {
  AdapterExecutionContext,
  AdapterExecutionResult,
  UsageSummary,
} from "@pilibalaai/adapter-utils";

import {
  runChildProcess,
  buildPilibalaEnv,
  buildRuntimeToolsEnv,
  renderTemplate,
  ensureAbsoluteDirectory,
  DEFAULT_PILIBALA_AGENT_PROMPT_TEMPLATE,
  joinPromptSections,
  selectPilibalaPromptSections,
  stringifyPilibalaWakePayload,
  isPilibalaRecoveryWakePayload,
} from "@pilibalaai/adapter-utils/server-utils";

import {
  HERMES_CLI,
  DEFAULT_TIMEOUT_SEC,
  DEFAULT_GRACE_SEC,
  DEFAULT_MODEL,
  VALID_PROVIDERS,
} from "../shared/constants.js";

import {
  createHermesAcpExecutor,
  resolveHermesExecutionEngineForRun,
} from "./acp.js";
import {
  resolveProvider,
} from "./detect-model.js";
import { reconcileHermesPilibalaSkills } from "./skills.js";
import { parseModernHermesToolRow } from "../ui/parse-stdout.js";

const executeHermesAcp = createHermesAcpExecutor();

// ---------------------------------------------------------------------------
// Config helpers
// ---------------------------------------------------------------------------

function cfgString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}
function cfgNumber(v: unknown): number | undefined {
  return typeof v === "number" ? v : undefined;
}
function cfgBoolean(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}
function cfgStringArray(v: unknown): string[] | undefined {
  return Array.isArray(v) && v.every((i) => typeof i === "string")
    ? (v as string[])
    : undefined;
}
function cfgEnvString(v: unknown): string | undefined {
  if (typeof v === "string" && v.length > 0) return v;
  if (v && typeof v === "object" && "value" in v) {
    const value = (v as { value?: unknown }).value;
    return typeof value === "string" && value.length > 0 ? value : undefined;
  }
  return undefined;
}

export function resolveHermesCommand(config: Record<string, unknown>): string {
  return cfgString(config.hermesCommand) || cfgString(config.command) || HERMES_CLI;
}

/**
 * A hermes data root "commits" its dependency environment as a PM install
 * ledger (`installs/<id>/environments/<id>/venv`). A borrowed data root without
 * one refuses to launch (hermes exits with "no dependency environment is
 * committed"); `hermes pm repair` commits it. Cheap existence probe — no PM
 * invocation on the hot path.
 */
export async function hasCommittedDependencyEnvironment(hermesHome: string): Promise<boolean> {
  const installsDir = path.join(hermesHome, "installs");
  let installs: string[];
  try {
    installs = await fs.readdir(installsDir);
  } catch {
    return false;
  }
  for (const install of installs) {
    const environmentsDir = path.join(installsDir, install, "environments");
    let environments: string[];
    try {
      environments = await fs.readdir(environmentsDir);
    } catch {
      continue;
    }
    for (const environment of environments) {
      try {
        await fs.access(path.join(environmentsDir, environment, "venv", "bin", "python"));
        return true;
      } catch {
        // This environment never finished committing; keep looking.
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Wake-up prompt builder
// ---------------------------------------------------------------------------

const HERMES_RUNTIME_IDENTITY_TEMPLATE = [
  'You are "{{agent.name}}", an AI agent employee in a Pilibala-managed company.',
  "",
  "Pilibala runtime identity:",
  "- Agent ID: {{agent.id}}",
  "- Company ID: {{agent.companyId}}",
  "- Run ID: {{run.id}}",
  "- API base: {{pilibalaApiUrl}}",
].join("\n");

// Hermes applies this overlay at each API call, including after compaction,
// without storing it in conversation history. Keep run/task deltas in -q.
export const HERMES_SYSTEM_PROMPT_TEMPLATE = [
  "Pilibala API guidance:",
  "- Use `curl` from the terminal for Pilibala API calls; browser/web extraction tools may not reach localhost.",
  "- Use `$PILIBALA_API_URL`, `$PILIBALA_API_KEY`, and `$PILIBALA_RUN_ID`; do not hard-code local ports or copy secrets into comments.",
  "- Displayed command logs may redact secrets; rely on environment variables instead of printed token values.",
  "- Include `-H \"Authorization: Bearer $PILIBALA_API_KEY\"` on API requests.",
  "- Include `-H \"X-Pilibala-Run-Id: $PILIBALA_RUN_ID\"` on mutating issue requests.",
  "- For multiline comments or status updates, preserve newlines with `jq --arg` or a heredoc-fed helper rather than hand-escaping JSON.",
  "",
  "Safe multiline update pattern:",
  "```bash",
  "api=\"${PILIBALA_API_URL%/}\"",
  "case \"$api\" in */api) ;; *) api=\"$api/api\" ;; esac",
  "",
  "body=$(cat <<'MD'",
  "Summary line",
  "",
  "- Detail one",
  "- Detail two",
  "MD",
  ")",
  "jq -n --arg status done --arg comment \"$body\" '{status:$status, comment:$comment}' | \\",
  "  curl -sS -X PATCH \"$api/issues/$PILIBALA_TASK_ID\" \\",
  "    -H \"Authorization: Bearer $PILIBALA_API_KEY\" \\",
  "    -H \"X-Pilibala-Run-Id: $PILIBALA_RUN_ID\" \\",
  "    -H \"Content-Type: application/json\" \\",
  "    --data-binary @-",
  "```",
  "",
  "User-facing reply style:",
  "- Your final reply is posted as a comment read by the task's human participants. Open with the answer, greeting, or substantive result — never with internal process narration.",
  "- Never open a reply with your own setup or context verification (\"Context check done:\", \"Checked the environment:\", \"No pending work:\"). If verification mattered, fold at most one short sentence in AFTER the substance, or omit it.",
  "- The composed prompt you receive is context, not user-visible text; never repeat or summarize it back as the reply.",
  "",
  DEFAULT_PILIBALA_AGENT_PROMPT_TEMPLATE,
].join("\n");

function renderConditionalSections(template: string, vars: Record<string, unknown>): string {
  const isTruthy = (key: string) => {
    if (key === "noTask") return !vars.taskId;
    const value = vars[key];
    if (Array.isArray(value)) return value.length > 0;
    return Boolean(value);
  };
  return template.replace(
    /\{\{#([a-zA-Z0-9_.-]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (_match, key: string, body: string) => (isTruthy(key) ? body : ""),
  );
}

export function buildPrompt(
  ctx: AdapterExecutionContext,
  config: Record<string, unknown>,
  options: { resumedSession?: boolean } = {},
): string {
  const context = (ctx as any).context || {};
  const template = cfgString(config.promptTemplate);
  const taskId = cfgString(context.taskId) || cfgString(context.issueId) || cfgString(ctx.config?.taskId);
  const taskTitle = cfgString(context.taskTitle) || cfgString(ctx.config?.taskTitle) || "";
  const taskBody = cfgString(context.taskBody) || cfgString(ctx.config?.taskBody) || "";
  const commentId = cfgString(context.commentId) || cfgString(context.wakeCommentId) || cfgString(ctx.config?.commentId) || "";
  const wakeReason = cfgString(context.wakeReason) || cfgString(ctx.config?.wakeReason) || "";
  const agentName = ctx.agent?.name || "Hermes Agent";
  const companyName = cfgString(context.companyName) || cfgString(ctx.config?.companyName) || "";
  const projectName = cfgString(context.projectName) || cfgString(ctx.config?.projectName) || "";

  // Build API URL — ensure it has the /api path.
  // Priority (AMB-254 follow-up C5): adapterConfig.pilibalaApiUrl → the
  // server process's PILIBALA_API_URL → empty. The stale hardcoded
  // http://127.0.0.1:3100/api default is gone: a wrong port is worse than an
  // absent line, and the subprocess still inherits the server env at spawn.
  let pilibalaApiUrl =
    cfgString(config.pilibalaApiUrl) ||
    process.env.PILIBALA_API_URL ||
    "";
  // Ensure /api suffix
  if (pilibalaApiUrl && !pilibalaApiUrl.endsWith("/api")) {
    pilibalaApiUrl = pilibalaApiUrl.replace(/\/+$/, "") + "/api";
  }

  const { taskContextNote: taskContextMarkdown, wakePrompt } = selectPilibalaPromptSections(context, {
    resumedSession: options.resumedSession === true,
    includeCommunicationGuidance: true,
  });
  // Keep the historical variable available to custom templates. Automatic
  // assembly uses the ownership-aware assignment variant below.
  const pilibalaTaskMarkdown = cfgString(context.pilibalaTaskMarkdown)?.trim() || "";
  const sessionHandoffMarkdown = cfgString(context.pilibalaSessionHandoffMarkdown)?.trim() || "";
  const wakePayloadJson = stringifyPilibalaWakePayload(context.pilibalaWake) || "";

  const vars: Record<string, unknown> = {
    agentId: ctx.agent?.id || "",
    agentName,
    companyId: ctx.agent?.companyId || "",
    companyName,
    runId: ctx.runId || "",
    agent: ctx.agent || {},
    company: { id: ctx.agent?.companyId || "", name: companyName },
    run: { id: ctx.runId || "", source: "on_demand" },
    context,
    taskId: taskId || "",
    taskTitle,
    taskBody,
    commentId,
    wakeReason,
    projectName,
    pilibalaApiUrl,
    pilibalaWakePrompt: wakePrompt,
    pilibalaTaskMarkdown,
    taskContext: pilibalaTaskMarkdown,
    taskContextMarkdown,
    pilibalaWakeJson: wakePayloadJson,
    wakePayloadJson,
    pilibalaApiKeyEnv: "PILIBALA_API_KEY",
    pilibalaRunIdEnv: "PILIBALA_RUN_ID",
  };

  const rendered = template && !isPilibalaRecoveryWakePayload(context.pilibalaWake)
    ? renderTemplate(renderConditionalSections(template, vars), vars)
    : "";
  return joinPromptSections([
    renderTemplate(HERMES_RUNTIME_IDENTITY_TEMPLATE, vars),
    wakePrompt,
    sessionHandoffMarkdown,
    taskContextMarkdown,
    rendered,
  ]);
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

/** Regex to extract session ID from Hermes quiet-mode output: "session_id: <id>" */
const SESSION_ID_REGEX = /^session_id:\s*(\S+)/m;

/**
 * Non-quiet exit summary line: "Session: <id>" (modern footer block). The
 * classic regexes never matched it — `session_id:` is quiet-mode only and
 * SESSION_ID_REGEX_LEGACY requires an "id"/"saved" token — so non-quiet runs
 * lost session continuity whenever the footer carried no --resume hint.
 */
const SESSION_SUMMARY_REGEX = /^Session:[ \t]+([a-zA-Z0-9_.-]+)[ \t]*$/m;

/** Regex for legacy session output format */
const SESSION_ID_REGEX_LEGACY = /session[_ ](?:id|saved)[:\s]+([a-zA-Z0-9_-]+)/i;

/**
 * Modern classic-CLI display: the final answer sits between two ──── separator
 * lines, the upper one followed by the "☤ Hermes" banner. Take the LAST such
 * block (later blocks beat earlier ones, e.g. retried renders).
 */
const BANNER_ANSWER_REGEX = /─{8,}[ \t]*\r?\n[ \t]*☤[ \t]*Hermes[ \t]*\r?\n([\s\S]*?)\r?\n─{8,}/g;

/** Modern resume hint printed after the answer: "hermes --resume <id>". */
const RESUME_HINT_REGEX = /--resume[ \t]+([a-zA-Z0-9_.-]+)/;

/** The composed-prompt echo the CLI prints under "Query:" before running. */
const QUERY_ECHO_PREFIX = /^Query:[ \t]/;

/** Regex to extract token usage from Hermes output. */
const TOKEN_USAGE_REGEX =
  /tokens?[:\s]+(\d+)\s*(?:input|in)\b.*?(\d+)\s*(?:output|out)\b/i;

/**
 * Streaming line filter for the CLI lane's live log (the onLog wrapper).
 *
 * The classic display echoes the composed prompt after "Query:" before the
 * run's tool activity, then wraps the answer in ──── / ☤ Hermes / ──── banner
 * chrome and prints a "Reconciled session ... (--resume <id>)" hint. The UI's
 * per-line parser falls back to assistant-text entries for unrecognized lines,
 * so unfiltered, the whole echo streams into the chat as a giant agent message
 * (live evidence: issue 89ea5cce, AMB-160). Suppression rules:
 * - A "Query: " line opens suppression; every following line is echo body and
 *   is dropped until a structural signal ends it (a ┊ tool line, an
 *   [hermes]/[pilibala]/session_id: line, or the banner's opening ──── rule).
 * - ──── separators and the ☤ title line are preserved as parser structure:
 *   the stateful UI parser (createHermesStdoutParser) turns reasoning blocks
 *   into thinking entries and banner bodies into assistant entries. The resume
 *   hint and session-summary footer never display.
 * - Quiet-mode and legacy output have no "Query:" line and pass through.
 * parseHermesOutput is unaffected: it parses the complete stdout collected by
 * runChildProcess, not the filtered live stream.
 */
export function createCliLiveStreamFilter(): (chunk: string) => string | null {
  let pending = "";
  let suppressing = false;
  return (chunk: string): string | null => {
    pending += chunk;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    let out = "";
    for (const rawLine of lines) {
      const line = rawLine.replace(/\r$/, "");
      const trimmed = line.trim();
      if (/^Query:\s/.test(trimmed)) {
        suppressing = true;
        continue;
      }
      if (suppressing) {
        if (/^─{8,}$/.test(trimmed)) {
          suppressing = false;
          // Pass the structural separator through: the stateful UI parser
          // needs it to tell a reasoning box opening (dim text next) from the
          // answer banner opening (☤ Hermes next).
          out += `${line}\n`;
        } else if (
          /^(\[hermes\]|\[pilibala\]|session_id:)/.test(trimmed) ||
          trimmed.includes("┊") ||
          /^\[tool\]/.test(trimmed) ||
          // Modern (no-┊) tool completion rows also end the echo window —
          // they are real tool activity and must render as tool cards.
          parseModernHermesToolRow(trimmed, "")
        ) {
          suppressing = false;
          out += `${line}\n`;
        }
        continue;
      }
      // ──── separators and the ☤ banner title are STRUCTURE, not chrome: the
      // stateful UI parser consumes them as reasoning-box / answer-banner
      // boundaries, so the live feed must keep them.
      if (/^─{8,}$/.test(trimmed) || /^☤/.test(trimmed)) {
        out += `${line}\n`;
        continue;
      }
      // Session-summary footer (newer CLI builds print this block instead of
      // a single "Reconciled session" hint line). Parser reads the resume id
      // from the complete stdout, so the live feed can drop it wholesale.
      if (
        /^Reconciled session\b/.test(trimmed) ||
        /^Resume this session with:/.test(trimmed) ||
        /^hermes (--resume|-c )/.test(trimmed) ||
        /^(Session|Title|Duration|Messages|Total cost|Total tokens):/.test(trimmed)
      ) {
        continue;
      }
      out += `${line}\n`;
    }
    return out.length > 0 ? out : null;
  };
}

/** Take the LAST ──── / ☤ Hermes / ──── block from the raw stdout. */
function extractLastBannerAnswer(stdout: string): string | null {
  const bannerRegex = new RegExp(BANNER_ANSWER_REGEX.source, "g");
  let last: RegExpExecArray | null = null;
  for (let match = bannerRegex.exec(stdout); match; match = bannerRegex.exec(stdout)) {
    last = match;
  }
  if (!last) return null;
  const answer = last[1].replace(/\r/g, "").trim();
  return answer.length > 0 ? answer : null;
}

/** Regex to extract cost from Hermes output. */
const COST_REGEX = /(?:cost|spent)[:\s]*\$?([\d.]+)/i;

interface ParsedOutput {
  sessionId?: string;
  response?: string;
  usage?: UsageSummary;
  costUsd?: number;
  errorMessage?: string;
}

// ---------------------------------------------------------------------------
// Response cleaning
// ---------------------------------------------------------------------------

/** Strip noise lines from a Hermes response (tool output, system messages, etc.) */
function cleanResponse(raw: string): string {
  return raw
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      if (!t) return true; // keep blank lines for paragraph separation
      if (t.startsWith("[tool]") || t.startsWith("[hermes]") || t.startsWith("[pilibala]")) return false;
      if (t.startsWith("session_id:")) return false;
      if (t.replace(/\x1b\[[0-9;]*m/g, "").startsWith("│")) return false;
      if (/^\[\d{4}-\d{2}-\d{2}T/.test(t)) return false;
      if (/^\[done\]\s*┊/.test(t)) return false;
      if (/^┊\s*[\p{Emoji_Presentation}]/u.test(t) && !/^┊\s*💬/.test(t)) return false;
      if (/^\p{Emoji_Presentation}\s*(Completed|Running|Error)?\s*$/u.test(t)) return false;
      // ── Modern CLI noise (AMB-254 follow-up C4) ─────────────────────────
      // Lifecycle status lines printed after the answer (memory provider,
      // compaction, provider fallback) are never reply content.
      if (/^👁️ Hindsight — /.test(t) || /^✓ Context compaction complete/.test(t)) return false;
      if (/^⚠️ Model fallback:/.test(t)) return false;
      // Modern (no-┊) tool completion rows — classified by the shared UI
      // parser whitelist so genuine model text is never dropped.
      if (parseModernHermesToolRow(t, "")) return false;
      // Banner chrome and the exit footer survive here when the banner
      // block itself was absent or malformed.
      if (/^─{8,}$/.test(t) || /^☤/.test(t)) return false;
      if (
        /^Reconciled session\b/.test(t) ||
        /^Resume this session with:/.test(t) ||
        /^hermes (--resume|-c )/.test(t) ||
        /^(Session|Title|Duration|Messages|Total cost|Total tokens):/.test(t)
      ) {
        return false;
      }
      return true;
    })
    .map((line) => {
      let t = line.replace(/^[\s]*┊\s*💬\s*/, "").trim();
      t = t.replace(/^\[done\]\s*/, "").trim();
      return t;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

export function parseHermesOutput(stdout: string, stderr: string): ParsedOutput {
  const combined = stdout + "\n" + stderr;
  const result: ParsedOutput = {};

  // Modern classic-CLI display: the answer lives in the ──── / ☤ Hermes / ────
  // banner block. This is authoritative when present — the prompt echo and
  // tool-activity noise printed before the banner are never part of the reply
  // (live evidence: the runner submitted the 24KB "Query:" echo as the agent's
  // reply because the echo survives cleanResponse's noise filters).
  const bannerAnswer = extractLastBannerAnswer(stdout);

  // In quiet mode, Hermes outputs:
  //   <response text>
  //
  //   session_id: <id>
  const sessionMatch = stdout.match(SESSION_ID_REGEX);
  if (bannerAnswer) {
    result.response = bannerAnswer;
  } else if (sessionMatch?.[1]) {
    result.sessionId = sessionMatch?.[1] ?? null;
    // The response is everything before the session_id line
    const sessionLineIdx = stdout.lastIndexOf("\nsession_id:");
    if (sessionLineIdx > 0) {
      result.response = cleanResponse(stdout.slice(0, sessionLineIdx));
    }
  } else {
    // Legacy format (non-quiet mode)
    const legacyMatch = combined.match(SESSION_ID_REGEX_LEGACY);
    if (legacyMatch?.[1]) {
      result.sessionId = legacyMatch?.[1] ?? null;
    }
    // In non-quiet mode, extract clean response from stdout by
    // filtering out tool lines, system messages, and noise.
    // Narrow the fallback first (AMB-254 follow-up C4): run the same
    // structural filter the live log uses, so the composed-prompt echo is
    // suppressed and banner chrome / the exit footer never reach the reply
    // (live evidence: AMB-160 posted a 24KB prompt echo as the reply). The
    // remaining lifecycle/tool-row noise is dropped by cleanResponse.
    const bulkFiltered = createCliLiveStreamFilter()(stdout) ?? "";
    const cleaned = cleanResponse(bulkFiltered);
    if (cleaned.length > 0) {
      result.response = cleaned;
    }
  }

  // Echo guard (fail safe): the CLI echoes the composed prompt under "Query:"
  // before running; when the banner block is missing (unknown future display
  // format) and the cleaned output is that echo, submitting it would post the
  // runner's own prompt as the agent's reply. Return no response instead —
  // the raw stdout stays in the run log for diagnosis.
  if (
    result.response &&
    QUERY_ECHO_PREFIX.test(result.response) &&
    result.response.includes("Pilibala runtime identity:")
  ) {
    result.response = undefined;
  }

  // Session id precedence: quiet-mode line → legacy format → modern resume
  // hint ("hermes --resume <id>"). Without the hint, the CLI lane never
  // captures its session id and every run loses cross-run session continuity.
  if (sessionMatch?.[1]) {
    result.sessionId = sessionMatch[1];
  } else {
    const summaryMatch = combined.match(SESSION_SUMMARY_REGEX);
    if (summaryMatch?.[1]) {
      result.sessionId = summaryMatch[1];
    } else {
      const legacyMatch = combined.match(SESSION_ID_REGEX_LEGACY);
      if (legacyMatch?.[1]) {
        result.sessionId = legacyMatch[1];
      } else {
        const resumeHintMatch = combined.match(RESUME_HINT_REGEX);
        if (resumeHintMatch?.[1]) {
          result.sessionId = resumeHintMatch[1];
        }
      }
    }
  }

  // Extract token usage
  const usageMatch = combined.match(TOKEN_USAGE_REGEX);
  if (usageMatch) {
    result.usage = {
      inputTokens: parseInt(usageMatch[1], 10) || 0,
      outputTokens: parseInt(usageMatch[2], 10) || 0,
    };
  }

  // Extract cost
  const costMatch = combined.match(COST_REGEX);
  if (costMatch?.[1]) {
    const cost = parseFloat(costMatch[1]);
    if (Number.isFinite(cost)) {
      result.costUsd = cost;
    }
  }

  // Check for error patterns in stderr
  if (stderr.trim()) {
    const errorLines = stderr
      .split("\n")
      .filter((line) => /error|exception|traceback|failed/i.test(line))
      .filter((line) => !/INFO|DEBUG|warn/i.test(line)); // skip log-level noise
    if (errorLines.length > 0) {
      result.errorMessage = errorLines.slice(0, 5).join("\n");
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Main execute
// ---------------------------------------------------------------------------

export async function execute(
  ctx: AdapterExecutionContext,
): Promise<AdapterExecutionResult> {
  const engineSelection = await resolveHermesExecutionEngineForRun(ctx);
  if (engineSelection.unavailableReason) {
    return {
      exitCode: 1,
      signal: null,
      timedOut: false,
      errorCode: "adapter_engine_unavailable",
      errorMessage: engineSelection.unavailableReason,
      resultJson: {
        executionRecovery: { kind: "bootstrap", providerWorkStarted: false },
      },
    };
  }
  if (engineSelection.engine === "acp") {
    return executeHermesAcp(ctx);
  }

  const config = (ctx.config ?? ctx.agent?.adapterConfig ?? {}) as Record<string, unknown>;

  // ── Resolve configuration ──────────────────────────────────────────────
  const hermesCmd = resolveHermesCommand(config);
  const model = cfgString(config.model) || DEFAULT_MODEL;
  // Timeout semantics aligned with the ACP lane's
  // resolveAdapterExecutionTargetTimeout (AMB-254 follow-up C6): a positive
  // value is the configured wall-clock timeout; a negative value is the
  // explicit "no adapter wall-clock timeout" opt-out (runChildProcess treats
  // timeoutSec<=0 as no timer — a raw negative used to arm an immediate
  // SIGTERM); zero is the schema's untouched default and falls back to the
  // lane default rather than being swallowed ambiguously.
  const configuredTimeoutSec = cfgNumber(config.timeoutSec);
  const timeoutSec =
    configuredTimeoutSec === undefined || configuredTimeoutSec === 0
      ? DEFAULT_TIMEOUT_SEC
      : configuredTimeoutSec > 0
        ? configuredTimeoutSec
        : 0;
  // Same guard for the grace window: a negative value would only be clamped
  // downstream to a 1s kill timer; treat it as "not set".
  const configuredGraceSec = cfgNumber(config.graceSec);
  const graceSec =
    configuredGraceSec !== undefined && configuredGraceSec > 0
      ? configuredGraceSec
      : DEFAULT_GRACE_SEC;
  const maxTurns = cfgNumber(config.maxTurnsPerRun);
  const toolsets = cfgString(config.toolsets) || cfgStringArray(config.enabledToolsets)?.join(",");
  const extraArgs = cfgStringArray(config.extraArgs);
  // Thinking effort ladder (hermes chat --reasoning LEVEL). The UI and create
  // builder persist it as adapterConfig.effort — the same key the shared ACPX
  // lane normalizes into a hermes-acp session config option.
  const reasoningEffort =
    cfgString(config.effort)
    ?? cfgString(config.thinkingEffort)
    ?? cfgString(config.reasoningEffort);
  const persistSession = cfgBoolean(config.persistSession) !== false;
  const worktreeMode = cfgBoolean(config.worktreeMode) === true;
  const checkpoints = cfgBoolean(config.checkpoints) === true;
  const prevSessionId = cfgString(
    (ctx.runtime?.sessionParams as Record<string, unknown> | null)?.sessionId,
  );

  // The server adds this runtime inventory at the run boundary. Requiring the
  // marker avoids touching a developer's real Hermes home in direct unit or
  // library calls that did not opt into Pilibala runtime skills.
  if (Object.prototype.hasOwnProperty.call(config, "pilibalaRuntimeSkills")) {
    try {
      const selectedSkills = await reconcileHermesPilibalaSkills(
        config,
        undefined,
        (line) => ctx.onLog("stdout", line),
      );
      if (selectedSkills.length > 0) {
        await ctx.onLog(
          "stdout",
          `[hermes] Reconciled ${selectedSkills.length} Pilibala-managed skill(s) into the Hermes skills home.\n`,
        );
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await ctx.onLog("stderr", `[hermes] Cannot start without the required Pilibala-managed skills: ${reason}\n`);
      return {
        exitCode: 1,
        signal: null,
        timedOut: false,
        provider: cfgString(config.provider) || null,
        model,
        errorMessage: `Hermes cannot start: ${reason}`,
        executionRecovery: { kind: "bootstrap", providerWorkStarted: false },
      };
    }
  }

  // ── Resolve provider (defense in depth) ────────────────────────────────
  // Only an EXPLICIT adapterConfig provider reaches the Hermes CLI as
  // --provider. Everything else defers to Hermes's own resolution of its
  // effective state (session DB / auth.json / host config): Pilibala-side
  // static detection (config.yaml parsing) and model-name prefix inference
  // were retired — they guessed providers from non-truth sources, produced
  // wrong --provider flags (resume-policy refusals on frozen sessions) and
  // mis-routes. The persisted provider/model pair is validated against the
  // provider's live catalog at the persistence boundary instead.
  const explicitProvider = cfgString(config.provider);

  const { provider: resolvedProvider, resolvedFrom } = resolveProvider({
    explicitProvider,
    model,
  });

  // ── Load agent instructions file (Pilibala instruction bundles) ──────
  // Pilibala can materialize managed instructions into instructionsFilePath;
  // when present, reapply that bundle through Hermes's native system overlay.
  const instructionsFilePath = cfgString(config.instructionsFilePath);
  let agentInstructions = "";
  if (instructionsFilePath) {
    try {
      agentInstructions = await fs.readFile(instructionsFilePath, "utf-8");
      const loadedInstructionsLength = agentInstructions.length;
      const instructionsFileDir = path.dirname(instructionsFilePath);
      agentInstructions += `\nThe above agent instructions were loaded from ${instructionsFilePath}. Resolve any relative file references from ${instructionsFileDir}/.`;
      await ctx.onLog(
        "stdout",
        `[hermes] Loaded agent instructions from ${instructionsFilePath} (${loadedInstructionsLength} chars)\n`,
      );
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      // Non-fatal: log to stdout with an explicit "Warning:" prefix so the
      // Pilibala UI doesn't render this as a red error (stderr output is
      // surfaced as an error signal even when execution continues).
      await ctx.onLog(
        "stdout",
        `[hermes] Warning: could not read agent instructions file "${instructionsFilePath}": ${reason}\n`,
      );
    }
  }

  // ── Build prompt ───────────────────────────────────────────────────────
  const userEnvForPrompt = config.env as Record<string, unknown> | undefined;
  const promptConfig: Record<string, unknown> = { ...config };
  if (!cfgString(promptConfig.pilibalaApiUrl) && userEnvForPrompt && typeof userEnvForPrompt === "object") {
    const configuredPilibalaApiUrl = cfgEnvString(userEnvForPrompt.PILIBALA_API_URL);
    if (configuredPilibalaApiUrl) {
      promptConfig.pilibalaApiUrl = configuredPilibalaApiUrl;
    }
  }

  const sessionId = persistSession ? prevSessionId : undefined;
  const prompt = buildPrompt(ctx, promptConfig, { resumedSession: Boolean(sessionId) });

  // ── Build command args ─────────────────────────────────────────────────
  // Orthogonal output contract (docs/design/quiet-verbose-output-contract.md):
  // `quiet` is the UI presentation-density axis and NEVER reaches the CLI —
  // the raw run log stays full for every agent, and the UI's quiet filter
  // handles display density. Only `verbose` (diagnostic axis) passes a flag.
  const args: string[] = ["chat", "-q", prompt];

  if (model) {
    args.push("-m", model);
  }

  // Always pass --provider when we have a resolved one (not "auto").
  // "auto" means Hermes will decide on its own — no need to pass it.
  if (resolvedProvider !== "auto") {
    args.push("--provider", resolvedProvider);
  }

  if (toolsets) {
    args.push("-t", toolsets);
  }

  if (maxTurns && maxTurns > 0) {
    args.push("--max-turns", String(maxTurns));
  }

  if (worktreeMode) args.push("-w");
  if (checkpoints) args.push("--checkpoints");
  if (cfgBoolean(config.verbose) === true) args.push("-v");

  // Tag sessions as "tool" source so they don't clutter the user's session history.
  // Requires hermes-agent >= PR #3255 (feat/session-source-tag).
  args.push("--source", "tool");

  // Bypass Hermes dangerous-command approval prompts.
  // Pilibala agents run as non-interactive subprocesses with no TTY,
  // so approval prompts would always timeout and deny legitimate commands
  // (curl, python3 -c, etc.). Agents operate in a sandbox — the approval
  // system is designed for human-attended interactive sessions.
  args.push("--yolo");

  // Failed resumes remain failures. Do not infer a safe restart from CLI text.
  if (sessionId) args.push("--resume", sessionId);
  if (extraArgs?.length) args.push(...extraArgs);

  // Structured thinking effort (adapterConfig.effort). Appended after
  // extraArgs so the UI-managed field wins over a hand-typed --reasoning
  // escape hatch (argparse is last-wins).
  if (reasoningEffort) args.push("--reasoning", reasoningEffort);

  // ── Build environment ──────────────────────────────────────────────────
  const userEnv = config.env as Record<string, string> | undefined;
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    ...(userEnv && typeof userEnv === "object" ? userEnv : {}),
    ...buildPilibalaEnv(ctx.agent, ctx.agentIdentity),
    ...buildRuntimeToolsEnv(ctx.runtimeTools),
  };
  // Managed AI runs redirect HOME to a disposable credential home whose data
  // root owns no checkout — the hermes CLI would then run a full dependency
  // sync inside the sandbox on every launch (hermes_cli venv_sync
  // _prepare_borrowed_launch) and die mid-install. Pre-seed the checkout
  // symlink so the borrowed launch sees the host's CURRENT venv and skips the
  // sync entirely, while config/state stay inside the isolated home. Hermes
  // is installed locally; redeploying its environment per run is waste.
  // Unmanaged runs (a developer's own HERMES_HOME) never touch this path.
  const hermesHome = config.managedAiRouting != null ? env.HERMES_HOME : "";
  // Use a persistent xdg-runtime home for the gateway socket, so it is not
  // cleared when the run's temporary directory is cleaned up. Fall back to
  // process.env.HOME when xdg-runtime is not available (e.g. unmanaged runs).
  const persistentHome = process.env.PILIBALA_HOME
    ? path.resolve(process.env.PILIBALA_HOME, "xdg-runtime")
    : undefined;
  const homeForSocket =
    persistentHome || (process.env.HOME ? path.resolve(process.env.HOME) : undefined);
  const hostCheckout = homeForSocket
    ? path.join(homeForSocket, ".hermes", "hermes-agent")
    : "";
  if (hermesHome && hostCheckout && hermesHome !== path.dirname(hostCheckout)) {
    try {
      await fs.symlink(hostCheckout, path.join(hermesHome, "hermes-agent"), "dir");
    } catch (error) {
      if ((error as { code?: string }).code !== "EEXIST") {
        // Best effort: the CLI's own sync path remains the fallback.
        await ctx.onLog("stderr", `[hermes] Could not pre-seed the checkout symlink for ${hermesHome}: ${(error as Error).message}\n`);
      }
    }
  }
  // An explicit adapterConfig.pilibalaApiUrl wins for this subprocess
  // (config > adapter env > server-derived env, AMB-254 follow-up C5),
  // normalized to the /api suffix the prompt guidance assumes.
  const configuredApiUrl = cfgString(config.pilibalaApiUrl);
  if (configuredApiUrl) {
    env.PILIBALA_API_URL = configuredApiUrl.endsWith("/api")
      ? configuredApiUrl
      : configuredApiUrl.replace(/\/+$/, "") + "/api";
  }

  // Scope the overlay to this child process. Read the current bundle on every
  // invocation; never infer its availability from a persisted session ID.
  // Preserve an operator's explicit overlay before Pilibala's instructions.
  env.HERMES_EPHEMERAL_SYSTEM_PROMPT = joinPromptSections([
    env.HERMES_EPHEMERAL_SYSTEM_PROMPT,
    agentInstructions,
    renderTemplate(HERMES_SYSTEM_PROMPT_TEMPLATE, {
      agent: ctx.agent,
    }),
  ]);

  if (ctx.runId) env.PILIBALA_RUN_ID = ctx.runId;

  // PILIBALA_API_KEY is never accepted from config — the harness-minted run
  // token is the only source of Pilibala API identity.
  delete env.PILIBALA_API_KEY;
  // Wake context travels in the prompt; drop both inherited and configured copies.
  delete env.PILIBALA_WAKE_PAYLOAD_JSON;
  if ((ctx as any).authToken) env.PILIBALA_API_KEY = (ctx as any).authToken;

  // BUG FIX: Read task context from ctx.context (wake context), not ctx.config (adapter config)
  const ctxContext = (ctx as any).context || {};
  const envTaskId = cfgString(ctxContext.taskId) || cfgString(ctxContext.issueId) || cfgString(ctx.config?.taskId);
  if (envTaskId) env.PILIBALA_TASK_ID = envTaskId;
  const envWakeReason = cfgString(ctxContext.wakeReason) || cfgString(ctx.config?.wakeReason);
  if (envWakeReason) env.PILIBALA_WAKE_REASON = envWakeReason;
  const envCommentId = cfgString(ctxContext.commentId) || cfgString(ctxContext.wakeCommentId) || cfgString(ctx.config?.commentId);
  if (envCommentId) env.PILIBALA_WAKE_COMMENT_ID = envCommentId;

  // ── Resolve working directory ──────────────────────────────────────────
  const workspace = ctx.context?.pilibalaWorkspace;
  const workspaceCwd = workspace && typeof workspace === "object"
    ? cfgString((workspace as Record<string, unknown>).cwd)
    : undefined;
  const cwd =
    cfgString(config.cwd) || workspaceCwd || cfgString(ctx.config?.workspaceDir) || ".";
  try {
    await ensureAbsoluteDirectory(cwd);
  } catch {
    // Non-fatal
  }

  // ── Log start ──────────────────────────────────────────────────────────
  await ctx.onLog(
    "stdout",
    `[hermes] Starting Hermes Agent (model=${model}, provider=${resolvedProvider} [${resolvedFrom}], timeout=${timeoutSec}s${maxTurns ? `, max_turns=${maxTurns}` : ""})\n`,
  );
  if (sessionId) {
    await ctx.onLog(
      "stdout",
      `[hermes] Resuming session: ${sessionId}\n`,
    );
  }

  // ── Execute ────────────────────────────────────────────────────────────
  // Hermes writes non-error noise to stderr (MCP init, INFO logs, etc).
  // Pilibala renders all stderr as red/error in the UI.
  // Wrap onLog to reclassify benign stderr lines as stdout.
  const liveStreamFilter = createCliLiveStreamFilter();
  const wrappedOnLog = async (stream: "stdout" | "stderr", chunk: string) => {
    if (stream === "stderr") {
      const trimmed = chunk.trimEnd();
      // Benign patterns that should NOT appear as errors:
      // - Structured log lines: [timestamp] INFO/DEBUG/WARN: ...
      // - MCP server registration messages
      // - Python import/site noise
      const isBenign = /^\[?\d{4}[-/]\d{2}[-/]\d{2}T/.test(trimmed) || // structured timestamps
        /^[A-Z]+:\s+(INFO|DEBUG|WARN|WARNING)\b/.test(trimmed) || // log levels
        /Successfully registered all tools/.test(trimmed) ||
        /MCP [Ss]erver/.test(trimmed) ||
        /tool registered successfully/.test(trimmed) ||
        /Application initialized/.test(trimmed);
      if (isBenign) {
        return ctx.onLog("stdout", chunk);
      }
    }
    if (stream === "stdout") {
      const filtered = liveStreamFilter(chunk);
      if (filtered === null) return;
      return ctx.onLog("stdout", filtered);
    }
    return ctx.onLog(stream, chunk);
  };

  // A managed run points HERMES_HOME at a per-grant home that BORROWS the
  // checkout: its dependency environment is committed per root, and a fresh
  // home has none — the CLI exits with "no dependency environment is
  // committed; run `hermes pm repair`". Repair once per home before the real
  // spawn; the persistent per-grant home makes this a one-time cost.
  // Unmanaged runs (a developer's own HERMES_HOME) manage their own ledger.
  if (process.env.PILIBALA_HERMES_DIAG) {
    await ctx.onLog("stderr", `[hermes][diag] managedAiRouting=${config.managedAiRouting != null ? "present" : "absent"} HERMES_HOME=${env.HERMES_HOME ?? "unset"} committed=${env.HERMES_HOME ? await hasCommittedDependencyEnvironment(env.HERMES_HOME) : "n/a"}\n`);
    await fs.writeFile("/tmp/hermes-cli-env.json", JSON.stringify(env, null, 2), { mode: 0o600 }).catch(() => undefined);
  }
  if (config.managedAiRouting != null && env.HERMES_HOME && !(await hasCommittedDependencyEnvironment(env.HERMES_HOME))) {
    await ctx.onLog("stdout", "[hermes] Preparing the managed Hermes environment for this connection (first run only)…\n");
    const repair = await runChildProcess(ctx.runId, hermesCmd, ["pm", "repair"], {
      cwd,
      env,
      timeoutSec,
      graceSec,
      onLog: wrappedOnLog,
      onSpawn: ctx.onSpawn,
    });
    if (repair.exitCode !== 0) {
      return {
        exitCode: repair.exitCode,
        signal: repair.signal,
        timedOut: repair.timedOut,
        errorCode: "hermes_environment_bootstrap_failed",
        errorMessage: `hermes pm repair failed with exit code ${repair.exitCode}`,
        resultJson: {
          executionRecovery: { kind: "bootstrap", providerWorkStarted: false },
        },
      };
    }
    // The repair's commit settles slightly after its process exits; a launch
    // in the same instant can still see the pre-commit root. Probe with the
    // cheapest launcher round-trip until it accepts the root.
    for (let settle = 0; settle < 30; settle += 1) {
      const probe = await runChildProcess(ctx.runId, hermesCmd, ["--version"], {
        cwd,
        env,
        timeoutSec: 60,
        graceSec: 1,
        onLog: wrappedOnLog,
        onSpawn: ctx.onSpawn,
      });
      if (probe.exitCode === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  const result = await runChildProcess(ctx.runId, hermesCmd, args, {
    cwd,
    env,
    timeoutSec,
    graceSec,
    onLog: wrappedOnLog,
    onSpawn: ctx.onSpawn,
  });

  // ── Parse output ───────────────────────────────────────────────────────
  const parsed = parseHermesOutput(result.stdout || "", result.stderr || "");

  await ctx.onLog(
    "stdout",
    `[hermes] Exit code: ${result.exitCode ?? "null"}, timed out: ${result.timedOut}\n`,
  );
  if (parsed.sessionId) {
    await ctx.onLog("stdout", `[hermes] Session: ${parsed.sessionId}\n`);
  }

  // ── Build result ───────────────────────────────────────────────────────
  const executionResult: AdapterExecutionResult = {
    exitCode: result.exitCode,
    signal: result.signal,
    timedOut: result.timedOut,
    provider: resolvedProvider,
    model,
  };

  if (parsed.errorMessage) {
    executionResult.errorMessage = parsed.errorMessage;
  } else if (!result.timedOut && typeof result.exitCode === "number" && result.exitCode !== 0) {
    executionResult.errorMessage = `Hermes exited with code ${result.exitCode}`;
  }

  if (parsed.usage) {
    executionResult.usage = parsed.usage;
  }

  if (parsed.costUsd !== undefined) {
    executionResult.costUsd = parsed.costUsd;
  }

  // Summary from agent response
  if (parsed.response) {
    executionResult.summary = parsed.response.slice(0, 2000);
  }

  // Set resultJson so Pilibala can persist run metadata (used for UI display + auto-comments)
  executionResult.resultJson = {
    result: parsed.response || "",
    session_id: parsed.sessionId || null,
    usage: parsed.usage || null,
    cost_usd: parsed.costUsd ?? null,
  };

  // Store session ID for next run
  if (persistSession && parsed.sessionId) {
    executionResult.sessionParams = { sessionId: parsed.sessionId };
    executionResult.sessionDisplayId = parsed.sessionId.slice(0, 16);
  }

  return executionResult;
}
