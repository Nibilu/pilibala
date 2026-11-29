import type { AdapterConfigSchema } from "@pilibalaai/adapter-utils";
import {
  DEFAULT_ACP_ENGINE_MODE,
  DEFAULT_ACP_ENGINE_PERMISSION_MODE,
  DEFAULT_ACP_ENGINE_NON_INTERACTIVE_PERMISSIONS,
  DEFAULT_ACP_ENGINE_WARM_HANDLE_IDLE_MS,
} from "@pilibalaai/adapter-utils/acpx-engine/constants";

const acpVisible = { visibleWhen: { key: "engine", values: ["acp"] } };

export function getConfigSchema(): AdapterConfigSchema {
  return {
    fields: [
      {
        key: "engine",
        label: "Execution engine",
        type: "select",
        default: "auto",
        options: [
          { value: "auto", label: "Default (ACP)" },
          { value: "cli", label: "Claude CLI" },
          { value: "acp", label: "ACP" },
        ],
        hint: "Default uses ACP. If ACP is unavailable, the run fails with a setup error. Choose CLI explicitly to use it.",
      },
      {
        key: "agentCommand",
        label: "ACP server command",
        type: "text",
        hint: "Optional override for the Claude ACP server command. Defaults to the package-local claude-agent-acp binary.",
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
        key: "quiet",
        label: "Quiet output",
        type: "toggle",
        default: false,
        hint: "Simplify the run transcript display (presentation-only): hides thinking text and tool-result bodies in the Pilibala UI; hint rows, replies, approvals and results stay. The run log is unaffected. No Verbose toggle exists here: Claude's CLI --verbose is a stream-json protocol requirement and its ACP runtime diagnostics are always on, so there is nothing to switch.",
      },
    ],
  };
}
