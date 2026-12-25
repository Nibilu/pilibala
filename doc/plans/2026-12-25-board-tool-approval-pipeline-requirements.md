# Board tool-approval 流水线需求（fork 语义，merge 必须保留）

- Date: 2026-12-25
- 来源任务: AMB-516 取证 + 修复 cf7aa2c16f；机制演进 AMB-37 → AMB-405 → AMB-455 → AMB-462（rev.3）
- 统一登记表: `doc/FORK-PRESERVE.md`（本文件与其互为索引；上游同步冲突时以两处为准保留 fork 实现）
- 承接: `2026-12-07-fork-content-doc-sync.md`（此前审批流水线为"零文档、仅 skill/工单记忆"缺口，本文件补齐）

以下每条为需求级不变量：**与 upstream 新代码冲突时，保留 fork 语义**；上游吸收等价动机后记 `TODO(port)`。

## R1 可回溯编辑自动同意（reversible-edit auto-consent，AMB-462 B2 + AMB-516 锚定修正）

git-tracked 仓库内文件的编辑**不开人工卡**：直接放行，并记 `this_session` 审计行（`approvals` 行 `payload.autoApproved=true, classifierReason="reversible_edit"`，activity `agent.tool_approval_auto_approved`）。不可验证、新文件（写入时本就 untracked）、工作区外路径 → 一律回人工（保守设计）。

**git 根锚定（AMB-516 修正，核心）**：tracked 判定不得假设"注册 execution workspace 根 == 仓库根"。必须从**编辑文件自身目录**解析 git 根（`git -C <dir> rev-parse --show-toplevel`），且该根须落在 workspace 作用域内（workspace 本身 / workspace 内部嵌套仓库 / workspace 是仓库子目录）——否则回人工。背景：pilibala 托管 worktree 位于 `<workspace>/.pilibala/worktrees/<issue>/`，该目录在主 checkout 的 `.gitignore` 中，workspace 根的 `git ls-files` 永远判不到 worktree 内文件。

- 位置: `server/src/services/heartbeat/runtime-execution.ts` — `classifyToolApprovalRequest` / `classifyFileEditTarget` / `gitWorktreeRootFor` / `gitRootWithinWorkspaceScope` / `isGitTrackedInWorkspaceScope`
- 验收: `runtime-execution.test.ts`「auto-approves reversible edits inside a managed worktree nested under the workspace」（worktree 内 tracked → reversible_edit；worktree 内新文件 → manual；workspace 外 → outside_workspace）+ 既有 AMB-462 B2 用例

## R2 跨 run 审批去重与复用（AMB-455）

同 (agentId, toolName, command) 的 pending 卡**复用不堆叠**（ACP 编辑 command=null → 去重键=文件路径）：复用同卡 bump `payload.reuseCount`/`lastRequestedAt`，并重新武装已 dismiss 卡（PAP-749 Rule 9）。复用卡是"同一卡被多个请求引用"，不是重复请求。

## R3 决定 scope 三级映射 + grant（AMB-455 / AMB-462 rev.3）

- 决定以 `payload.decision` 挂卡：`once`（单发放行）/ `this_session`（随 deciding run 存活）/ `allow_always`（持久）；`reject` 是显式第四态（deny once/always）。
- `readActiveToolApprovalGrant`：`allow_always` 与存活中的 `this_session` 自动应答后续同目标请求（不开卡）；grant 仅在 allow_once-only provider lane（真实 ACPX 只 offer allow_once）同样生效。

## R4 卡片编号与折叠摘要（AMB-462）

编号 `<taskIdentifier>_<n>`；summary 为路径折叠 `…/<完整文件名>`、非路径文本 ≤40B；Inbox 行 / Approvals 列表 / issue timeline 三处统一展示。复用计数（reuseCount/lastRequestedAt）的 UI 呈现已落地（AMB-531）：ApprovalCard / Inbox 行 / ApprovalDetail 经 `ui/src/components/ApprovalPayload.tsx` 的 `approvalReuseSummary` 统一渲染，畸形值（0/非数字/坏日期）不渲染。

