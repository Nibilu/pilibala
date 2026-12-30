import type { NativeTaskSessionPublicationContext } from "../native-runtime/native-task-session-publication.js";
import { readClaimedNativeStopRecovery } from "../native-runtime/native-cancellation-request.js";
import { readContextCompactionRequest } from "../context-compaction.js";
import { remoteWorkspaceFailureCause } from "../remote-workspace-transport.js";
import { readNativePostResultFailureDiagnostic } from "../native-runtime/native-post-result-failure.js";
import { acceptedNativeAdapterResult } from "../native-runtime/native-accepted-result-settlement.js";
import { NativeStartupCleanupPendingError } from "../native-runtime/native-startup-cleanup.js";
import { NativeControllerRecoveryWaitingError } from "../native-runtime/native-controller-recovery.js";
import { describeFailedAttachment } from "../native-runtime/remote-warm-session-recovery.js";

import { usesNativeUsageDelivery } from "../native-runtime/native-usage-accounting.js";
import { INTERACTION_DELIVERY_DENIED, preparedRunInteractionDeliveryDenied } from "../agent-interaction-delivery.js";
import { DELIVERY_QUEUES } from "../delivery-work-notifications.js";
import { readRemoteWorkspaceAuthority, saveRemoteWorkspace } from "../remote-workspaces.js";
import { environmentService } from "../environments.js";
import { writeExecutionControl } from "../execution-control-notifications.js";
import { inspectPluginWorkspaceForFinalization } from "../native-runtime/native-plugin-workspace-finalization.js";
import path from "node:path";
import { existsSync, realpathSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AsyncLocalStorage } from "node:async_hooks";
import { drainRunPreparationPhases, measureRunPhase } from "../execution-preparation-timing.js";
import { parseNativeSessionGoalControl } from "./scheduling.js";
import { isHeartbeatRunTerminalStatus } from "./run-lifecycle.js";
import {
  PILIBALA_WAKE_PAYLOAD_KEY,
  configuredPilibalaApiBaseUrl,
  buildPilibalaRuntimeMcpServers,
  createAdapterRuntimeToolAccess,
  pilibalaApiBaseUrl,
  createAdapterRuntimeMcpAccess,
  createManagedMcpRunConfig,
  revokeHeartbeatRunGatewayTokens,
} from "./run-preparation.js";
import {
  WorkspaceValidationFailure,
  isWorkspaceValidationFailure,
  fingerprintFinalizeWorkspaceBranchValidation,
  attachPilibalaSessionMetadataToSessionParams,
} from "./workspaces.js";
import { recordLegacyWorkspaceRestoreFailure } from "../legacy-execution-recovery.js";
import { configuredEnvironmentProjection, NativeExecutionInput, NativeSessionBackend } from "../../vendor/pilibala-runner/index.js";
import { buildAgentIdentityEnv } from "@pilibalaai/adapter-utils/server-utils";

import { observabilitySecretValues } from "@pilibalaai/adapter-utils/agent-observability";

import { externalObjectService } from "../external-objects.js";
import { isAgentDirectoryCopy } from "../agent-directory-working-copies.js";
import { restoreNativeWorkspaceBestEffort } from "../native-runtime/native-workspace-best-effort.js";
import {
  withNativeWorkspaceFinalizationOwnership,
  NativeWorkspaceFinalizationBusyError,
  NativeWorkspaceFinalizationOwnershipLostError,
  type NativeWorkspaceFinalizationOwnership,
} from "../native-runtime/native-workspace-finalization-ownership.js";
import { createRunUsageRecorder, readAcceptedRunUsageCheckpoint } from "../usage-receipts.js";
import { applyWorkspaceRestoreFailure } from "@pilibalaai/adapter-utils/workspace-restore-result";
import { hasWorkspaceRestoreFailure } from "@pilibalaai/shared";
import { isConversation } from "../agent-conversations.js";
import { withAdapterExecutionPhase } from "@pilibalaai/adapter-utils/execution-phase";
import { remoteExecutionHasStopped } from "../remote-execution-termination.js";
import { registerAdapterExecutionControl } from "../adapter-execution-control.js";
import { resolveManagedOpenAiBilling } from "@pilibalaai/adapter-utils";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { approvals, companyMemberships, heartbeatRuns, issueApprovals, issues, nativeRunFinalizations, workspaceOperations } from "@pilibalaai/db";
import { conflict } from "../../errors.js";
import { getStartupTraceContext } from "../../instrumentation.js";
import { logger } from "../../middleware/logger.js";
import { reserveLiveNativeFinalization } from "../native-runtime/live-native-finalization.js";
import {
  buildNativeProviderEnvironment,
  executePilibalaNativeSession,
  finalizeNativeRun,
  isRunnerIngressAuthorized,
  materializeLegacyQuestionResponseWakeProjection,
  NativeCancellationPendingRecoveryError,
  NativeControllerDetachedForRestartError,
  recordNativeFinalizationFailure,
} from "../native-runtime/index.js";
import {
  buildNativeHeartbeatPreparationSpans,
  buildNativeWakeIngressSpan,
} from "../native-runtime/native-run-trace.js";
import { PROVIDER_TRACE_MAX_BYTES } from "../provider-trace-store.js";
import type { AdapterExecutionResult } from "../../adapters/index.js";
import { createLocalAgentJwt } from "../../agent-auth-jwt.js";
import { parseObject, asNumber } from "../../adapters/utils.js";
import { NativeRunnerOwnershipUnverifiedError } from "../native-runtime/native-runner-ownership.js";
import {
  ensureGitWorktreeBranchCoherent,
  formatManagedGitWorktreeBranchInspection,
  inspectManagedGitWorktreeBranch,
} from "../workspace-runtime.js";
import {
  blockRunnerGoalRecovery,
  failRunnerGoalAction,
  isRunnerGoalActionCompleted,
  settleLiveRunnerGoalBeforeInterrupt,
} from "../runner-goals.js";
import type { Db, agents, executionWorkspaces } from "@pilibalaai/db";
import type { AdapterExecutionContext, ServerAdapterModule } from "../../adapters/index.js";
import type { HeartbeatRuntimeSelectionInput, HeartbeatRuntimeSelectionResult } from "./runtime-selection.js";
import type { createHeartbeatRunState } from "./run-state.js";
import type { createHeartbeatLifecycle } from "./run-lifecycle.js";
import type { createHeartbeatRunControl } from "./run-control.js";
import type { createHeartbeatQueue } from "./queue.js";
import { secretOutputForms, type createAgentIdentityRedactor } from "../agent-identity-redaction.js";
import { logActivity } from "../activity-log.js";
import { approvalRecords } from "../approvals.js";
import { writeApprovalChange } from "../approval-work-notifications.js";
import { createRunOutputSecretStore } from "../run-secret-redaction.js";
import type { createAdapterExecutionControl } from "../adapter-execution-control.js";
import type { executionWorkspaceService } from "../execution-workspaces.js";
import type { workspaceOperationService } from "../workspace-operations.js";
import type { environmentRunOrchestrator } from "../environment-run-orchestrator.js";
import type { instanceSettingsService } from "../instance-settings.js";
import type { EffectiveRunSessionConfigMetadata } from "./workspaces.js";
import type { ProviderResourceDisposition } from "../environment-runtime.js";

import type { PluginWorkerManager } from "../plugin-worker-manager.js";
import { resolvePluginWorkspaceFinalization } from "../plugin-workspaces.js";
import type { RealizedExecutionWorkspace } from "../workspace-runtime.js";
import type { reserveWarmNativeInstructionDirectory } from "../native-runtime/index.js";

const MANAGED_AI_HOME_ENV_KEYS = ["CODEX_HOME", "GROK_HOME", "GEMINI_HOME", "CLAUDE_CONFIG_DIR", "HERMES_HOME"] as const;

const execFileP = promisify(execFile);

