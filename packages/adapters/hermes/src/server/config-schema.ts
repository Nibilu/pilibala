import type { AdapterConfigSchema } from "@pilibalaai/adapter-utils";

import {
  DEFAULT_ACP_ENGINE_MODE,
  DEFAULT_ACP_ENGINE_NON_INTERACTIVE_PERMISSIONS,
  DEFAULT_ACP_ENGINE_PERMISSION_MODE,
  DEFAULT_ACP_ENGINE_WARM_HANDLE_IDLE_MS,
} from "@pilibalaai/adapter-utils/acpx-engine/constants";

import {
  DEFAULT_GRACE_SEC,
  DEFAULT_TIMEOUT_SEC,
  VALID_PROVIDERS,
} from "../shared/constants.js";

const acpVisible = { visibleWhen: { key: "engine", values: ["acp"] } };
const cliVisible = { visibleWhen: { key: "engine", values: ["cli"] } };

function providerLabel(provider: string): string {
  if (provider === "auto") return "Auto";
  if (provider === "openai-codex") return "OpenAI Codex";
  if (provider === "kimi-coding") return "Kimi Coding";
  if (provider === "minimax-cn") return "MiniMax China";
  return provider
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function getConfigSchema(): AdapterConfigSchema {
  return {
    fields: [
      {
        key: "engine",
        label: "Execution engine",
        type: "select",
        default: "acp",
        options: [
          { value: "acp", label: "ACP (shared engine) (default)" },
          { value: "cli", label: "Hermes CLI" },
        ],
        hint: "By default Hermes runs through Pilibala's shared ACP engine (Agent Client Protocol). The CLI option shells out to `hermes chat` and stays available as an explicit fallback.",
      },
      {
        key: "agentCommand",
        label: "ACP server command",
        type: "text",
        hint: "Optional override for the Hermes ACP server command. Defaults to hermes-acp on PATH.",
        meta: acpVisible,
      },
      {
        key: "mode",
        label: "ACP session mode",
        type: "select",
        default: DEFAULT_ACP_ENGINE_MODE,
        options: [
          { value: "persistent", label: "Persistent" },
          { value: "oneshot", label: "One-shot" },
        ],
        hint: "Persistent keeps ACP session state between runs. One-shot starts fresh each run.",
        meta: acpVisible,
      },
      {
        key: "nonInteractivePermissions",
        label: "ACP non-interactive permissions",
        type: "select",
        default: DEFAULT_ACP_ENGINE_NON_INTERACTIVE_PERMISSIONS,
        options: [
          { value: "deny", label: "Deny" },
          { value: "fail", label: "Fail" },
        ],
        hint: "Fallback if the ACP agent asks for input outside an interactive session.",
        meta: acpVisible,
      },
      {
        key: "permissionMode",
        label: "ACP permission mode",
        type: "select",
        default: DEFAULT_ACP_ENGINE_PERMISSION_MODE,
        options: [
          { value: "approve-all", label: "Full auto (approve all)" },
          { value: "approve-reads", label: "Board approvals for non-reads" },
          { value: "deny-all", label: "Deny all" },
        ],
        hint: "approve-reads routes non-read tool permission requests to the board approval card. approve-all/deny-all decide without the board.",
        meta: acpVisible,
      },
      {
        key: "stateDir",
        label: "ACP state directory",
        type: "text",
        hint: "Optional ACP session state directory. Defaults to Pilibala-managed company/agent scoped storage.",
        meta: acpVisible,
      },
      {
        key: "warmHandleIdleMs",
        label: "ACP warm process idle ms",
        type: "number",
        default: DEFAULT_ACP_ENGINE_WARM_HANDLE_IDLE_MS,
        hint: "Defaults to 0, which closes the ACP process after each run while retaining persistent session state.",
        meta: acpVisible,
      },
      {
        key: "provider",
        label: "Provider",
        type: "select",
        default: "auto",
        options: VALID_PROVIDERS.map((provider) => ({
          value: provider,
          label: providerLabel(provider),
        })),
        hint: "Usually auto. Set this only when Hermes cannot infer the provider from the model or ~/.hermes/config.yaml.",
      },
      {
        key: "timeoutSec",
        label: "Timeout seconds",
        type: "number",
        default: DEFAULT_TIMEOUT_SEC,
        hint: "Wall-clock timeout for the run. Positive = timeout; 0 or empty = the default; negative = no adapter wall-clock timeout.",
      },
      {
        key: "graceSec",
        label: "Grace seconds",
        type: "number",
        default: DEFAULT_GRACE_SEC,
        hint: "Seconds to wait after SIGTERM before killing the Hermes process. 0 or empty = the default.",
      },
      {
        key: "maxTurnsPerRun",
        label: "Max turns per run",
        type: "number",
        hint: "Optional Hermes --max-turns limit for tool-calling iterations.",
      },
      {
        key: "toolsets",
        label: "Toolsets",
        type: "text",
        hint: "Optional comma-separated Hermes toolsets, such as terminal,file,web.",
      },
      {
        key: "persistSession",
        label: "Persist session",
        type: "toggle",
        default: true,
        hint: "Resume Hermes sessions across Pilibala heartbeats.",
        meta: cliVisible,
      },
      {
        key: "worktreeMode",
        label: "Hermes worktree mode",
        type: "toggle",
        default: false,
        hint: "Pass Hermes --worktree.",
        meta: cliVisible,
      },
      {
        key: "checkpoints",
        label: "Checkpoints",
        type: "toggle",
        default: false,
        hint: "Pass Hermes --checkpoints.",
        meta: cliVisible,
      },
      {
        key: "quiet",
        label: "Quiet output",
        type: "toggle",
        default: false,
        hint: "Simplify the run transcript display (presentation-only): hides thinking text and tool-result bodies, keeps hint rows, replies, approvals and results. The run log stays full; no flag is passed to Hermes.",
      },
      {
        key: "verbose",
        label: "Verbose output",
        type: "toggle",
        default: false,
        hint: "Diagnostic logging (orthogonal to Quiet output): adds DEBUG diagnostics to the run log's raw stream. The CLI engine passes Hermes --verbose; the ACP engine turns on its runtime verbose. Never changes the rendered transcript.",
      },
      {
        key: "pilibalaApiUrl",
        label: "Pilibala API URL",
        type: "text",
        hint: "Prompt-text + subprocess env override for the CLI engine. The ACP engine ignores it; defaults to the server's PILIBALA_API_URL.",
      },
      {
        key: "promptTemplate",
        label: "Prompt template",
        type: "textarea",
        hint: "Optional custom prompt template with {{variable}} placeholders.",
      },
    ],
  };
}