## R5 ACP 权限桥 inline-await（AMB-37 / AMB-405）

`session/request_permission` 经 `packages/adapter-utils/src/acpx-engine/permission-bridge.ts` 中继至 board 审批门时，turn **inline 阻塞等待**决定（side pump 会在同一 buffer flush 输给终态事件——gateway-lane 教训）；仅 `approve-reads` 权限模式启用桥（approve-all/deny-all 行为不变）。引擎侧 stalled-tool 看门狗（`execute.ts` `resolveStalledToolTimeoutMs`）语义保留。

## R6 死卡收口（等待结束无决定 → 卡转 cancelled，AMB-528）

`awaitBoardToolApproval` 的等待循环在 run 不再 running（超时/取消/崩溃/引擎请求已死）时退出且无 board 决定：pending 卡经 `approvalRecords.cancel` 转 `cancelled`，`decisionNote` 记 `timeout:` / `run-ended:`，sidebar badge 不再被死卡虚增（badge 口径不变，cancelled 本就不计数）。**复用卡保护**：每次等待把 runId 登记进 `payload.waiters`（legacy 卡回退绑定的 `payload.runId`）；收口前按运行状态过滤等待者，仅最后一个退出的等待者收口——不误杀并行 run 正在等待的卡。

- 位置: `server/src/services/heartbeat/runtime-execution.ts` — `closeUnresolvedToolApprovalCard` + 等待循环 run-ended 退出 + 开卡/复用 payload `waiters` 登记
- 验收: `runtime-execution.test.ts`「cancels the card with a timeout reason when the run times out…」「cancels the card with a run-ended reason…」「spares a reused card a parallel run still waits on and lets the last waiter close it」

## 升级/合并 watchlist（下次 sync 必查）

上游若改动以下任一处，对照本文与 `doc/FORK-PRESERVE.md` 以 fork 语义为准，并重跑对应回归：

- `runtime-execution.ts` 审批门（`awaitBoardToolApproval` 的 grant→去重→分类→开卡顺序、run-ended 收口 `closeUnresolvedToolApprovalCard`）与分类器各函数
- `packages/adapter-utils/src/acpx-engine/permission-bridge.ts`、`execute.ts` stalled-tool 看门狗
- `server/src/lib/approval-records.ts`（`resolveApproval` scope 落卡）、`server/src/routes/approvals.ts`（approve/reject/cancel 语义）
- `server/src/services/sidebar-badges.ts` 审批计数口径
- `ui/src/components/Approval*.tsx`、`LinkedApprovalsStrip.tsx`、`ui/src/components/task-chat/transcript-adapter.ts`

上游若加入自己的审批去重/自动同意实现（期望不同语义），以 fork 语义覆盖之。

## 已知未修缺陷（修复时更新本节，并同步 FORK-PRESERVE）

- Hermes 侧审批等待超时（`approvals.timeout`）自我拒绝，与真人拒绝同文案（AMB-529）：方案已定案、Hermes 侧改动已备好，但**尚未落盘**——落盘需人工卡（Hermes 仓库在注册 workspace 外），AMB-529 取证还发现同型 live 分裂：需要人工卡的写入秒回 denied 而看板卡仍 pending（acpx `handlePermissionRequest` 跌落 mode resolver）。AMB-531 终审复核（2026-12-26）：`~/.hermes/hermes-agent/acp_adapter/edit_approval.py` 仍无 `EditApprovalTimeout`，`_timed_out` 仍被丢弃，缺陷未修。
- （已清）run 流水无 typed「等待审批」事件：AMB-530 已落地并经 AMB-531 终审逐环节核对（桥 emit → stdout 解析 → transcript → 卡片/流水 UI → classic 接口排除）。