export function resolveManagedAiCredentialHome(
  managedAiRuntime: Pick<NonNullable<HeartbeatRuntimeExecutionInput["config"]["managedAiRuntime"]>, "config"> & { home?: unknown } | undefined,
  provider?: NativeExecutionInput["provider"],
): string | undefined {
  if (!managedAiRuntime) return undefined;
  const env = parseObject(managedAiRuntime.config?.env);
  const preferredKey = provider?.kind === "acpx" && provider.agent === "grok"
    ? "GROK_HOME"
    : provider?.kind === "acpx" && provider.agent === "antigravity"
      ? "GEMINI_HOME"
      : "CODEX_HOME";
  const preferred = env[preferredKey];
  if (typeof preferred === "string" && preferred.trim()) return preferred;
  if (typeof managedAiRuntime.home === "string" && managedAiRuntime.home.trim()) {
    return path.join(managedAiRuntime.home, "provider");
  }
  for (const key of MANAGED_AI_HOME_ENV_KEYS) {
    const value = env[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

type Selection = HeartbeatRuntimeSelectionInput;
type Selected = Extract<HeartbeatRuntimeSelectionResult, { selected: true }>;
type NativeSessionInput = Parameters<typeof executePilibalaNativeSession>[0];
type RunState = ReturnType<typeof createHeartbeatRunState>;
type Lifecycle = ReturnType<typeof createHeartbeatLifecycle>;

/** Dispatches a prepared run; admission and terminal run status remain owned by the executor. */
export interface HeartbeatRuntimeExecutionInput {
  run: typeof heartbeatRuns.$inferSelect;
  agent: typeof agents.$inferSelect;
  options: {
    nativeSessionBackendFactory?: (execution: NativeExecutionInput, context?: { recoveryPurpose: "execution" | "stop_cleanup" }) => NativeSessionBackend;
    pluginWorkerManager?: PluginWorkerManager;
  };
  task: Pick<Selection["task"], "issueContext" | "context" | "executionContinuation"> & {
    issueRef: (NonNullable<Selection["task"]["issueRef"]> & { projectId: string | null }) | null;
    issueId: string | null;
    taskKey: string | null;
  };
  runtime: Pick<Selected, "nativeExecution" | "nativeRunnerInstanceId" | "pluginTaskDescription" | "toolRefreshOnResume" | "getNativeFreshSessionHandoff"> & {
    nativeRuntimeResolution: Selection["nativeRuntimeResolution"];
    adapter: ServerAdapterModule;
    runtimeForAdapter: AdapterExecutionContext["runtime"];
    getFreshSessionHandoff: AdapterExecutionContext["getFreshSessionHandoff"];
    runOptions: Selection["recovery"];
  };
  workspace: {
    persistedExecutionWorkspace: typeof executionWorkspaces.$inferSelect | null;
    executionWorkspace: RealizedExecutionWorkspace;
    executionTarget: Selection["workspace"]["executionTarget"];
    workspaceOperationRecorder: ReturnType<ReturnType<typeof workspaceOperationService>["createRecorder"]>;
    nativeWorkspaceSync: Selected["nativeWorkspaceSync"];
    workspaceRestoreSource: Parameters<typeof recordLegacyWorkspaceRestoreFailure>[3] | null;
    remoteExecution: unknown;
  };
  config: Pick<Selection["config"], "runtimeConfig" | "resolvedConfig" | "managedAiRuntime"> & {
    resolvedInstanceSettings: { experimental: Pick<Awaited<ReturnType<ReturnType<typeof instanceSettingsService>["getExperimental"]>>, "enableWorkspaceBranchReconcileForward" | "enableWorkspaceDirtyQuarantineRepair"> };
    configuredTaskEnvironment: Parameters<typeof configuredEnvironmentProjection>[0];
    /** Names of configured entries resolved from secrets; values never leave the projection. */
    secretKeys?: ReadonlySet<string>;
    adapterEnv: Parameters<typeof buildNativeProviderEnvironment>[0];
    agentIdentity: AdapterExecutionContext["agentIdentity"];
    observability?: AdapterExecutionContext["observability"];
    runtimeEnv: Selection["runtimeEnv"];
    useHostGitHub: boolean;
    githubSelection: { configured: boolean };
  };
  session: {
    runtimeSessionParamsForAdapter: Record<string, unknown> | null;
    configuredModel: string | null;
    sessionConfigMetadata: EffectiveRunSessionConfigMetadata;
    goalCheckpointSession: { current: { params: Record<string, unknown>; displayId: string } | null };
  };
  instructions: {
    // Instruction callbacks can replace the copy and receipt while a provider is running.
    readonly instructionCopy: Selection["config"]["instructionCopy"];
    getInstructionSave: () => Record<string, unknown> | null;
    nativeInstructionWorkingCopy: () => NativeSessionInput["instructionWorkingCopy"];
    collectStoppedInstructions: AdapterExecutionContext["onProviderStopped"];
    nativeInstructionReservation: Awaited<ReturnType<typeof reserveWarmNativeInstructionDirectory>>;
    releaseInstructionCopy: () => Promise<void>;
  };
  trace: {
    providerTraceCapture: { path: string } | null;
    nativeRunnerPreparationSpans: NonNullable<NativeSessionInput["preparationSpans"]>;
    attestedQuestionResponseAtMs: Parameters<typeof buildNativeWakeIngressSpan>[0]["attestedQuestionResponseAtMs"];
    attemptStartedAtMs: number;
    environmentAcquireStartedAtMs: number;
    environmentRealizeEndedAtMs: number;
  };
  control: {
    executionControl: ReturnType<typeof createAdapterExecutionControl>;
    executionPhaseContext: Parameters<typeof withAdapterExecutionPhase>[0];
    dispatchResolvedInteractionContinuationWithAtomicGate: <T>(dispatch: (markDispatchStarted: () => void) => Promise<T>) => Promise<
      { dispatched: true; resultPromise: Promise<T> } | { dispatched: false }
    >;
  };
  output: Pick<AdapterExecutionContext, "onLog"> & {
    onPersistedNativeLog?: (cursor: number, chunk: string) => Promise<void>;
    onAdapterEvent: NonNullable<AdapterExecutionContext["onEvent"]>;
    onAdapterMeta: AdapterExecutionContext["onMeta"];
    identityRedactor: ReturnType<typeof createAgentIdentityRedactor>;
    appendIdentityRedactedLog: AdapterExecutionContext["onLog"];
  };
  services: Pick<RunState, "upsertTaskSession" | "getRun"> &
    Pick<Lifecycle, "persistRunProcessMetadata" | "recordCurrentHeartbeatRunRuntimeProgress"> &
    Pick<ReturnType<typeof createHeartbeatRunControl>, "cancelRunInternal"> &
    Pick<ReturnType<typeof createHeartbeatQueue>, "enqueueWakeup" | "dispatchPendingNativeStatusWakeups"> & {
    executionWorkspacesSvc: Pick<ReturnType<typeof executionWorkspaceService>, "getStoredById">;
    instanceSettings: Pick<ReturnType<typeof instanceSettingsService>, "getExperimental">;
    envOrchestrator: Pick<ReturnType<typeof environmentRunOrchestrator>, "releaseForRun">;
  };
  // Teardown must observe these updates immediately, including when execution later throws.
  effects: {
    onUsageCaptureReady: (persistFailure: () => Promise<void>) => void;
    onNativeDispatchStarted: () => void;
    onTaskSessionPublicationReady: (context: NativeTaskSessionPublicationContext | undefined) => void;
    onLegacyAdapterEntered: () => void;
    onWorkspaceRestoreFailure: (evidence: Record<string, unknown>) => void;
    onProviderResourceDisposition: (disposition: ProviderResourceDisposition) => void;
    onNativeWorkspaceFinalizeScheduled: () => void;
    onNativeSessionResumeScheduled: () => void;
    onNativeOwnershipHeld: () => void;
  };
}

export type HeartbeatRuntimeExecutionResult = { dispatched: false } | {
  dispatched: true;
  adapterResult: AdapterExecutionResult;
};

export class NativeSessionResumeScheduledError extends Error {
  constructor(readonly original: unknown) {
    super("Native session recovery has been scheduled for the same run.");
    this.name = "NativeSessionResumeScheduledError";
  }
}

export class NativeWorkspaceFinalizeScheduledError extends Error {
  constructor(
    readonly original: unknown,
    readonly terminalFailure: boolean,
    readonly reasonCode:
      "workspace_sync_out_failed" | "workspace_sync_out_unrecoverable",
  ) {
    super("Native workspace finalization recovery has been scheduled.");
    this.name = "NativeWorkspaceFinalizeScheduledError";
  }
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

type ToolApprovalRequest = NonNullable<
  import("@pilibalaai/adapter-utils").AdapterExecutionContext["onToolApproval"]
> extends (request: infer R) => any ? R : never;

const APPROVAL_RESOLUTION_POLL_MS = 2_000;

/**
 * AMB-462 (design rev.3): distill toolName + command into a human summary
 * WITHOUT any model — deterministic folding only. A file-path token collapses
 * to `…/<complete filename>` (≤15 bytes whenever the filename allows; the
 * complete filename always wins over the cap), and the non-path text is
 * capped at 40 bytes. ACP edit titles carry the target in the title
 * ("Approve edit: <path>") — surface the action word instead of the verb.
 */
export function buildToolApprovalSummary(
  toolName: string,
  command: string | null | undefined,
): string {
  const parts = [toolName, command]
    .map((part) => (typeof part === "string" ? part.replace(/\s+/g, " ").trim() : ""))
    .filter(Boolean);
  if (!parts.length) return "tool approval";
  const normalized = parts.map((part) => {
    const title = EDIT_TITLE_SUMMARY_RE.exec(part);
    return title ? `${title[1]} ${title[2]}` : part;
  });
  const PLAIN_BUDGET = 40;
  let plainBytes = 0;
  const rendered = normalized.map((part) => {
    const kept: string[] = [];
    let clipped = false;
    for (const token of part.split(" ")) {
      if (isPathToken(token)) {
        kept.push(foldPathToken(token));
        continue;
      }
      // The joining space counts toward the plain budget so the rendered
      // non-path text (spaces included) stays within it.
      const cost = Buffer.byteLength(token, "utf8") + (plainBytes > 0 ? 1 : 0);
      if (plainBytes + cost > PLAIN_BUDGET) {
        kept.push("…");
        clipped = true;
        break;
      }
      plainBytes += cost;
      kept.push(token);
    }
    void clipped;
    return kept.join(" ").trim();
  });
  const out = rendered.join(" · ").trim();
  return out || "tool approval";
}

/** ACP edit titles carry the target in the title — summary regex with BOTH the action and the target captured. */
const EDIT_TITLE_SUMMARY_RE = /^(?:approve\s+)?(edit|write|create|multi_?edit|notebook_?edit|str_replace)\b[^:]*:\s*(.+)$/i;
/** A whitespace token that names a file: contains "/", is not a URL, and its last segment has an extension. */
function isPathToken(token: string): boolean {
  if (!token.includes("/")) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(token)) return false;
  const last = token.slice(token.lastIndexOf("/") + 1);
  return /\.[A-Za-z0-9]{1,12}$/.test(last);
}

/** `…/<complete filename>` — the filename is never truncated; the 15-byte cap is best effort. */
function foldPathToken(token: string): string {
  const filename = token.slice(token.lastIndexOf("/") + 1);
  return `…/${filename}`;
}

function readPayloadString(payload: unknown, key: string): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

/**
 * AMB-462 (B2) tool-approval classifier: decide from toolName + parameters
 * whether a gated call is a reversible in-repo edit (auto-agree) or anything
 * with irreversible/external side effects (a person decides). The classifier is
 * conservative by construction — anything it cannot positively verify as a
 * git-tracked, in-repo file edit stays with a human.
 */
export type ToolApprovalAutoReason =
  | "reversible_edit"
  | "readonly_allowlist"
  | "untracked_target"
  | "ephemeral_scratch"
  | "loopback_fetch"
  | "dev_admin_auto";

export type ToolApprovalClassification =
  | {
      kind: "reversible_edit" | "readonly_allowlist";
      reason: "reversible_edit" | "readonly_allowlist" | "untracked_target" | "ephemeral_scratch" | "loopback_fetch";
    }
  | {
      kind: "manual";
      reason: "irreversible_operation" | "outside_workspace" | "self_system" | "untracked_target" | "unverifiable";
    };

const FILE_EDIT_TOOL_RE =
  /^(write|edit|multi_?edit|notebook_?edit|str_replace|str_replace_based_edit|create_file|edit_file|write_file|apply_patch|search_replace|insert_content|replace_file_content)\b/i;
/** ACP lanes freeform the target into the tool title, e.g. "Approve edit: /ws/file.ts". */
const EDIT_TITLE_TARGET_RE = /^(?:approve\s+)?(?:edit|write|create|multi_?edit|notebook_?edit|str_replace)\b[^:]*:\s*(.+)$/i;
/** In-place shell writes whose file target can still be extracted. */
const IN_PLACE_PATCH_RE = /^\s*(?:sudo\s+)?(?:git\s+apply|patch\b|sed\s[^|;&]*-i\b)/;
/** rm / force-push / network or publish-deploy side effects stay with a person. */
const IRREVERSIBLE_SHELL_RE =
  /(?:^|[;&|]\s*|\b(?:sudo|nohup)\s+)(?:rm|rmdir)\b|(?:^|[;&|]\s*)git\s+push\b|\b(?:npm|pnpm|yarn|bun)\s+(?:publish|deploy)\b|\bdocker\s+push\b|\b(?:curl|wget)\b|\bterraform\s+(?:apply|destroy)\b/i;

async function isGitTrackedFile(repoRoot: string, relativePath: string): Promise<boolean> {
  try {
    await execFileP(
      "git",
      ["ls-files", "--error-unmatch", "--", relativePath],
      { cwd: repoRoot, timeout: 5_000, windowsHide: true },
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * AMB-516: the git worktree root that actually contains `absolutePath`, or
 * null when the path is not inside any repository. Resolving the root from the
 * file's own directory (instead of assuming the registered workspace root)
 * keeps reversible-edit auto-consent working for edits made inside a managed
 * worktree nested under the workspace (`<workspace>/.pilibala/worktrees/…`),
 * which the workspace-root `git ls-files` check cannot see because that
 * directory is gitignored in the parent checkout.
 */
async function gitWorktreeRootFor(absolutePath: string): Promise<string | null> {
  try {
    const { stdout } = await execFileP(
      "git",
      ["-C", path.dirname(absolutePath), "rev-parse", "--show-toplevel"],
      { timeout: 5_000, windowsHide: true },
    );
    const root = stdout.trim();
    return root ? root : null;
  } catch {
    return null;
  }
}

/**
 * True when `root` stays within the workspace's git scope: the workspace
 * itself, a repository nested inside it (managed worktree), or an ancestor of
 * it (the registered workspace is a subdirectory of the repo).
 */
function gitRootWithinWorkspaceScope(workspaceCwd: string, root: string): boolean {
  const rel = path.relative(workspaceCwd, root);
  if (!rel || (!rel.startsWith("..") && !path.isAbsolute(rel))) return true;
  const back = path.relative(root, workspaceCwd);
  return Boolean(back) && !back.startsWith("..") && !path.isAbsolute(back);
}

async function isGitTrackedInWorkspaceScope(
  workspaceCwd: string,
  absolute: string,
  workspaceRelative: string,
): Promise<boolean> {
  const root = await gitWorktreeRootFor(absolute);
  if (root && gitRootWithinWorkspaceScope(workspaceCwd, root)) {
    const rootRelative = path.relative(root, absolute);
    if (
      rootRelative &&
      !rootRelative.startsWith("..") &&
      !path.isAbsolute(rootRelative) &&
      await isGitTrackedFile(root, rootRelative)
    ) {
      return true;
    }
  }
  return isGitTrackedFile(workspaceCwd, workspaceRelative);
}

/** Pull the most path-like trailing token out of a tool title or command. */
function extractPathCandidate(value: string): string | null {
  const tokens = value.trim().split(/\s+/);
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const token = tokens[index]!.replace(/^['"]+|['"],?$/g, "");
    if (!token || token.startsWith("-") || token.startsWith("$")) continue;
    if (/[:*?]/.test(token) && !token.includes("/")) continue;
    if (/[/\\.]/.test(token) && /^[~\w./-]+$/.test(token)) return token;
  }
  return null;
}

/**
 * AMB-534: the platform's own checkout root, for the self-system risk axis.
 * `PILIBALA_INSTALL_ROOT` overrides (tests / exotic layouts); otherwise walk up
 * from the process cwd to the monorepo root (the directory holding both
 * `server` and `ui`). Null when the marker cannot be found.
 */
let cachedInstallRoot: string | null | undefined;
function platformInstallRoot(): string | null {
  // The override is never cached — tests and ops may set it after boot.
  const override = process.env.PILIBALA_INSTALL_ROOT?.trim();
  if (override) return override;
  if (cachedInstallRoot !== undefined) return cachedInstallRoot;
  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    if (existsSync(path.join(dir, "package.json")) && existsSync(path.join(dir, "server")) && existsSync(path.join(dir, "ui"))) {
      cachedInstallRoot = dir;
      return cachedInstallRoot;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  cachedInstallRoot = null;
  return cachedInstallRoot;
}

/** True when the workspace is the platform's own checkout (or inside it). */
function isSelfSystemWorkspace(workspaceCwd: string): boolean {
  const root = platformInstallRoot();
  if (!root) return false;
  try {
    const workspace = realpathSync(workspaceCwd);
    const selfRoot = realpathSync(root);
    return workspace === selfRoot || workspace.startsWith(selfRoot + path.sep);
  } catch {
    return false;
  }
}

/**
 * AMB-534: self-repo edit consent. Production defaults to strict — self-repo
 * edits always get a human unless the instance opts in via
 * `PILIBALA_SELF_SYSTEM_AUTO_CONSENT=true`.
 *
 * AMB-532 R4 (operator decision, 2026-12-26): dev instances (NODE_ENV !==
 * "production") now default to auto-consenting qualifying self-repo edits —
 * git-reversible tracked edits should not interrupt anyone in dev. The env
 * var overrides the default in both directions: `=true` opts production in,
 * `=false` restores strict in dev. Untracked targets and hardline risk
 * patterns (AMB-532 R0) always keep the human regardless of this flag.
 */
function selfSystemAutoConsentEnabled(): boolean {
  const explicit = process.env.PILIBALA_SELF_SYSTEM_AUTO_CONSENT?.trim().toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  return process.env.NODE_ENV !== "production";
}

/**
 * AMB-543: single read-only commands never open a card. Anchored so a crafted
 * prefix cannot smuggle a write: `git log; rm -rf /` fails the chain guard.
 */
const READONLY_SHELL_RE =
  /^(git (status|log|diff|show|branch|rev-parse|ls-files|remote|tag|describe|reflog|worktree|config --get)(\s|$)|ls(\s|$)|pwd(\s|$)|which(\s|$)|file(\s|$)|wc(\s|$))/;
/** Anything that chains, pipes, redirects, substitutes, or newline-joins is not read-only. */
const SHELL_CHAIN_RE = /[;&|<>`\n]|\$\(/;

/**
 * AMB-543/AMB-553: `git branch|tag|worktree|remote|reflog` prefixes can carry
 * write arguments (`branch -D x`, `tag -f v1`, `worktree add`, `remote add`,
 * `reflog delete`) — the command name alone never proves read-only. These
 * subcommands pass the readonly gate only in their read-only argument grammar;
 * every other command keeps the prefix rule above.
 */
function isReadOnlyGitRefInvocation(command: string): boolean {
  const match = /^git (branch|tag|worktree|remote|reflog)((?:\s+\S+)*)\s*$/.exec(command);
  if (!match) return true; // not one of the guarded subcommands
  const args = match[2]!.trim() ? match[2]!.trim().split(/\s+/) : [];
  if (match[1] === "worktree") return args.length === 0 || args[0] === "list";
  if (match[1] === "remote") {
    return args.length === 0 || args.every((arg) => arg === "-v" || arg === "--verbose") || args[0] === "get-url";
  }
  if (match[1] === "reflog") return args.length === 0 || args[0] === "show";
  // branch/tag: read-only flags only; positionals are queries and are allowed
  // only after a query flag (-l/--list/--contains/--merged/--no-merged/
  // --points-at/--sort/--format). Anything else (a bare positional creates a
  // branch/tag; -D/-f/-m writes) keeps the human.
  const queryLongFlags = new Set(["--list", "--contains", "--merged", "--no-merged", "--points-at", "--sort", "--format"]);
  const safeLongFlags = new Set([...queryLongFlags, "--show-current", "--porcelain", "-z", "--all"]);
  let inQuery = false;
  for (const arg of args) {
    if (arg.startsWith("--")) {
      const key = arg.split("=")[0]!;
      if (!safeLongFlags.has(key)) return false;
      if (queryLongFlags.has(key)) inQuery = true;
      continue;
    }
    if (arg.startsWith("-")) {
      const chars = arg.slice(1);
      if (!chars || ![...chars].every((c) => "alrv".includes(c))) return false;
      if (chars.includes("l")) inQuery = true;
      continue;
    }
    if (!inQuery) return false; // a bare positional would create a branch/tag
  }
  return true;
}

/**
 * AMB-560: ephemeral scratch roots — the per-run scratch directory the platform
 * itself provisions (`buildHeartbeatRunScratchEnv`, published through the run's
 * PILIBALA_*_SCRATCH_DIR / PILIBALA_TMPDIR env) plus deployment-configured
 * extras (`PILIBALA_EPHEMERAL_SCRATCH_ROOTS`, colon-separated, for managed
 * agent temp homes such as a Hermes cache/scratch). Writes confined to these
 * directories are trivially reversible (delete them; both the platform and the
 * managed homes prune them automatically), so they classify like a reversible
 * edit instead of an outside-workspace card.
 */
const RUN_SCRATCH_ENV_KEYS = [
  "PILIBALA_RUN_SCRATCH_DIR",
  "PILIBALA_TASK_SCRATCH_DIR",
  "PILIBALA_SCRATCH_DIR",
  "PILIBALA_TMPDIR",
] as const;

function collectEphemeralScratchRoots(env: Record<string, unknown> | null | undefined): string[] {
  const roots: string[] = [];
  for (const key of RUN_SCRATCH_ENV_KEYS) {
    const value = env?.[key];
    if (typeof value === "string" && value.trim()) roots.push(value.trim());
  }
  const configured = process.env.PILIBALA_EPHEMERAL_SCRATCH_ROOTS?.trim();
  if (configured) {
    for (const root of configured.split(":")) {
      if (root.trim()) roots.push(root.trim());
    }
  }
  return [...new Set(roots)];
}

/**
 * realpath of the target when it exists; otherwise of its nearest existing
 * ancestor plus the lexical remainder. A symlinked parent cannot fake
 * containment, and a not-yet-created file still resolves against the real
 * directory it would land in.
 */
function resolvedScratchPath(target: string): string {
  let current = path.resolve(target);
  const remainder: string[] = [];
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      return path.join(realpathSync(current), ...remainder.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(target);
      remainder.push(path.basename(current));
      current = parent;
    }
  }
  return path.resolve(target);
}

function isInsideEphemeralScratch(target: string, roots: string[]): boolean {
  if (roots.length === 0) return false;
  const resolved = resolvedScratchPath(target);
  for (const root of roots) {
    let resolvedRoot: string;
    try {
      resolvedRoot = realpathSync(root);
    } catch {
      resolvedRoot = path.resolve(root);
    }
    const relative = path.relative(resolvedRoot, resolved);
    if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return true;
  }
  return false;
}

/**
 * AMB-560: hosts a loopback-only fetch may target — the instance's own API and
 * the local dev services agents legitimately talk to.
 */
const LOOPBACK_HOST_RE = /^(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|\[::1\]|::1)$/i;
/** Long fetch flags that write a local file, proxy, or rewrite the connection:
 * each leaves the pure loopback-fetch shape, so they keep the human. */
const FETCH_DISALLOWED_LONG_FLAGS = new Set([
  "--output", "--output-document", "--remote-name", "--remote-name-all",
  "--proxy", "--socks4", "--socks4a", "--socks5", "--socks5-hostname",
  "--resolve", "--connect-to", "--config",
]);

/**
 * AMB-560: a single curl/wget whose every URL targets a loopback host and
 * which neither chains into another command, pipes into a shell, redirects
 * output, proxies/rewrites the connection, nor uploads/downloads to a local
 * file. Body flags (-d/--form/-T/--json) to loopback stay allowed: local
 * services enforce their own auth and permissions, and the deny floor
 * (rm/push/publish/…) is evaluated after this rule.
 */
function isLoopbackOnlyFetch(command: string): boolean {
  if (SHELL_CHAIN_RE.test(command)) return false;
  if (!/^(?:\w+=\S*\s+)*(?:curl|wget)\b/.test(command.trim())) return false;
  let sawUrl = false;
  for (const rawToken of command.trim().split(/\s+/)) {
    const token = rawToken.replace(/^['"]+|['"],?$/g, "");
    if (!token || /^\w+=/.test(token)) continue;
    if (token.startsWith("--")) {
      if (FETCH_DISALLOWED_LONG_FLAGS.has(token.split("=")[0]!.toLowerCase())) return false;
      continue;
    }
    if (token.startsWith("-") && token.length > 1) {
      // d/D dump or post a body payload, F/T upload, o/O write a file, L
      // follows redirects off the verified host, x proxies — glued bundles too.
      if (/[dDFTLoOx]/.test(token.slice(1))) return false;
      continue;
    }
    const url = /^https?:\/\/(.+)$/i.exec(token);
    if (!url) continue;
    sawUrl = true;
    let authority = url[1]!.split("/")[0]!;
    const atSign = authority.lastIndexOf("@");
    if (atSign >= 0) authority = authority.slice(atSign + 1);
    const host = authority.startsWith("[")
      ? authority.slice(0, authority.indexOf("]") + 1)
      : authority.split(":")[0]!;
    if (!LOOPBACK_HOST_RE.test(host)) return false;
  }
  return sawUrl;
}

async function classifyFileEditTarget(
  target: string,
  workspaceCwd: string | null | undefined,
  ephemeralScratchRoots: string[] = [],
): Promise<ToolApprovalClassification> {
  const candidate = extractPathCandidate(target);
  if (!candidate) return { kind: "manual", reason: "unverifiable" };
  // AMB-560: platform-provisioned (or deployment-configured) ephemeral scratch
  // is trivially reversible regardless of the workspace boundary — verified
  // before the workspace guard, so runs without a registered workspace cwd
  // (agent-home lanes) still auto-consent scratch writes.
  if (path.isAbsolute(candidate) && isInsideEphemeralScratch(candidate, ephemeralScratchRoots)) {
    return { kind: "reversible_edit", reason: "ephemeral_scratch" };
  }
  if (!workspaceCwd) return { kind: "manual", reason: "unverifiable" };
  const absolute = path.isAbsolute(candidate) ? candidate : path.resolve(workspaceCwd, candidate);
  const relative = path.relative(workspaceCwd, absolute);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return { kind: "manual", reason: "outside_workspace" };
  }
  // The file's own git root first (managed worktrees under the workspace), then
  // the workspace root (plain workspace edits). Both must stay inside the
  // workspace's git scope; anything else keeps the human in the loop.
  if (await isGitTrackedInWorkspaceScope(workspaceCwd, absolute, relative)) {
    // AMB-534: platform self-repo edits are a different risk class — the agent
    // could weaken its own gates. Production always puts a human on them; dev
    // instances opt out via PILIBALA_SELF_SYSTEM_AUTO_CONSENT.
    if (isSelfSystemWorkspace(workspaceCwd) && !selfSystemAutoConsentEnabled()) {
      return { kind: "manual", reason: "self_system" };
    }
    return { kind: "reversible_edit", reason: "reversible_edit" };
  }
  // AMB-553 policy (supersedes the AMB-544 sandbox-only gate): a brand-new
  // file under the server-attested task workspace is trivially reversible
  // (delete it) — auto-consent with audit, unless it is the platform's own
  // checkout. Path escapes already fell to outside_workspace above.
  if (!isSelfSystemWorkspace(workspaceCwd)) {
    return { kind: "reversible_edit", reason: "untracked_target" };
  }
  return { kind: "manual", reason: "untracked_target" };
}

export async function classifyToolApprovalRequest(
  request: { toolName: string; command: string | null | undefined },
  workspaceCwd: string | null | undefined,
  ephemeralScratchRoots: string[] = [],
): Promise<ToolApprovalClassification> {
  const toolName = request.toolName.trim();
  const command = typeof request.command === "string" ? request.command.trim() : "";
  const titleTarget = EDIT_TITLE_TARGET_RE.exec(toolName)?.[1] ?? null;
  if (FILE_EDIT_TOOL_RE.test(toolName) || titleTarget) {
    return classifyFileEditTarget(titleTarget ?? command, workspaceCwd, ephemeralScratchRoots);
  }
  if (!command) return { kind: "manual", reason: "unverifiable" };
  // AMB-560: a clean single fetch to the instance's own API / local dev
  // services is a read of the agent's own control plane — before the
  // curl|wget clause of IRREVERSIBLE_SHELL_RE, which would card it.
  if (isLoopbackOnlyFetch(command)) return { kind: "readonly_allowlist", reason: "loopback_fetch" };
  if (IRREVERSIBLE_SHELL_RE.test(command)) return { kind: "manual", reason: "irreversible_operation" };
  if (IN_PLACE_PATCH_RE.test(command)) {
    return classifyFileEditTarget(command, workspaceCwd, ephemeralScratchRoots);
  }
  // AMB-543: a single read-only command — repo inspection, file listing,
  // safe repository inspection — never needs a human. Test runners are
  // deliberately excluded: project scripts execute arbitrary code. Anything
  // that chains, pipes, redirects, or substitutes stays manual.
  if (
    READONLY_SHELL_RE.test(command)
    && !SHELL_CHAIN_RE.test(command)
    && isReadOnlyGitRefInvocation(command)
  ) {
    return { kind: "readonly_allowlist", reason: "readonly_allowlist" };
  }
  return { kind: "manual", reason: "unverifiable" };
}

/** Manual classifications that stay with a human even under dev auto-adjudication. */
const DEV_ADMIN_MANUAL_FLOOR: ReadonlySet<string> = new Set([
  "irreversible_operation",
  "outside_workspace",
  "self_system",
]);

/**
 * AMB-560 dev auto-adjudication (operator decision, 2026-12-30): for tasks set
 * up by a management-permission user (owner/admin), a dev instance
 * (NODE_ENV !== "production") decides every classified request automatically —
 * the ordered minimal-safety rules above stay the standard, and everything the
 * classifier cannot positively allow but also does not floor is auto-consented
 * with audit. `PILIBALA_DEV_ADMIN_AUTO_CONSENT` overrides in both directions,
 * mirroring `PILIBALA_SELF_SYSTEM_AUTO_CONSENT`.
 */
function devAdminAutoConsentEnabled(): boolean {
  const explicit = process.env.PILIBALA_DEV_ADMIN_AUTO_CONSENT?.trim().toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  return process.env.NODE_ENV !== "production";
}

/**
 * Whether the task was set up by a management-permission user: its creator
 * (falling back to the responsible user) holds an active owner/admin company
 * membership.
 */
async function issueCreatedByManagementUser(
  db: Db,
  companyId: string,
  issueId: string | null | undefined,
): Promise<boolean> {
  if (!issueId) return false;
  const [issue] = await db
    .select({ createdByUserId: issues.createdByUserId, responsibleUserId: issues.responsibleUserId })
    .from(issues)
    .where(and(eq(issues.companyId, companyId), eq(issues.id, issueId)))
    .limit(1);
  if (!issue) return false;
  for (const userId of [issue.createdByUserId, issue.responsibleUserId]) {
    if (!userId) continue;
    const [membership] = await db
      .select({ membershipRole: companyMemberships.membershipRole })
      .from(companyMemberships)
      .where(and(
        eq(companyMemberships.companyId, companyId),
        eq(companyMemberships.principalType, "user"),
        eq(companyMemberships.principalId, userId),
        eq(companyMemberships.status, "active"),
      ))
      .limit(1);
    if (membership?.membershipRole === "owner" || membership?.membershipRole === "admin") return true;
  }
  return false;
}

/** AMB-560: the reason an approval may be auto-answered without a card, or
 * null when a human decides. Ordered minimal rules first, then the dev
 * admin-task auto tier; the manual floor always wins. */
async function resolveToolApprovalAutoReason(
  db: Db,
  input: { companyId: string; issueId?: string | null },
  classification: ToolApprovalClassification,
): Promise<ToolApprovalAutoReason | null> {
  if (classification.kind === "reversible_edit" || classification.kind === "readonly_allowlist") {
    return classification.reason;
  }
  if (DEV_ADMIN_MANUAL_FLOOR.has(classification.reason)) return null;
  if (!devAdminAutoConsentEnabled()) return null;
  if (await issueCreatedByManagementUser(db, input.companyId, input.issueId)) {
    return "dev_admin_auto";
  }
  return null;
}

/**
 * AMB-462: how many approvals are already linked to an issue. Evaluated inside
 * the caller's transaction so numbering lands atomically with creation.
 */
async function countIssueApprovals(
  tx: Db,
  companyId: string,
  issueId: string | null | undefined,
): Promise<number> {
  if (!issueId) return 0;
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(issueApprovals)
    .where(and(eq(issueApprovals.companyId, companyId), eq(issueApprovals.issueId, issueId)));
  return row?.count ?? 0;
}

/**
 * AMB-462: the task-scoped card number `<taskIdentifier>_<n>` where n counts
 * the approvals already linked to the issue plus one.
 */
async function nextApprovalNumber(
  tx: Db,
  companyId: string,
  issueId: string | null | undefined,
  taskIdentifier: string | null | undefined,
): Promise<string | null> {
  if (!issueId || !taskIdentifier) return null;
  return `${taskIdentifier}_${(await countIssueApprovals(tx, companyId, issueId)) + 1}`;
}

type ToolApprovalScopeInput = {
  companyId: string;
  agentId: string;
  /** AMB-537: the requesting run — scopes a human `once` decision to its task. */
  runId?: string | null;
};

/**
 * AMB-462: an earlier explicit decision on the same agent + target answers a
 * new request without a fresh card. This is the session-level map ("键 =
 * agent + toolName + command，值 = choice + runId") persisted in the approval
 * payload itself: `allow_always` is persistent, `this_session` is valid only
 * while its deciding run is still running. A later deny on the same target is
 * the newest human signal and stops the auto-answer.
 *
 * AMB-537: a human `once` decision also grants — but task-scoped only. The
 * same run asking again for the same target is answered without a fresh card
 * (an approved file must not re-card within its task); a different run still
 * opens one. The grant source is reported so the caller can audit the
 * otherwise-silent release.
 */
export async function readActiveToolApprovalGrant(
  db: Db,
  input: ToolApprovalScopeInput,
  target: { toolName: string; command: string | null | undefined },
): Promise<{
  kind: "allow_always" | "this_session" | "deny_task";
  source: "decision" | "human_once" | "human_deny";
  sourceApprovalId: string;
  sourceApprovalNo: string | null;
} | null> {
  const [latestResolved] = await db
    .select({ id: approvals.id, status: approvals.status, payload: approvals.payload })
    .from(approvals)
    .where(
      and(
        eq(approvals.companyId, input.companyId),
        eq(approvals.requestedByAgentId, input.agentId),
        inArray(approvals.status, ["approved", "rejected"]),
        sql`${approvals.payload}->>'toolName' = ${target.toolName}`,
        sql`coalesce(${approvals.payload}->>'command', '') = ${target.command ?? ""}`,
      ),
    )
    .orderBy(desc(sql`coalesce(${approvals.decidedAt}, ${approvals.createdAt})`))
    .limit(1);
  if (!latestResolved) return null;
  const approvalNo = readPayloadString(latestResolved.payload, "approvalNo");
  if (latestResolved.status === "rejected") {
    // AMB-548: a human deny is remembered within the deciding run — the same
    // LIVE run asking again for the same target is denied silently (the agent
    // was already told no); another run still opens a fresh card, and once
    // the deciding run stops, the run-ended close-out owns the outcome. A
    // deny never grants an allow.
    const denyRunId = readPayloadString(latestResolved.payload, "runId");
    if (!denyRunId || denyRunId !== input.runId) return null;
    const [denyRunRow] = await db
      .select({ mode: heartbeatRuns.status })
      .from(heartbeatRuns)
      .where(eq(heartbeatRuns.id, denyRunId))
      .limit(1);
    return denyRunRow?.mode === "running"
      ? { kind: "deny_task", source: "human_deny", sourceApprovalId: latestResolved.id, sourceApprovalNo: approvalNo }
      : null;
  }
  const decision = readPayloadString(latestResolved.payload, "decision");
  if (decision === "allow_always") {
    return { kind: "allow_always", source: "decision", sourceApprovalId: latestResolved.id, sourceApprovalNo: approvalNo };
  }
  if (decision === "once") {
    const onceRunId = readPayloadString(latestResolved.payload, "runId");
    return onceRunId && onceRunId === input.runId
      ? { kind: "this_session", source: "human_once", sourceApprovalId: latestResolved.id, sourceApprovalNo: approvalNo }
      : null;
  }
  if (decision !== "this_session") return null;
  // Session scope is bounded by the deciding run's lifetime.
  const runId = readPayloadString(latestResolved.payload, "runId");
  if (!runId) return null;
  const [runRow] = await db
    .select({ status: heartbeatRuns.status })
    .from(heartbeatRuns)
    .where(eq(heartbeatRuns.id, runId))
    .limit(1);
  return runRow?.status === "running"
    ? { kind: "this_session", source: "decision", sourceApprovalId: latestResolved.id, sourceApprovalNo: approvalNo }
    : null;
}

/**
 * AMB-462 (B2): a reversible in-repo edit is decided automatically as
 * allow_always. The decision still lands as a real approval row (numbered,
 * summarised, payload.decision = "auto_reversible") plus a task-history
 * activity, so auto-agreed edits remain auditable without interrupting anyone.
 */
async function autoApproveReversibleEdit(
  db: Db,
  input: ToolApprovalScopeInput & {
    agentName: string;
    runId: string;
    issueId?: string | null;
    issueIdentifier?: string | null;
  },
  request: ToolApprovalRequest,
  classifierReason: ToolApprovalAutoReason = "reversible_edit",
): Promise<boolean> {
  const decidedAt = new Date();
  const summary = buildToolApprovalSummary(request.toolName, request.command);
  const approval = await writeApprovalChange(db, input.companyId, async (tx) => {
    const approvalNo = await nextApprovalNumber(tx, input.companyId, input.issueId, input.issueIdentifier);
    const [row] = await tx
      .insert(approvals)
      .values({
        companyId: input.companyId,
        type: "request_board_approval",
        requestedByAgentId: input.agentId,
        status: "approved",
        payload: {
          // AMB-516: the raw ACP tool title carries the full absolute path;
          // the card title keeps the filename and elides the directory chain
          // (buildToolApprovalSummary's folded path token). toolName stays
          // full — it is the dedupe key, the title is display-only.
          title: `Tool approval: ${buildToolApprovalSummary(request.toolName, request.command)}`,
          gateway: request.source ?? "hermes_gateway",
          toolName: request.toolName,
          command: request.command,
          requestId: request.requestId,
          ...(request.acpSessionId ? { acpSessionId: request.acpSessionId } : {}),
          runId: input.runId,
          agentName: input.agentName,
          choices: request.choices,
          ...(approvalNo ? { approvalNo } : {}),
          summary,
          // Revised design (AMB-462): reversible-edit auto-consent is scoped to
          // the deciding run's session — the board grant dies with the run, so
          // the next session re-records one visible auto-approval instead of
          // inheriting a persistent allow_always.
          decision: "this_session",
          autoApproved: true,
          classifierReason,
        },
        decidedAt,
        updatedAt: decidedAt,
      })
      .returning();
    if (row && input.issueId) {
      await tx.insert(issueApprovals).values({
        companyId: input.companyId,
        issueId: input.issueId,
        approvalId: row.id,
        linkedByAgentId: input.agentId,
      });
    }
    return row ?? null;
  }, { issueIds: input.issueId ? [input.issueId] : [] });
  if (!approval) return false;
  await logActivity(db, {
    companyId: input.companyId,
    actorType: "agent",
    actorId: input.agentId,
    agentId: input.agentId,
    runId: input.runId,
    issueId: input.issueId ?? null,
    action: "agent.tool_approval_auto_approved",
    entityType: "approval",
    entityId: approval.id,
    details: {
      approvalNo: readPayloadString(approval.payload, "approvalNo"),
      summary,
      reason: classifierReason,
      scope: "this_session",
      toolName: request.toolName,
      command: request.command ?? null,
    },
  });
  return true;
}

/**
 * AMB-528 dead-card close-out: when a board tool-approval wait ends without a
 * decision — the run terminated (timeout / cancellation / crash) or its engine
 * request died — the pending card must not linger: it would keep inflating the
 * company-wide sidebar approval badge forever (AMB-516 evidence). Cancel it
 * through the approval pipeline (`approvalRecords.cancel`) with the exit
 * reason recorded in the decision note. Idempotent: the cancel is a no-op when
 * the board already resolved the card.
 *
 * Cross-run reuse guard (AMB-455): a card can be waited on by several runs at
 * once — every wait registers its run in payload.waiters (legacy rows fall
 * back to the bound payload.runId). Cancel only when no other waiter's run is
 * still running, so the last waiter to exit closes the card and a parallel
 * run's parked wait is never killed. A waiter whose run is no longer running
 * cannot still be waiting (the loop polls its own run each tick), so stale
 * entries self-heal through the run-status filter.
 */
async function closeUnresolvedToolApprovalCard(
  db: Db,
  runId: string,
  card: Pick<typeof approvals.$inferSelect, "id">,
  runStatus: string | null,
): Promise<void> {
  const [fresh] = await db
    .select({ status: approvals.status, payload: approvals.payload })
    .from(approvals)
    .where(eq(approvals.id, card.id))
    .limit(1);
  // Decided or cancelled elsewhere — nothing left to close.
  if (!fresh || fresh.status !== "pending") return;
  const payload = fresh.payload ?? {};
  const registered = Array.isArray(payload.waiters)
    ? payload.waiters.filter((id): id is string => typeof id === "string")
    : typeof payload.runId === "string"
      ? [payload.runId]
      : [];
  const otherWaiters = [...new Set(registered)].filter((id) => id !== runId);
  if (otherWaiters.length > 0) {
    const alive = await db
      .select({ id: heartbeatRuns.id })
      .from(heartbeatRuns)
      .where(and(inArray(heartbeatRuns.id, otherWaiters), eq(heartbeatRuns.status, "running")));
    if (alive.length > 0) return; // a parallel run is still parked on this card
  }
  const reason = runStatus === "timed_out"
    ? "timeout: run ended before a board decision"
    : `run-ended: run ${runStatus ?? "removed"} before a board decision`;
  await approvalRecords(db).cancel(card.id, reason);
}

/**
 * Surface a remote engine's tool-approval request to the board as a real
 * Pilibala approval, then wait for the user's decision. Adapter-neutral:
 * the board's recorded decision scope maps back to the provider choice
 * ("once" stays single-shot; a plain approve keeps the AMB-455 allow_always
 * mapping), rejected → "deny". Returns null when the run ends or the decision
 * never arrives (the caller treats that as an unresolved gate); the exited
 * wait then closes the card as cancelled (AMB-528) unless another run still
 * waits on it.
 */
export async function awaitBoardToolApproval(
  db: Db,
  input: {
    companyId: string;
    agentId: string;
    agentName: string;
    runId: string;
    issueId?: string | null;
    /** Issue identifier (e.g. "AMB-455"); names the card's approvalNo (AMB-462). */
    issueIdentifier?: string | null;
    /** Execution workspace root used to verify reversible in-repo edits (AMB-462). */
    workspaceCwd?: string | null;
    /** AMB-560: the run's ephemeral scratch roots (platform run scratch dir
     * plus deployment-configured extras). Edits confined to them auto-consent. */
    ephemeralScratchRoots?: string[] | null;
  },
  request: ToolApprovalRequest,
): Promise<{ choice: string } | null> {
  // AMB-462 (design rev.3): an explicit earlier decision on this target
  // answers directly — `allow_always` persists and `this_session` holds while
  // its run lives. The grant consults any lane that can proceed at all: on
  // allow_once-only providers the mapped outcome is the lowest-persistence
  // kind, so This session / Always keep working there too.
  const activeGrant = await readActiveToolApprovalGrant(db, input, request);
  if (activeGrant) {
    // AMB-537: a repeat answered by a human `once` decision leaves an
    // activity trail (no approval row — the deciding card itself is the
    // record), so the otherwise-silent release stays auditable in the
    // task history.
    if (activeGrant.source === "human_once") {
      await logActivity(db, {
        companyId: input.companyId,
        actorType: "agent",
        actorId: input.agentId,
        agentId: input.agentId,
        runId: input.runId,
        issueId: input.issueId ?? null,
        action: "agent.tool_approval_grant_released",
        entityType: "approval",
        entityId: activeGrant.sourceApprovalId,
        details: {
          approvalNo: activeGrant.sourceApprovalNo,
          scope: "this_session",
          source: "human_once",
          toolName: request.toolName,
          command: request.command ?? null,
        },
      });
    }
    if (activeGrant.kind === "deny_task") {
      // AMB-548: the deciding deny card is the record; stamp the silent
      // release with an activity row so it stays auditable.
      await logActivity(db, {
        companyId: input.companyId,
        actorType: "agent",
        actorId: input.agentId,
        agentId: input.agentId,
        runId: input.runId,
        issueId: input.issueId ?? null,
        action: "agent.tool_approval_grant_denied",
        entityType: "approval",
        entityId: activeGrant.sourceApprovalId,
        details: {
          approvalNo: activeGrant.sourceApprovalNo,
          scope: "this_session",
          source: "human_deny",
          toolName: request.toolName,
          command: request.command ?? null,
        },
      });
      return { choice: "deny" };
    }
    if (request.choices.includes("allow_always")) return { choice: "allow_always" };
    if (request.choices.includes("allow_once")) return { choice: "allow_once" };
    return { choice: "once" };
  }

  // Cross-run dedupe (AMB-455): the same agent hitting the same gated target
  // from another run (e.g. a queued-message restart while the first run is
  // still parked on the approval) must reuse the open card instead of stacking
  // an identical one. The requestId differs per call, so match on the target
  // (toolName + command), not the request id.
  const [existing] = await db
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.companyId, input.companyId),
        eq(approvals.requestedByAgentId, input.agentId),
        eq(approvals.status, "pending"),
        sql`${approvals.payload}->>'toolName' = ${request.toolName}`,
        sql`coalesce(${approvals.payload}->>'command', '') = ${request.command ?? ""}`,
        // AMB-553: a pending card answers only its own task — a same-target
        // card parked for another issue must not release this run's "once"
        // (the user approved that task's action, not this one). Same-task
        // multi-run reuse (AMB-455) keeps working; runs without a task
        // context keep the unscoped behavior.
        ...(input.issueId
          ? [sql`exists (select 1 from ${issueApprovals} ia
                where ia.approval_id = ${approvals.id}
                  and ia.company_id = ${input.companyId}
                  and ia.issue_id = ${input.issueId})`]
          : []),
      ),
    )
    .orderBy(sql`${approvals.createdAt} desc`)
    .limit(1);

  let classification: ToolApprovalClassification | null = null;
  if (!existing) {
    // AMB-462 (B2): a reversible in-repo edit never opens a card at all.
    // AMB-553: any untracked file under the verified task workspace is
    // auto-consented (policy supersedes the AMB-544 sandbox-only gate).
    classification = await classifyToolApprovalRequest(request, input.workspaceCwd, input.ephemeralScratchRoots ?? []);
    // AMB-560: one ordered resolver decides the auto lane — the positively
    // verified rules first, then the dev admin-task auto tier; the manual
    // floor (irreversible / outside-workspace / self-system) always wins.
    const autoReason = await resolveToolApprovalAutoReason(db, input, classification);
    if (autoReason) {
      const autoApproved = await autoApproveReversibleEdit(db, input, request, autoReason);
      if (autoApproved) {
        // Revised design: the provider outcome is the lowest-persistence
        // option that releases this call — the board's session grant covers
        // repeats within the run, so nothing persists beyond it.
        return {
          choice: request.choices.includes("allow_once")
            ? "allow_once"
            : request.choices.includes("allow_always")
              ? "allow_always"
              : "once",
        };
      }
    }
  }

  const row = existing
    ? existing
    : await db.transaction(async (tx) => {
        // Same transaction-to-Db narrowing writeApprovalChange applies to its callbacks.
        const approvalNo = await nextApprovalNumber(tx as unknown as Db, input.companyId, input.issueId, input.issueIdentifier);
        // AMB-549: how many times has a HUMAN already approved this exact
        // target for this agent? Three or more -> the card carries an
        // "allow always?" hint instead of staying silently repetitive.
        const [repeatRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(approvals)
          .where(and(
            eq(approvals.companyId, input.companyId),
            eq(approvals.requestedByAgentId, input.agentId),
            eq(approvals.status, "approved"),
            sql`${approvals.decidedByUserId} is not null`,
            sql`${approvals.payload}->>'toolName' = ${request.toolName}`,
            sql`coalesce(${approvals.payload}->>'command', '') = ${request.command ?? ""}`,
          ));
        const repeatApprovals = repeatRow?.count ?? 0;
        const [approval] = await tx
          .insert(approvals)
          .values({
            companyId: input.companyId,
            type: "request_board_approval",
            requestedByAgentId: input.agentId,
            status: "pending",
            payload: {
              // AMB-534: same folded-title rule as the auto-approve row —
              // bounded card titles on the issue strip, inbox row, approvals
              // list and detail header (the UI only contains overflows; the
              // server makes them short in the first place).
              title: `Tool approval: ${buildToolApprovalSummary(request.toolName, request.command)}`,
              // AMB-534: self-system cards route to the company tier, not the
              // agent's owner (its creator may be an interested party).
              ...(isSelfSystemWorkspace(input.workspaceCwd ?? "") ? { selfSystem: true } : {}),
              // AMB-546: persist the classifier tier so the board endpoint can
              // require an operating member only for irreversible operations.
              ...(classification ? { classifierReason: classification.reason } : {}),
              gateway: request.source ?? "hermes_gateway",
              toolName: request.toolName,
              command: request.command,
              requestId: request.requestId,
              ...(request.acpSessionId ? { acpSessionId: request.acpSessionId } : {}),
              runId: input.runId,
              // AMB-528: this run is now actively waiting on the card; the
              // close-out reads the registry to spare cards a parallel run
              // still waits on (cross-run reuse, AMB-455).
              waiters: [input.runId],
              // AMB-549: after three human approvals of the same target,
              // surface a one-line "allow always?" hint on the card — the
              // decision stays with the user, nothing is auto-granted.
              ...(repeatApprovals >= 3 ? { suggestAlways: { count: repeatApprovals } } : {}),
              agentName: input.agentName,
              choices: request.choices,
              // AMB-462: stable task-scoped number + ≤30-char summary, shown
              // uniformly on the Inbox row, the Approvals list and the timeline.
              ...(approvalNo ? { approvalNo } : {}),
              summary: buildToolApprovalSummary(request.toolName, request.command),
            },
          })
          .returning();
        if (approval && input.issueId) {
          await tx.insert(issueApprovals).values({
            companyId: input.companyId,
            issueId: input.issueId,
            approvalId: approval.id,
            linkedByAgentId: input.agentId,
          });
        }
        return approval;
      });
  if (!row) return null;
  if (existing) {
    if (input.issueId) {
      // Keep the reusing run's issue linked so the card surfaces on both threads.
      await db
        .insert(issueApprovals)
        .values({
          companyId: input.companyId,
          issueId: input.issueId,
          approvalId: row.id,
          linkedByAgentId: input.agentId,
        })
        .onConflictDoNothing();
    }
    // AMB-462: a reuse is a fresh request behind the same gate. Refresh the
    // card's payload for the new request and bump updatedAt through the
    // approval-change pipeline: the changed fingerprint re-arms dismissed
    // Inbox cards (PAP-749 Rule 9) and the sidebar approval badge re-counts
    // the row. The card keeps its number (复用时不变); legacy rows without one
    // are backfilled here.
    const reusedAt = new Date();
    await writeApprovalChange(db, input.companyId, async (tx) => {
      const reuseCount = typeof row.payload.reuseCount === "number" ? row.payload.reuseCount + 1 : 1;
      // Legacy rows predate numbering: backfill with the count of cards already
      // linked to the issue (the reused card itself included), so the ordinal
      // never exceeds the number of linked cards.
      const approvalNo = readPayloadString(row.payload, "approvalNo") ??
        (input.issueId && input.issueIdentifier
          ? `${input.issueIdentifier}_${await countIssueApprovals(tx, input.companyId, input.issueId)}`
          : null);
      await tx
        .update(approvals)
        .set({
          payload: {
            ...row.payload,
            requestId: request.requestId,
            runId: input.runId,
            choices: request.choices,
            // AMB-528: register the reusing run as an active waiter too, so a
            // close-out after its run ends can tell a dead card from one the
            // previous run is still parked on.
            waiters: Array.from(new Set([
              ...(Array.isArray(row.payload.waiters)
                ? row.payload.waiters.filter((id): id is string => typeof id === "string")
                : []),
              input.runId,
            ])),
            ...(approvalNo ? { approvalNo } : {}),
            ...(readPayloadString(row.payload, "summary") ? {} : { summary: buildToolApprovalSummary(request.toolName, request.command) }),
            reuseCount,
            lastRequestedAt: reusedAt.toISOString(),
          },
          updatedAt: reusedAt,
        })
        .where(and(eq(approvals.id, row.id), eq(approvals.status, "pending")));
    }, { approvalId: row.id, issueIds: input.issueId ? [input.issueId] : [] });
  }
  // AMB-530: report the parked card's identity back to the adapter so the run
  // flow can render a typed "waiting for approval" row linked to the card
  // (instead of the bare requesting log row that folds into "N system
  // messages"). Fires only when a card actually exists — an existing-grant or
  // reversible-edit release never opens one and never reports. Presentation
  // data: a failing callback must never fail the gate.
  if (request.onApprovalCard) {
    try {
      await request.onApprovalCard({
        approvalId: row.id,
        approvalNo: readPayloadString(row.payload, "approvalNo"),
        summary: readPayloadString(row.payload, "summary")
          ?? buildToolApprovalSummary(request.toolName, request.command),
      });
    } catch (error) {
      logger.warn(
        {
          companyId: input.companyId,
          runId: input.runId,
          approvalId: row.id,
          error: error instanceof Error ? error.message : String(error),
        },
        "tool-approval card identity callback failed; the gate continues",
      );
    }
  }
  // Bounded by the run lifecycle: once the run is no longer running (timeout,
  // cancellation, crash) stop waiting — the gateway side is already settled.
  // AMB-528: exiting without a board decision must not strand the card in
  // pending — a dead card keeps inflating the sidebar approval badge. Close it
  // as cancelled (reason notes timeout vs run-ended), unless another run still
  // waits on it.
  while (true) {
    await new Promise((resolve) => setTimeout(resolve, APPROVAL_RESOLUTION_POLL_MS));
    const [runRow] = await db
      .select({ status: heartbeatRuns.status })
      .from(heartbeatRuns)
      .where(eq(heartbeatRuns.id, input.runId))
      .limit(1);
    if (!runRow || runRow.status !== "running") {
      await closeUnresolvedToolApprovalCard(db, input.runId, row, runRow?.status ?? null);
      return null;
    }
    const [current] = await db
      .select({ status: approvals.status, payload: approvals.payload })
      .from(approvals)
      .where(eq(approvals.id, row.id))
      .limit(1);
    if (!current || current.status === "cancelled") return null;
    if (current.status === "approved") {
      // AMB-462: an explicit "once" scope releases exactly this call. Every
      // other recorded decision — and the legacy plain approve — keeps the
      // AMB-455 mapping to the provider's session outcome when it was offered.
      if (readPayloadString(current.payload, "decision") === "once") {
        return { choice: "once" };
      }
      return {
        choice: request.choices.includes("allow_always") ? "allow_always" : "once",
      };
    }
    if (current.status === "rejected") return { choice: "deny" };
  }
}

export async function persistExternalRunId(
  db: Db,
  input: {
    companyId: string;
    runId: string;
  },
  info: { provider: string; externalRunId: string },
): Promise<void> {
  // First write wins: the external run id is the provider-side identity of
  // this Pilibala run (AMB-16). Scoping the update to a NULL column keeps a
  // duplicate report from overwriting an already-persisted id, and the
  // company predicate keeps the write tenant-scoped.
  if (!info.externalRunId) return;
  await db
    .update(heartbeatRuns)
    .set({ externalRunId: info.externalRunId })
    .where(
      and(
        eq(heartbeatRuns.id, input.runId),
        eq(heartbeatRuns.companyId, input.companyId),
        isNull(heartbeatRuns.externalRunId),
      ),
    );
}

export async function executeHeartbeatRuntime(db: Db, input: HeartbeatRuntimeExecutionInput): Promise<HeartbeatRuntimeExecutionResult> {
  const { run, agent, options } = input;
  const { issueRef, issueContext, context, issueId, taskKey, executionContinuation } = input.task;
  const { nativeRuntimeResolution, nativeExecution, nativeRunnerInstanceId, adapter, runtimeForAdapter, getNativeFreshSessionHandoff, getFreshSessionHandoff, runOptions } = input.runtime;
  const { persistedExecutionWorkspace, executionWorkspace, executionTarget, workspaceOperationRecorder, nativeWorkspaceSync, workspaceRestoreSource, remoteExecution } = input.workspace;
  const remoteWorkspaceAuthority = readRemoteWorkspaceAuthority(persistedExecutionWorkspace?.metadata);
  const { runtimeConfig, resolvedConfig, resolvedInstanceSettings, configuredTaskEnvironment, secretKeys, adapterEnv, agentIdentity, observability, managedAiRuntime, runtimeEnv, useHostGitHub, githubSelection } = input.config;
  const { runtimeSessionParamsForAdapter, configuredModel, sessionConfigMetadata, goalCheckpointSession } = input.session;
  const { nativeInstructionWorkingCopy, collectStoppedInstructions, nativeInstructionReservation, releaseInstructionCopy } = input.instructions;
  const { providerTraceCapture, nativeRunnerPreparationSpans, attestedQuestionResponseAtMs, attemptStartedAtMs, environmentAcquireStartedAtMs, environmentRealizeEndedAtMs } = input.trace;
  const { executionControl, executionPhaseContext, dispatchResolvedInteractionContinuationWithAtomicGate } = input.control;
  const dispatchWithTiming: HeartbeatRuntimeExecutionInput["control"]["dispatchResolvedInteractionContinuationWithAtomicGate"] = async dispatch => {
    if (await preparedRunInteractionDeliveryDenied(db, run)) {
      await input.services.cancelRunInternal(run.id, "Queued agent input is no longer permitted.", {
        errorCode: INTERACTION_DELIVERY_DENIED, suppressImmediateRecovery: true,
      });
      return { dispatched: false };
    }
    const providerDispatch = AsyncLocalStorage.bind(dispatch);
    return measureRunPhase("execution.dispatch_admission", () => dispatchResolvedInteractionContinuationWithAtomicGate(providerDispatch));
  };
  const { identityRedactor, appendIdentityRedactedLog, onLog, onAdapterEvent, onAdapterMeta } = input.output;
  const { executionWorkspacesSvc, instanceSettings, envOrchestrator, upsertTaskSession, getRun, cancelRunInternal, enqueueWakeup, persistRunProcessMetadata, recordCurrentHeartbeatRunRuntimeProgress, dispatchPendingNativeStatusWakeups } = input.services;
  const localAgentJwtScope =
    issueRef?.workMode === "skill_test"
      ? { kind: "skill_test" as const, issueId: issueRef.id }
      : { kind: "standard" as const };
  // A reconciliation-analysis run carries its wake context inside the token as
  // a RESTRICTION: the actor-boundary write guard (middleware/auth) narrows
  // this run's writable surface to the advisory draft submission, matching the
  // prompt contract ("inspect, submit exactly one draft, change nothing").
  const runContextSnapshot = run.contextSnapshot as Record<string, unknown> | null | undefined;
  const localAgentWakeContext = runContextSnapshot?.wakeReason === "reconciliation_analysis"
    ? {
        wakeReason: "reconciliation_analysis",
        analysisSourceIssueId: typeof runContextSnapshot.analysisSourceIssueId === "string"
          ? runContextSnapshot.analysisSourceIssueId
          : undefined,
      }
    : null;
  const authToken =
    nativeRuntimeResolution.kind === "legacy" &&
    adapter.supportsLocalAgentJwt
      ? createLocalAgentJwt(
          agent.id,
          agent.companyId,
          agent.adapterType,
          run.id,
          run.responsibleUserId,
          localAgentJwtScope,
          undefined,
          localAgentWakeContext,
        )
      : null;
  if (
    nativeRuntimeResolution.kind === "legacy" &&
    adapter.supportsLocalAgentJwt &&
    !authToken
  ) {
    logger.warn(
      {
        companyId: agent.companyId,
        agentId: agent.id,
        runId: run.id,
        adapterType: agent.adapterType,
      },
      "local agent jwt secret missing or invalid; running without injected PILIBALA_API_KEY",
    );
  }
  let adapterFinalizeOutcome: "succeeded" | "failed" | null = null;
  let preserveRunGatewayTokens = false;
  let pluginWorkspaceFinalization: Record<string, unknown> | null = null;
  let pluginWorkspaceFinalizationPlan: Awaited<ReturnType<typeof resolvePluginWorkspaceFinalization>>;
  let pluginWorkspaceFinalizationRecord: typeof persistedExecutionWorkspace;
  let pluginWorkspacePlacementFailed = false;
  const inspectFinalizeWorkspaceBranch = async (
    workspaceRecord: typeof persistedExecutionWorkspace,
    plan: Awaited<ReturnType<typeof resolvePluginWorkspaceFinalization>>,
  ) => {
    pluginWorkspaceFinalization = workspaceRecord
      ? await inspectPluginWorkspaceForFinalization(db, options.pluginWorkerManager, workspaceRecord, agent.id, run.id, { taskLease: null, plan })
      : null;
    if (pluginWorkspaceFinalization || readRemoteWorkspaceAuthority(workspaceRecord?.metadata)
      || workspaceRecord?.strategyType !== "git_worktree") return null;

    const worktreePath =
      readNonEmptyString(workspaceRecord.providerRef) ??
      readNonEmptyString(workspaceRecord.cwd) ??
      readNonEmptyString(executionWorkspace.worktreePath) ??
      readNonEmptyString(executionWorkspace.cwd);
    const expectedBranchName =
      readNonEmptyString(workspaceRecord.branchName) ??
      readNonEmptyString(executionWorkspace.branchName);
    if (!worktreePath || !expectedBranchName) return null;

    const inspection = await inspectManagedGitWorktreeBranch({
      worktreePath,
      expectedBranchName,
    });
    return { workspaceRecord, inspection };
  };
  const recordWorkspaceFinalize = async (
    status: "succeeded" | "failed",
    metadata?: Record<string, unknown>,
    restore?: () => Promise<void>,
  ) => {
    if (adapterFinalizeOutcome) return;
    const workspaceRecord = pluginWorkspaceFinalizationRecord ??
      ((status === "succeeded" || persistedExecutionWorkspace?.providerType === "plugin") && persistedExecutionWorkspace?.id
        ? await executionWorkspacesSvc.getStoredById(agent.companyId, persistedExecutionWorkspace.id).catch(error => {
            if (persistedExecutionWorkspace.providerType === "plugin") pluginWorkspacePlacementFailed = true;
            throw error;
          })
        : persistedExecutionWorkspace);
    const plan = pluginWorkspaceFinalizationPlan ??= workspaceRecord
      ? await resolvePluginWorkspaceFinalization(db, workspaceRecord, { runId: run.id, agentId: agent.id })
        .catch(error => { pluginWorkspacePlacementFailed = true; throw error; })
      : undefined;
    if (plan) pluginWorkspaceFinalizationRecord = workspaceRecord;
    const pluginWorkspaceTaskLease = plan?.kind === "finalize" ? plan.taskLease : undefined;
    await workspaceOperationRecorder.recordOperation({
      phase: "workspace_finalize", cwd: executionWorkspace.cwd,
      metadata: { adapterType: agent.adapterType, executionTargetKind: executionTarget?.kind ?? "local",
        ...(pluginWorkspaceTaskLease ? { pluginWorkspaceTaskLease } : {}),
        ...(restore ? { owningService: "native_workspace_finalizer" } : {}), ...metadata },
      run: async () => {
        await restore?.();
        let finalizeBranchMetadata: Record<string, unknown> | null = null;
        let finalizeBranchRepairMetadata: Record<string, unknown> | null =
          null;
        if (status === "succeeded") {
          const branchInspection = await inspectFinalizeWorkspaceBranch(workspaceRecord, plan);
          if (branchInspection) {
            let inspection = branchInspection.inspection;
            const initialManagedGitWorktreeBranch =
              formatManagedGitWorktreeBranchInspection(inspection);
            if (
              !inspection.valid &&
              inspection.reasonCode === "branch_mismatch" &&
              inspection.repoRoot
            ) {
              let repairedExpectedBranchName = inspection.expectedBranchName;
              try {
                const coherence = await ensureGitWorktreeBranchCoherent({
                  db,
                  repoRoot: inspection.repoRoot,
                  worktreePath: inspection.worktreePath,
                  expectedBranchName: inspection.expectedBranchName,
                  actualBranchName: inspection.actualBranchName,
                  sourceIssue: issueRef
                    ? {
                        id: issueRef.id,
                        identifier: issueRef.identifier,
                        title: issueRef.title,
                        workMode: issueRef.workMode,
                      }
                    : null,
                  executionWorkspaceId: branchInspection.workspaceRecord.id,
                  heartbeatRunId: run.id,
                  enableWorkspaceBranchReconcileForward:
                    resolvedInstanceSettings.experimental
                      .enableWorkspaceBranchReconcileForward,
                  enableWorkspaceDirtyQuarantineRepair:
                    resolvedInstanceSettings.experimental
                      .enableWorkspaceDirtyQuarantineRepair,
                  persistForwardReconcile: false,
                  reconcileOperationPhase: "workspace_finalize",
                  recorder: workspaceOperationRecorder,
                });
                if (
                  coherence.branchName &&
                  coherence.branchName !==
                    branchInspection.workspaceRecord.branchName
                ) {
                  repairedExpectedBranchName = coherence.branchName;
                  executionWorkspace.branchName = coherence.branchName;
                  executionWorkspace.warnings.push(...coherence.warnings);
                }
              } catch (repairErr) {
                const workspaceValidationFailure =
                  isWorkspaceValidationFailure(repairErr) ? repairErr : null;
                finalizeBranchMetadata = {
                  executionWorkspaceId: branchInspection.workspaceRecord.id,
                  ...initialManagedGitWorktreeBranch,
                };
                finalizeBranchRepairMetadata = {
                  attempted: true,
                  succeeded: false,
                  initial: initialManagedGitWorktreeBranch,
                  reason:
                    repairErr instanceof Error
                      ? repairErr.message
                      : String(repairErr),
                };
                await workspaceOperationRecorder.recordOperation({
                  phase: "workspace_finalize",
                  cwd: executionWorkspace.cwd,
                  metadata: {
                    adapterType: agent.adapterType,
                    executionTargetKind: executionTarget?.kind ?? "local",
                    ...metadata,
                    managedGitWorktreeBranch: finalizeBranchMetadata,
                    managedGitWorktreeBranchRepair:
                      finalizeBranchRepairMetadata,
                    ...(workspaceValidationFailure?.resultJson
                      ? {
                          workspaceValidation:
                            workspaceValidationFailure.resultJson
                              .workspaceValidation ??
                            workspaceValidationFailure.resultJson,
                        }
                      : {}),
                  },
                  run: async () => ({
                    status: "failed",
                    stderr: `Managed git worktree branch check failed: ${repairErr instanceof Error ? repairErr.message : String(repairErr)}\n`,
                  }),
                });
                adapterFinalizeOutcome = "failed";
                throw repairErr;
              }

              const repairedInspection =
                await inspectManagedGitWorktreeBranch({
                  worktreePath: inspection.worktreePath,
                  expectedBranchName: repairedExpectedBranchName,
                  repoRoot: inspection.repoRoot,
                });
              finalizeBranchRepairMetadata = {
                attempted: true,
                succeeded: repairedInspection.valid,
                initial: initialManagedGitWorktreeBranch,
                repaired:
                  formatManagedGitWorktreeBranchInspection(
                    repairedInspection,
                  ),
              };
              inspection = repairedInspection;
            }

            const managedGitWorktreeBranch =
              formatManagedGitWorktreeBranchInspection(inspection);
            finalizeBranchMetadata = {
              executionWorkspaceId: branchInspection.workspaceRecord.id,
              ...managedGitWorktreeBranch,
            };
            if (!inspection.valid) {
              const workspaceValidationFingerprint =
                fingerprintFinalizeWorkspaceBranchValidation({
                  issueId: issueRef?.id ?? null,
                  executionWorkspaceId: branchInspection.workspaceRecord.id,
                  inspection: managedGitWorktreeBranch,
                });
              await workspaceOperationRecorder.recordOperation({
                phase: "workspace_finalize",
                cwd: executionWorkspace.cwd,
                metadata: {
                  adapterType: agent.adapterType,
                  executionTargetKind: executionTarget?.kind ?? "local",
                  ...metadata,
                  managedGitWorktreeBranch: finalizeBranchMetadata,
                  ...(finalizeBranchRepairMetadata
                    ? {
                        managedGitWorktreeBranchRepair:
                          finalizeBranchRepairMetadata,
                      }
                    : {}),
                },
                run: async () => ({
                  status: "failed",
                  stderr: `Managed git worktree branch check failed: ${inspection.reason ?? "unknown branch mismatch"}\n`,
                }),
              });
              adapterFinalizeOutcome = "failed";
              throw new WorkspaceValidationFailure(
                `Execution workspace ${branchInspection.workspaceRecord.id} expected git worktree branch "${inspection.expectedBranchName}" at "${inspection.worktreePath}", but ${inspection.reason ?? "the checked-out branch could not be verified"}. Record a sanctioned execution-workspace branch transition or restore the workspace branch before completing the run.`,
                {
                  workspaceValidation: {
                    reason: "git_worktree_branch_incoherence",
                    fingerprint: workspaceValidationFingerprint,
                    adapterType: agent.adapterType,
                    issueId: issueRef?.id ?? null,
                    issueIdentifier: issueRef?.identifier ?? null,
                    persistedExecutionWorkspaceId:
                      branchInspection.workspaceRecord.id,
                    executionWorkspaceCwd: executionWorkspace.cwd,
                    managedGitWorktreeBranch: finalizeBranchMetadata,
                  },
                },
              );
            }
          }
        }
        return { status, metadata: {
          ...(pluginWorkspaceFinalization ? { pluginWorkspace: pluginWorkspaceFinalization } : {}),
          ...(finalizeBranchMetadata ? { managedGitWorktreeBranch: finalizeBranchMetadata } : {}),
          ...(finalizeBranchRepairMetadata ? { managedGitWorktreeBranchRepair: finalizeBranchRepairMetadata } : {}),
        } };
      },
    });
    // Only mark the outcome after the row landed, so a transient write
    // failure on the succeeded path can still be recovered by recording
    // finalize=failed from the catch path below.
    adapterFinalizeOutcome = status;
  };

  const producerOwnsUsage = usesNativeUsageDelivery({
    runnerd: nativeRuntimeResolution.kind === "native" && agent.adapterType === "pilibala_runner",
    remote: executionTarget?.kind === "remote", provider: nativeExecution?.provider,
  });
  const usageRecorder = producerOwnsUsage ? undefined : await measureRunPhase("execution.usage_startup", () =>
    createRunUsageRecorder(db, { companyId: run.companyId, runId: run.id, adapterType: agent.adapterType }));
  input.effects.onUsageCaptureReady(usageRecorder?.persistFailure ?? (async () => {}));
  let adapterResult: AdapterExecutionResult;
  const runGoalControlRequestId = readNonEmptyString(
    context.goalControlRequestId,
  );
  // The runner posts its accepted result before it returns. Keep the recovery
  // workers off this run until this heartbeat has finished it.
  const releaseLiveNativeFinalization = nativeRuntimeResolution.kind === "native"
    ? reserveLiveNativeFinalization(db, { companyId: run.companyId, runId: run.id, issueId: issueRef?.id })
    : undefined;
  try {
    if (nativeRuntimeResolution.kind === "native") {
      if (!nativeExecution || !nativeRunnerInstanceId)
        throw new Error("native_runtime_selection_not_persisted");
      const expectedNativeMcpDigest =
        "runtimeContext" in nativeExecution &&
        nativeExecution.runtimeContext.mcp.bindingId
          ? nativeExecution.runtimeContext.mcp.digest
          : null;
      const nativeMcpServers = "homeMode" in nativeExecution && nativeExecution.homeMode === "preconfigured" ? [] : await measureRunPhase("execution.mcp_handoff", () => buildPilibalaRuntimeMcpServers({
        db,
        agent,
        runId: run.id,
        expectedAssignmentDigest: expectedNativeMcpDigest,
      }));
      if ("runtimeContext" in nativeExecution) {
        if (nativeMcpServers.length > 1)
          throw new Error(
            "native MCP realization must produce one aggregate gateway",
          );
        const server = nativeMcpServers[0] ?? null;
        const digest = server?.connectionId.startsWith("assignment:")
          ? server.connectionId.slice("assignment:".length)
          : null;
        if (digest && digest !== expectedNativeMcpDigest) {
          throw new Error("native MCP assignment digest mismatch");
        }
      }
      const nativeMcpServer = nativeMcpServers[0] ?? null;
      let sessionGoalControl = parseNativeSessionGoalControl(
        context.runnerGoalControl,
      );
      if (runGoalControlRequestId && !sessionGoalControl) {
        throw new Error("session_goal_control_payload_invalid");
      }
      // A hard restart replays the heartbeat context, not a new user
      // action. Do not repeat a completed create/replace/edit (which
      // could reactivate or clear a goal that finished while detached).
      const completedGoalControl =
        sessionGoalControl !== null &&
        taskKey !== null &&
        (await isRunnerGoalActionCompleted(
          db,
          {
            companyId: agent.companyId,
            agentId: agent.id,
            issueId: taskKey,
          },
          sessionGoalControl.requestId,
        ));
      if (completedGoalControl) sessionGoalControl = null;
      // Goal checkpoints already publish their task session. Goal-less turns
      // need the same durable pointer before cleanup can delay host completion.
      const taskSessionPublication = taskKey && !sessionGoalControl &&
        context.resumeSessionGoalHeartbeat !== true && !completedGoalControl
        ? {
            taskKey,
            adapterType: agent.adapterType,
            sessionParamsJson: attachPilibalaSessionMetadataToSessionParams(
              { ...runtimeSessionParamsForAdapter, cwd: executionWorkspace.cwd },
              configuredModel,
              sessionConfigMetadata,
            ),
          }
        : undefined;
      input.effects.onTaskSessionPublicationReady(taskSessionPublication);
      const nativeDispatchAtMs = Date.now();
      const runCreatedAtMs = run.createdAt.getTime();
      const runStartedAtMs = (run.startedAt ?? run.createdAt).getTime();
      const wakeComments = Array.isArray(
        parseObject(context.pilibalaWake).comments,
      )
        ? (parseObject(context.pilibalaWake).comments as unknown[])
        : [];
      const wakeIngressSpan = buildNativeWakeIngressSpan({
        runCreatedAtMs,
        wakeComments,
        attestedQuestionResponseAtMs,
      });
      if (wakeIngressSpan)
        nativeRunnerPreparationSpans.unshift(wakeIngressSpan);
      // Named preparation phases (workspace, configuration, runner staging)
      // that ran before dispatch, as run-log spans under task.prepare.
      nativeRunnerPreparationSpans.push(...drainRunPreparationPhases(run.id).map(phase => ({
        name: phase.name, startedAtMs: phase.startedAtMs, endedAtMs: phase.endedAtMs,
        ...(phase.outcome === "failed" ? { outcome: "failed" as const } : {}),
      })));
      nativeRunnerPreparationSpans.push(
        ...buildNativeHeartbeatPreparationSpans({
          runCreatedAtMs,
          runStartedAtMs,
          attemptStartedAtMs,
          environmentAcquireStartedAtMs,
          environmentRealizeEndedAtMs,
          nativeDispatchAtMs,
        }),
      );
      const outputSecretStore = createRunOutputSecretStore(db);
      await outputSecretStore.registerAll(run.companyId, run.id,
        identityRedactor.secretSources.filter((value) => secretOutputForms([value]).length > 0));
      identityRedactor.addSecretValues(await outputSecretStore.valuesForRun(run.companyId, run.id));
      const stopCleanup = runOptions.nativeRestartRecovery?.kind === "reattach_remote_runner"
        && await readClaimedNativeStopRecovery(db, run, runOptions.nativeLeaseOwner);
      const guardedDispatch =
        await dispatchWithTiming(
          (markDispatchStarted) => {
            return executePilibalaNativeSession({
              casesEnabled: context.pilibalaCasesEnabled === true,
              responsibilitiesEnabled: context.pilibalaResponsibilitiesEnabled === true,
              db,
              execution: nativeExecution,
              observability,
              getFreshSessionHandoff: getNativeFreshSessionHandoff,
              refreshTools: context.refreshTools === true,
              toolRefreshOnResume: input.runtime.toolRefreshOnResume,
              conversationMode: isConversation(issueContext),
              turnTimeoutMs: Math.max(0, asNumber(runtimeConfig.timeoutSec, 0)) * 1_000,
              runnerInstanceId: nativeRunnerInstanceId,
              pluginTaskDescription: input.runtime.pluginTaskDescription,
              leaseOwner: runOptions.nativeLeaseOwner,
              restartRecovery: runOptions.nativeRestartRecovery,
              onExecutionLeaseAcquired: runOptions.onNativeExecutionLeaseAcquired,
              backend:
                stopCleanup
                  ? options.nativeSessionBackendFactory?.(nativeExecution, { recoveryPurpose: "stop_cleanup" })
                  : options.nativeSessionBackendFactory?.(nativeExecution),
              useRunnerd: agent.adapterType === "pilibala_runner",
              adapterType: agent.adapterType,
              sessionGoalControl,
              sessionCompaction: readContextCompactionRequest(context),
              resumeSessionGoalHeartbeat:
                context.resumeSessionGoalHeartbeat === true ||
                completedGoalControl,
              taskSessionPublication,
              onGoalCheckpoint: async (snapshot) => {
                if (!taskKey) return;
                const params =
                  attachPilibalaSessionMetadataToSessionParams(
                    {
                      ...runtimeSessionParamsForAdapter,
                      sessionId: snapshot.identity.sessionId,
                      cwd: executionWorkspace.cwd,
                    },
                    configuredModel,
                    sessionConfigMetadata,
                  )!;
                const displayId =
                  snapshot.providerSessionId ?? snapshot.sessionId;
                await upsertTaskSession({
                  companyId: agent.companyId,
                  agentId: agent.id,
                  adapterType: agent.adapterType,
                  taskKey,
                  sessionParamsJson: params,
                  sessionDisplayId: displayId,
                  lastRunId: run.id,
                  lastError: null,
                });
                goalCheckpointSession.current = { params, displayId };
              },
              onLog,
              onPersistedNativeLog: input.output.onPersistedNativeLog,
              onEvent: onAdapterEvent,
              instructionWorkingCopy: nativeInstructionWorkingCopy(),

              onUsage: usageRecorder ? async receipt => { await usageRecorder.capture(receipt); } : undefined,
              preparationSpans: nativeRunnerPreparationSpans,
              // Bootstrap with executable/home discovery while keeping
              // configured provider values and the server-selected
              // workspace boundary authoritative.
              managedGitHub: !useHostGitHub && githubSelection.configured,
              billingIdentity: managedAiRuntime ? { provider: managedAiRuntime.attribution.provider, biller: managedAiRuntime.attribution.provider === "openai" ? resolveManagedOpenAiBilling(managedAiRuntime.config.managedAiRouting)?.biller ?? managedAiRuntime.attribution.provider : managedAiRuntime.attribution.provider, billingType: managedAiRuntime.attribution.method === "subscription" ? "subscription_included" : "metered_api" } : undefined,
              managedAiCredentialIdentity: managedAiRuntime?.identity,
              managedAiAccountIdentity: managedAiRuntime?.sessionIdentity,
              ...(managedAiRuntime && "accountEmail" in managedAiRuntime && typeof managedAiRuntime.accountEmail === "string"
                ? { managedAiAccountEmail: managedAiRuntime.accountEmail } : {}),
              managedAiCredentialWriteback: managedAiRuntime?.credentialWriteback,
              managedAiCredentialHome: resolveManagedAiCredentialHome(managedAiRuntime, nativeExecution.provider),
              outputSecrets: [...identityRedactor.secretSources, ...observabilitySecretValues(observability)],
              dotWorkspaceRoot: nativeExecution.provider.kind === "openai_dot" && resolvedConfig.dotWorkspaceAccess === true ? executionWorkspace.cwd : undefined,
              runnerEnvironment: {
                ...configuredEnvironmentProjection(configuredTaskEnvironment, secretKeys ?? []),
                ...buildNativeProviderEnvironment(
                  adapterEnv,
                  process.env,
                  executionWorkspace.cwd,
                ),
                ...buildAgentIdentityEnv(agentIdentity),
                ...(input.instructions.instructionCopy && isAgentDirectoryCopy(input.instructions.instructionCopy) ? { AGENT_HOME: input.instructions.instructionCopy.executionRoot } : {}),
                ...(nativeMcpServer
                  ? {
                      PILIBALA_NATIVE_MCP_NAME: nativeMcpServer.name,
                      PILIBALA_NATIVE_MCP_URL: nativeMcpServer.url,
                      PILIBALA_NATIVE_MCP_TOKEN: nativeMcpServer.token,
                    }
                  : {}),
                ...(providerTraceCapture
                  ? {
                      PILIBALA_PROVIDER_TRACE_PATH:
                        providerTraceCapture.path,
                      PILIBALA_PROVIDER_TRACE_MAX_BYTES: String(
                        PROVIDER_TRACE_MAX_BYTES,
                      ),
                    }
                  : {}),
              },
              onTaskDispatched: markDispatchStarted,
              runnerExecutionTarget: executionTarget,
              runnerIngressAuthorized: isRunnerIngressAuthorized(
                nativeRuntimeResolution,
              ),
              runnerPublicUrl:
                runtimeEnv.PILIBALA_RUNNER_PUBLIC_URL?.trim() || null,
              runnerCaBundlePath:
                runtimeEnv.PILIBALA_RUNNER_CA_BUNDLE_PATH?.trim() ||
                null,
              runnerRemoteBinaryPath:
                runtimeEnv.PILIBALA_RUNNER_REMOTE_BINARY_PATH?.trim() ||
                null,
              runnerRemoteCodexPath:
                runtimeEnv.PILIBALA_RUNNER_REMOTE_CODEX_PATH?.trim() ||
                null,
              runnerRemoteCodexNpmSpec:
                runtimeEnv.PILIBALA_RUNNER_REMOTE_CODEX_NPM_SPEC?.trim() ||
                null,
              runnerRemoteProviderPackPath:
                runtimeEnv.PILIBALA_RUNNER_REMOTE_PROVIDER_PACK_PATH?.trim() ||
                null,
              stopTaskForReassignment: async (target) => {
                await settleLiveRunnerGoalBeforeInterrupt(db, target);
                if (!target.runId) return;
                const prior = await getRun(target.runId);
                if (!prior || prior.companyId !== target.companyId || prior.agentId !== target.agentId) {
                  throw conflict("Reassignment run binding changed");
                }
                const stopped = await cancelRunInternal(target.runId, "Cancelled for task reassignment", {
                  errorCode: "issue_reassigned", suppressImmediateRecovery: true,
                  resultJson: { reassignmentStopConfirmed: true },
                });
                if (stopped && ["running", "queued", "scheduled_retry"].includes(stopped.status)) {
                  throw conflict("The previous run did not stop; reassignment was not applied");
                }
              },
              enqueueWakeup,
              syncIssueExternalObjects: externalObjectService(db, {
                pluginWorkerManager: options.pluginWorkerManager,
                enabled: async () => (await instanceSettings.getExperimental()).enableExternalObjects === true,
              }).syncIssueSafely,
              onSpawn: async (meta) => {
                markDispatchStarted();
                await persistRunProcessMetadata(run.id, { ...meta, targetKind: executionTarget?.kind ?? "local" });
              },
            });
          },
        );
      if (!guardedDispatch.dispatched) return { dispatched: false };
      input.effects.onNativeDispatchStarted();
      adapterResult = await guardedDispatch.resultPromise;
    } else {
      const interactionId = readNonEmptyString(context.interactionId);
      const legacyQuestionResponse =
        issueRef &&
        interactionId &&
        readNonEmptyString(context.interactionKind) ===
          "ask_user_questions" &&
        readNonEmptyString(context.interactionStatus) === "answered"
          ? await materializeLegacyQuestionResponseWakeProjection({
              db,
              companyId: agent.companyId,
              issueId: issueRef.id,
              runId: run.id,
              agentId: agent.id,
              interactionId,
            })
          : null;
      // Do not write the answer projection back to `context`: legacy
      // adapters need it in their prompt, but the authoritative answers
      // remain on the interaction instead of being duplicated in the
      // heartbeat run snapshot.
      const adapterContext: Record<string, unknown> = {
        ...context,
        ...(legacyQuestionResponse
          ? {
              [PILIBALA_WAKE_PAYLOAD_KEY]: {
                ...parseObject(context[PILIBALA_WAKE_PAYLOAD_KEY]),
                questionResponse: legacyQuestionResponse,
              },
            }
          : {}),
      };
      const runtimeTools = createAdapterRuntimeToolAccess({
        agentId: agent.id,
        companyId: agent.companyId,
        runId: run.id,
        responsibleUserId: run.responsibleUserId,
      });
      if (!runtimeTools) {
        logger.warn(
          {
            companyId: agent.companyId,
            agentId: agent.id,
            runId: run.id,
          },
          "runtime connection tools could not be delivered",
        );
      }
      const runtimeMcpServers = await buildPilibalaRuntimeMcpServers({
        db,
        agent,
        runId: run.id,
      });
      const runtimeToolDelivery =
        adapter.runtimeToolDelivery ?? "invocation_context";
      if (runtimeTools && runtimeToolDelivery === "native_mcp") {
        runtimeMcpServers.unshift({
          name: "Pilibala connections",
          url: runtimeTools.mcpEndpoint,
          token: runtimeTools.bearerToken,
          connectionId: "pilibala-runtime-tools",
        });
      }
      if (authToken && configuredPilibalaApiBaseUrl() && issueRef) {
        runtimeMcpServers.unshift({ name: "Pilibala projects", url: `${pilibalaApiBaseUrl()}/api/mcp/project-tools`,
          token: authToken, connectionId: "pilibala-project-tools" });
      }
      const runtimeMcp = createAdapterRuntimeMcpAccess(runtimeMcpServers);
      if (runtimeTools && runtimeToolDelivery === "invocation_context") {
        adapterContext.pilibalaRuntimeTools = runtimeTools;
      }
      const managedMcpConfig = await measureRunPhase("execution.mcp_handoff", () => createManagedMcpRunConfig({
        db,
        agent,
        runId: run.id,
        config: runtimeConfig,
        projectId: issueRef?.projectId ?? null,
        issueId: issueRef?.id ?? null,
      }));
      if (managedMcpConfig) {
        adapterContext.pilibalaManagedMcp = managedMcpConfig;
      }
      const guardedDispatch =
        await dispatchWithTiming(
          (markDispatchStarted) => {
            input.effects.onLegacyAdapterEntered();
            return withAdapterExecutionPhase(executionPhaseContext, "adapter_execution", () => adapter.execute({
              getFreshSessionHandoff,
              agentIdentity,
              observability,
              runId: run.id,
              agent,
              runtime: runtimeForAdapter,
              config: runtimeConfig,
              context: adapterContext,
              executionContinuation: executionContinuation ?? null,
              runtimeCommandSpec:
                adapter.getRuntimeCommandSpec?.(runtimeConfig) ?? null,
              executionTarget,
              executionTransport: remoteExecution
                ? {
                    remoteExecution: remoteExecution as unknown as Record<
                      string,
                      unknown
                    >,
                  }
                : undefined,
              runtimeMcp,
              runtimeTools,
              onLog,
              onMeta: onAdapterMeta,
              onEvent: onAdapterEvent,
              onToolApproval: (request) =>
                awaitBoardToolApproval(db, {
                  companyId: agent.companyId,
                  agentId: agent.id,
                  agentName: agent.name,
                  runId: run.id,
                  issueId: issueRef?.id ?? null,
                  issueIdentifier: issueRef?.identifier ?? null,
                  workspaceCwd: executionWorkspace.cwd ?? null,
                  // AMB-560: the run's ephemeral scratch roots (the platform
                  // run scratch dir merged into the runtime env by
                  // buildHeartbeatRunScratchEnv, plus deployment-configured
                  // extras). Writes confined to them auto-consent.
                  ephemeralScratchRoots: collectEphemeralScratchRoots(parseObject(runtimeConfig.env)),
                }, request),
              onExternalRunCreated: async (info) => {
                // AMB-16: persist the provider-side run id as soon as it
                // exists so stop/reconciliation can target the exact remote
                // run even after a Pilibala restart. A failed write is
                // logged and never fails the run.
                try {
                  await persistExternalRunId(db, {
                    companyId: agent.companyId,
                    runId: run.id,
                  }, info);
                } catch (error) {
                  await onLog("stderr", `[heartbeat] external run id persist failed: ${error instanceof Error ? error.message : String(error)}\n`);
                }
              },
              onUsage: usageRecorder ? async receipt => { await usageRecorder.capture(receipt); } : undefined,
              onExecutionPhase: executionControl.phases.enter,
              startupTraceContext: getStartupTraceContext(),
              onRuntimeProgress: async (progress) => {
                await recordCurrentHeartbeatRunRuntimeProgress(
                  run,
                  progress,
                  issueId,
                );
              },
              onProviderStopped: collectStoppedInstructions,
              onDispatch: markDispatchStarted,
              signal: executionControl.controller.signal,
              ...(executionTarget?.kind === "remote" && executionTarget.transport === "sandbox" ? {
                stopRemoteStartup: async () => {
                  // Scope comes from the running host invocation, never agent
                  // config. Keep adapter ownership until setup has unwound.
                  if (!executionControl.controller.signal.aborted) {
                    throw new Error("Remote startup stop requires a cancelled run");
                  }
                  const release = await envOrchestrator.releaseForRun({
                    heartbeatRunId: run.id,
                    companyId: agent.companyId,
                    agentId: agent.id,
                    status: "released",
                    providerResourceDisposition: "stop_and_retain",
                    cancelActiveWork: true,
                  });
                  if (release.errors.length || !await remoteExecutionHasStopped(db, agent.companyId, run.id)) {
                    throw new Error("Could not verify remote startup stopped");
                  }
                },
              } : {}),
              onCancellationReady: async () => {
                await registerAdapterExecutionControl(run.id, executionControl);
                const current = await getRun(run.id);
                if (!current || isHeartbeatRunTerminalStatus(current.status)) {
                  executionControl.controller.abort(new Error("Run stopped before provider startup"));
                }
              },
              onSpawn: async (meta) => {
                markDispatchStarted();
                await persistRunProcessMetadata(run.id, {
                  pid: meta.pid,
                  processGroupId:
                    "processGroupId" in meta &&
                    typeof meta.processGroupId === "number"
                      ? meta.processGroupId
                      : null,
                  startedAt: meta.startedAt,
                  // A sandbox runner's spawn metadata names a sandbox PID.
                  targetKind: executionTarget?.kind ?? "local",
                });
              },
              authToken: authToken ?? undefined,
            }));
          },
        );
      if (!guardedDispatch.dispatched) return { dispatched: false };
      adapterResult = await guardedDispatch.resultPromise;
    }
    adapterResult = identityRedactor.redact(adapterResult);
    if (run.runtimeMode === "legacy" && hasWorkspaceRestoreFailure(adapterResult.resultJson)
        && executionTarget?.kind === "remote" && executionTarget.transport === "sandbox") {
      const requiredWorkspaceRestoreEvidence = {
        workspaceRestoreFailure: adapterResult.resultJson!.workspaceRestoreFailure,
        ...(adapterResult.resultJson?.workspaceRestoreDiagnostic ? { workspaceRestoreDiagnostic: adapterResult.resultJson.workspaceRestoreDiagnostic } : {}),
      };
      input.effects.onWorkspaceRestoreFailure(requiredWorkspaceRestoreEvidence);
      // Retention is the fallback even if recording this receipt fails.
      input.effects.onProviderResourceDisposition("stop_and_retain");
      if (workspaceRestoreSource === null) throw new Error("legacy_workspace_restore_source_unavailable");
      await recordLegacyWorkspaceRestoreFailure(db, run, requiredWorkspaceRestoreEvidence, workspaceRestoreSource);
    }
    for (const stream of ["stdout", "stderr"] as const) {
      const tail = identityRedactor.finish(stream);
      if (tail) await appendIdentityRedactedLog(stream, tail);
    }
    const instructionSave = input.instructions.getInstructionSave();
    if (instructionSave) adapterResult.resultJson = { ...adapterResult.resultJson, instructionSave };

    if (parseObject(adapterResult.executionRecovery).providerWorkStarted !== false) {
      if (usageRecorder) {
        const captured = await measureRunPhase("execution.usage", () => usageRecorder.complete(adapterResult));
        adapterResult = { ...adapterResult, ...captured, usageComplete: captured.complete };
      } else {
        const accepted = await measureRunPhase("execution.usage", () => readAcceptedRunUsageCheckpoint(db, { companyId: run.companyId, runId: run.id }));
        adapterResult = { ...adapterResult, ...accepted, usageComplete: accepted?.complete ?? false,
          ...(!accepted ? { costStatus: "unpriced" as const } : {}) };
      }
    } else {
      // Stop may already own the terminal result. Preserve its metadata
      // while durably recording the proof needed to release admission.
      await db.update(heartbeatRuns).set({ costAccountingPending: true,
        usageJson: sql`coalesce(${heartbeatRuns.usageJson}, '{}'::jsonb) || '{"accountingProviderWorkStarted":false}'::jsonb`,
      }).where(and(eq(heartbeatRuns.id, run.id), isNull(heartbeatRuns.costAccountedAt)));
    }
    adapterResult = applyWorkspaceRestoreFailure(adapterResult);
    // A returned result can include a failed restore. Keep the workspace
    // barrier closed until required files have been restored.
    // If recording the barrier itself fails, propagate as a run failure
    // rather than silently leaving dependents stranded behind a missing
    // finalize row.
    const completeWorkspace = async (ownership?: NativeWorkspaceFinalizationOwnership) => {
      try {
        if (remoteWorkspaceAuthority && persistedExecutionWorkspace) {
          if (!ownership || !executionTarget) throw new Error("remote_workspace_ownership_required");
          const current = await executionWorkspacesSvc.getStoredById(agent.companyId, persistedExecutionWorkspace.id);
          const authority = readRemoteWorkspaceAuthority(current?.metadata);
          const lease = authority?.location
            ? await environmentService(db).getLeaseById(authority.location.leaseId) : null;
          if (!current || !lease || lease.companyId !== run.companyId || lease.heartbeatRunId !== run.id) {
            throw new Error("workspace_sync_out_unrecoverable");
          }
          await recordWorkspaceFinalize("succeeded", { owningService: "native_workspace_finalizer", storage: "remote" },
            async () => { await saveRemoteWorkspace({ db, workspace: current, runId: run.id, lease,
              target: executionTarget, assertOwned: ownership.assertHeld }); });
        }
        if (nativeWorkspaceSync) {
          const exported = await db.select({ id: workspaceOperations.id }).from(workspaceOperations).where(and(
            eq(workspaceOperations.companyId, run.companyId),
            eq(workspaceOperations.heartbeatRunId, run.id),
            eq(workspaceOperations.phase, "workspace_finalize"),
            eq(workspaceOperations.status, "succeeded"),
          )).limit(1);
          if (exported.length) adapterFinalizeOutcome = "succeeded";
          else await recordWorkspaceFinalize(hasWorkspaceRestoreFailure(adapterResult.resultJson) ? "failed" : "succeeded", undefined,
            async () => { await measureRunPhase("execution.workspace_finalize", () => restoreNativeWorkspaceBestEffort({
              db, runId: run.id, assertOwnership: ownership?.assertHeld,
              restore: () => nativeWorkspaceSync!.restoreWorkspace(ownership?.assertHeld),
            })); });
        }
        await ownership?.assertHeld();
        await writeExecutionControl(db, DELIVERY_QUEUES.executionFinalization, tx => tx
          .update(heartbeatRuns)
          .set({ executionControlDeadlineAt: new Date(Date.now() + 60_000) })
          .where(
            and(
              eq(heartbeatRuns.id, run.id),
              eq(heartbeatRuns.status, "running"),
            ),
          ), { companyId: run.companyId, runId: run.id });
        const workspaceFinalizeStatus = hasWorkspaceRestoreFailure(adapterResult.resultJson) ? "failed" : "succeeded";
        await recordWorkspaceFinalize(workspaceFinalizeStatus);
        if (adapterResult.nativeFinalization) {
          adapterResult.nativeFinalization.workspaceFinalizeStatus =
            workspaceFinalizeStatus;
          try {
            const finalized = await measureRunPhase("execution.native_finalize", () => finalizeNativeRun({
              db,
              runId: run.id,
              workspaceFinalizeStatus,
              preserveProviderAttempt: Boolean(nativeWorkspaceSync || remoteWorkspaceAuthority),
            }));
            await dispatchPendingNativeStatusWakeups({
              companyId: run.companyId,
            });
            if (finalized.phase === "committed") {
              await nativeWorkspaceSync?.cleanup();
            }
          } catch (finalizeErr) {
            logger.warn(
              { err: finalizeErr, runId: run.id },
              "native result persisted but finalization did not apply; the reconciliation loop will retry",
            );
          }
        }
      } catch (error) {
        if (ownership) {
          await ownership.assertHeld();
          await recordWorkspaceFinalize("failed");
        }
        throw error;
      }
    };
    if (nativeWorkspaceSync || remoteWorkspaceAuthority) {
      const owned = await measureRunPhase("execution.workspace_ownership", () => withNativeWorkspaceFinalizationOwnership({
        db, companyId: run.companyId, runId: run.id, liveHeartbeat: true,
        ...(remoteWorkspaceAuthority && nativeRuntimeResolution.kind !== "native" && persistedExecutionWorkspace
          ? { remoteWorkspaceId: persistedExecutionWorkspace.id } : {}),
      }, completeWorkspace));
      if (!owned.acquired) throw new NativeWorkspaceFinalizationBusyError();
    } else {
      await completeWorkspace();
    }
  } catch (adapterErr) {
    if (adapterErr instanceof NativeCancellationPendingRecoveryError) {
      // Durable cancellation is settled by the outer recovery handler;
      // it does not imply a failed workspace or a persisted run result.
      throw adapterErr;
    }
    if (adapterErr instanceof NativeWorkspaceFinalizationBusyError
      || adapterErr instanceof NativeWorkspaceFinalizationOwnershipLostError) {
      input.effects.onNativeWorkspaceFinalizeScheduled();
      throw adapterErr;
    }
    if (adapterErr instanceof NativeControllerDetachedForRestartError) {
      // Preserve the provider and its run for the new controller. This
      // also keeps generic teardown from terminalizing/releasing its lease.
      input.effects.onNativeSessionResumeScheduled();
      preserveRunGatewayTokens = true;
      throw adapterErr;
    }
    if (adapterErr instanceof NativeControllerRecoveryWaitingError) {
      input.effects.onNativeSessionResumeScheduled();
      throw new NativeSessionResumeScheduledError(adapterErr);
    }
    if (adapterErr instanceof NativeRunnerOwnershipUnverifiedError) {
      input.effects.onNativeOwnershipHeld();
      throw adapterErr;
    }
    if (nativeRuntimeResolution.kind === "native" && (nativeWorkspaceSync?.reference.state === "prepared" || remoteWorkspaceAuthority?.dirty)
      && !(nativeExecution && "access" in nativeExecution.workspace && nativeExecution.workspace.access === "none")) {
      input.effects.onProviderResourceDisposition("stop_and_retain");
    }
    try {
      await writeExecutionControl(db, DELIVERY_QUEUES.executionFinalization, tx => tx
        .update(heartbeatRuns)
        .set({ executionControlDeadlineAt: new Date(Date.now() + 60_000) })
        .where(
          and(
            eq(heartbeatRuns.id, run.id),
            eq(heartbeatRuns.status, "running"),
          ),
        ), { companyId: run.companyId, runId: run.id });
    } catch (writeError) {
      if (adapterErr instanceof NativeStartupCleanupPendingError) throw adapterErr;
      throw writeError;
    }
    if (adapterErr instanceof NativeStartupCleanupPendingError) throw adapterErr;
    if (
      issueRef &&
      context.resumeSessionGoalHeartbeat === true &&
      !runGoalControlRequestId
    ) {
      await blockRunnerGoalRecovery(
        db,
        {
          companyId: run.companyId,
          issueId: issueRef.id,
          agentId: agent.id,
          adapterType: agent.adapterType,
        },
        "provider_session_goal_recovery_failed",
      ).catch(() => undefined);
    }
    if (issueRef && runGoalControlRequestId) {
      await failRunnerGoalAction(
        db,
        {
          companyId: run.companyId,
          issueId: issueRef.id,
          agentId: agent.id,
          adapterType: agent.adapterType,
        },
        runGoalControlRequestId,
        adapterErr instanceof Error
          ? identityRedactor.redact(adapterErr.message)
          : "session_goal_control_failed",
      ).catch(() => undefined);
    }
    const nativeResumeScheduled =
      nativeRuntimeResolution.kind === "native"
        ? await db
            .select({
              phase: nativeRunFinalizations.phase,
              resultId: nativeRunFinalizations.resultId,
            })
            .from(nativeRunFinalizations)
            .where(eq(nativeRunFinalizations.runId, run.id))
            .limit(1)
            .then(
              (rows) =>
                rows[0]?.phase === "retryable_failure" &&
                rows[0]?.resultId === null,
            )
        : false;
    const failedAttachment = describeFailedAttachment(adapterErr instanceof Error ? adapterErr.message : null);
    if (failedAttachment) await Promise.resolve(onLog("stderr", `[pilibala] ${failedAttachment}\n`)).catch(() => undefined);
    if (nativeResumeScheduled) {
      input.effects.onNativeSessionResumeScheduled();
      const failedAttachment = describeFailedAttachment(adapterErr instanceof Error ? adapterErr.message : null);
      if (failedAttachment) await Promise.resolve(onLog("stderr", `[pilibala] ${failedAttachment}\n`)).catch(() => undefined);
      throw new NativeSessionResumeScheduledError(adapterErr);
    }
    // Adapter (or its restore finally) threw — or the finalize record
    // write itself threw. Either way the workspace may be in a partial
    // state. Best-effort record finalize=failed so the dependent readiness
    // check keeps the gate closed instead of waking on stale local state,
    // and surface the original error to the caller.
    // The control code can be a fencing label; the closed diagnostic says
    // what actually failed after an accepted result (no provider text).
    const postResultFailure = readNativePostResultFailureDiagnostic(adapterErr);
    // A runner that could not prove suspension after an accepted result left a
    // local workspace untouched: there is nothing to copy back. Settle the
    // accepted result instead of failing the run over runner bookkeeping.
    // Rebuild the accepted result before writing any finalize status: only a
    // proven, complete accepted result may record workspace finalization as
    // succeeded.
    let acceptedResult = nativeRuntimeResolution.kind === "native"
      && postResultFailure?.category === "runner_settlement_incomplete"
      && !nativeWorkspaceSync && !remoteWorkspaceAuthority
      ? await (async () => {
          const resultId = await db.select({ resultId: nativeRunFinalizations.resultId }).from(nativeRunFinalizations)
            .where(eq(nativeRunFinalizations.runId, run.id)).limit(1).then(rows => rows[0]?.resultId ?? null);
          return resultId ? acceptedNativeAdapterResult(db, {
            runId: run.id, companyId: run.companyId, resultId,
            model: nativeExecution?.provider.model ?? null, driverKind: nativeExecution?.session.driverKind ?? "unknown",
            postResultFailure: postResultFailure!,
          }) : null;
        })().catch((readErr: unknown) => {
          logger.warn({ err: readErr, runId: run.id }, "accepted native result could not be read; keeping the failure path");
          return null;
        })
      : null;
    let settleAcceptedResult = acceptedResult !== null;
    try {
      await recordWorkspaceFinalize(settleAcceptedResult ? "succeeded" : "failed", settleAcceptedResult
        ? { runnerSettlementDiagnostic: postResultFailure }
        : {
            errorMessage: identityRedactor.redact(
              adapterErr instanceof Error
                ? adapterErr.message
                : String(adapterErr),
            ),
            ...(postResultFailure ? { failureDiagnostic: postResultFailure } : {}),
          });
    } catch (recordErr) {
      logger.warn(
        {
          err: recordErr,
          runId: run.id,
          executionWorkspaceId: persistedExecutionWorkspace?.id ?? null,
        },
        "failed to record workspace_finalize=failed operation; dependents may remain gated",
      );
    }
    // Settle only when the workspace finalization record itself succeeded. A
    // failed branch or plugin workspace check keeps the failure path.
    if (adapterFinalizeOutcome !== "succeeded") { settleAcceptedResult = false; acceptedResult = null; }
    if (nativeRuntimeResolution.kind === "native") {
      const proposedResult = await db
        .select({ resultId: nativeRunFinalizations.resultId })
        .from(nativeRunFinalizations)
        .where(eq(nativeRunFinalizations.runId, run.id))
        .limit(1)
        .then((rows) => rows[0]?.resultId ?? null);
      if (proposedResult && (nativeWorkspaceSync || remoteWorkspaceAuthority || pluginWorkspacePlacementFailed ||
          (pluginWorkspaceFinalizationPlan?.kind === "finalize" && pluginWorkspaceFinalizationPlan.taskLease))) {
        const workspaceFailureMessage =
          adapterErr instanceof Error ? adapterErr.message : "";
        const unrecoverable =
          workspaceFailureMessage ===
            "workspace_sync_out_unrecoverable" ||
          workspaceFailureMessage.includes("daytona_sandbox_not_found");
        const failure = await recordNativeFinalizationFailure({
          db,
          runId: run.id,
          error: new Error(
            unrecoverable
              ? "native_workspace_sync_out_unrecoverable"
              : "native_workspace_sync_out_failed",
          ),
          projectRunStatus: true,
          failureScope: "workspace",
          permanent: unrecoverable,
          failureCause: postResultFailure
            ? `native_post_result_failure: category=${postResultFailure.category}`
            : remoteWorkspaceFailureCause(adapterErr),
        });
        input.effects.onNativeWorkspaceFinalizeScheduled();
        throw new NativeWorkspaceFinalizeScheduledError(
          adapterErr,
          failure.phase === "terminal_failure",
          unrecoverable
            ? "workspace_sync_out_unrecoverable"
            : "workspace_sync_out_failed",
        );
      }
      if (settleAcceptedResult && acceptedResult) {
        // Finalize exactly as a returned result would, then let the ordinary
        // completion path settle the run, session, accounting and agent.
        await onLog("stderr", "[pilibala] runner settlement was incomplete after the result was accepted; finalizing the accepted result\n")
          .catch(() => undefined);
        try {
          await measureRunPhase("execution.native_finalize", () => finalizeNativeRun({
            db, runId: run.id, workspaceFinalizeStatus: "succeeded",
          }));
          await dispatchPendingNativeStatusWakeups({ companyId: run.companyId });
        } catch (finalizeErr) {
          logger.warn(
            { err: finalizeErr, runId: run.id },
            "native result persisted but finalization did not apply; the reconciliation loop will retry",
          );
        }
        return { dispatched: true, adapterResult: acceptedResult };
      }
      if (proposedResult) {
        try {
          await measureRunPhase("execution.native_finalize", () => finalizeNativeRun({
            db,
            runId: run.id,
            workspaceFinalizeStatus: "failed",
          }));
          await dispatchPendingNativeStatusWakeups({
            companyId: run.companyId,
          });
        } catch (finalizeErr) {
          logger.warn(
            { err: finalizeErr, runId: run.id },
            "native result could not be marked workspace_failed; the reconciliation loop will retry persisted results",
          );
        }
      }
    }
    throw adapterErr;
  } finally {
    // Never throws, so a failed cleanup below cannot keep the workers waiting.
    await releaseLiveNativeFinalization?.();
    try {
      if (!preserveRunGatewayTokens) await revokeHeartbeatRunGatewayTokens({
        db,
        companyId: agent.companyId,
        runId: run.id,
      });
    } catch (revokeErr) {
      logger.warn(
        { err: revokeErr, runId: run.id, companyId: agent.companyId },
        "failed to revoke heartbeat-run MCP gateway tokens",
      );
    }
    await nativeInstructionReservation?.release();
    await withAdapterExecutionPhase(executionPhaseContext, "instruction_cleanup", releaseInstructionCopy);
  }
  return { dispatched: true, adapterResult };
}
