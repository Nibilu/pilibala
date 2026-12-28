# Fork Preserve List（clip_fork 升级冲突时须保留的机制）

本 fork（clip_fork）在 upstream 同步/合并时，以下机制是 fork 自有语义，**与 upstream 新代码冲突时以本表为准保留 fork 实现**，不得被 upstream 版本覆盖。每次 upstream squash-merge 的提交信息应引用本表核验项。

约定：每条登记 = 机制名 + 关键文件/符号 + 冲突时的保留要点 + 来源任务。新机制在对应任务落地时登记到此表。

**领域需求文档（需求级不变量 + watchlist，与本表互为索引）**：
- Board tool-approval 流水线: `doc/plans/2026-12-25-board-tool-approval-pipeline-requirements.md`
- 工作区续传/状态前置判断: `doc/plans/2026-12-07-upstream-sync-and-workspace-continuation-upgrade-plan.md`（T3.0/T3.1 不变量 + watchlist 节）
- Fork 内容盘点基线: `doc/plans/2026-12-07-fork-content-doc-sync.md`

## 既有登记（历史 merge 已按此保留）

| 机制 | 关键位置 | 保留要点 |
| --- | --- | --- |
| ProviderModelLinkage | `@pilibalaai/db` schema / provider-model 绑定表 | upstream 无此表；merge 时保留 schema、迁移与投影 |
| hermes socket anchor | adapter hermes gateway | hermes 通道的 socket 锚定路径 |
| IME fix | ui 输入链 | 中文输入法 composition 修正 |
| AMB-384/392/431/436 | 各自模块 | 见对应任务说明 |

## 审批流水线（board tool-approval）

| 机制 | 关键位置 | 保留要点 | 来源 |
| --- | --- | --- | --- |
| 可回溯编辑自动同意（reversible-edit auto-consent） | `server/src/services/heartbeat/runtime-execution.ts`：`classifyToolApprovalRequest` / `autoApproveReversibleEdit` | git-tracked 仓库内编辑**不开人工卡**、记 `this_session` 审计行；分类保守（新文件/外部路径/不可验证 → 人工） | AMB-462 B2 |
| **分类器 git 根锚定**（worktree 内编辑可放行） | 同文件：`gitWorktreeRootFor` / `gitRootWithinWorkspaceScope` / `isGitTrackedInWorkspaceScope` | 必须用**编辑文件自身目录** `git -C <dir> rev-parse --show-toplevel` 解析 git 根（worktree 在 `<workspace>/.pilibala/worktrees/` 下、被主 checkout gitignore，workspace 根 ls-files 判不到）；git 根须落在 workspace 作用域内（workspace 本身/其内部/其祖先），否则回人工 | AMB-516 |
| 跨 run 审批去重 + 复用 | `awaitBoardToolApproval`：pending 卡按 (agentId, toolName, command) 匹配复用，bump `reuseCount`/`lastRequestedAt`，复用重新武装已 dismiss 卡（PAP-749 Rule 9）；复用计数三处 UI 可见（ApprovalCard / Inbox 行 / ApprovalDetail，统一经 `ui/src/components/ApprovalPayload.tsx` `approvalReuseSummary`） | 同目标重复请求**不堆叠新卡**；requestId 每次刷新但卡号不变；复用可见性渲染（畸形值不渲染）随行保留；**AMB-553：复用限定同 issue**（跨 issue 同目标各开各卡，once 不跨任务放行） | AMB-455 / AMB-462 / AMB-531 / AMB-553 |
| per-run 身份 env 文件 | `acpx-engine/execute.ts`：`agent-run-env/<agentId>.<runId>.env`（0600，每次 run 原子重写；legacy 共享 `<agentId>.env` 在每次 per-run 写时删除；目录按名排序保最近 8 个） | 并发 run 不再互写身份（AMB-550 修复）；run prompt 内嵌本 run 字面路径（warm daemon 的陈旧 `$PILIBALA_RUN_ENV_FILE` 不被信任）；无 runId 的 run 回退 legacy 名 | AMB-169 / AMB-550 / AMB-553 |
| 审批决定三级 scope 映射 | `resolveApproval` payload.decision（once / this_session / allow_always）+ `readActiveToolApprovalGrant` | `once` 单发放行，**且在同决策 run 内构成任务级 grant**（同 run 同目标重复请求静默放行 + `agent.tool_approval_grant_released` 审计行，跨 run 不延续——AMB-537）；`allow_always` 持久；`this_session` 随 deciding run 存活；拒绝是第四种显式 scope | AMB-455 / AMB-462 rev.3 / AMB-537 |
| 卡片编号 + 折叠摘要 | `nextApprovalNumber`（`<taskIdentifier>_<n>`）+ `buildToolApprovalSummary`（路径折叠 `…/<完整文件名>`，非路径文本 ≤40B） | Inbox 行 / Approvals 列表 / timeline 统一展示编号+摘要 | AMB-462 |
| ACP 权限桥（inline 等待） | `packages/adapter-utils/src/acpx-engine/permission-bridge.ts` + `execute.ts` 的 stalled-tool 看门狗 | 权限请求 inline await 阻塞 turn（side pump 会输给同批 flush 的终态事件）；仅 `approve-reads` 模式启用桥 | AMB-405 / AMB-37 |
| 死卡收口（等待结束无决定 → 卡转 cancelled） | `runtime-execution.ts` `awaitBoardToolApproval` 等待循环 run-ended 退出 + `closeUnresolvedToolApprovalCard`（经 `approvalRecords.cancel`） | 等待结束（run 终止/引擎请求已死/超时）且无 board 决定时，pending 卡转 `cancelled`，decisionNote 注明 `timeout:` / `run-ended:`；收口前按 payload.waiters（复用/legacy 回退 payload.runId）过滤仍有 running run 的等待者——**仅最后一个退出的等待者收口**，不误杀并行 run；badge 逻辑不变（cancelled 本就不计数） | AMB-528 |
| Hermes 审批超时分流（timeout ≠ deny） | Hermes 仓库 `acp_adapter/edit_approval.py`：`EditApprovalTimeout` + `make_acp_edit_approval_requester`（`timed_out` → raise）+ `maybe_require_edit_approval`（先捕 `EditApprovalTimeout`） | ACP wire 无 timeout outcome（仅 selected/cancel），超时以**独立异常**分流出 requester，工具错误文案固定为 `Edit approval timed out after <n>s; the board card remains open`（与真人拒绝文案 `Edit approval denied by ACP client; file was not modified.` 可区分）；**定案记录**：选择「超时文案分流」而非「超时后保持请求开放」——保持开放会让 edit 工具调用挂到 run 结束、run 流水无 timeout 终态（违反验收 2），且 board 卡生命周期本就由 run 收口（AMB-528） | AMB-529 |
| run 流水 typed「等待审批」事件（带卡链接） | 桥接 `packages/adapter-utils/src/acpx-engine/permission-bridge.ts`（`emitEvent` → stdout JSON 行 `acpx.approval_wait`，`execute.ts` 接 `emitAcpxLog`）→ 解析 `acpx-engine/ui.ts`（TranscriptEntry kind `approval_wait`，定义在 `adapter-utils/src/types.ts`）→ UI：`transcript-adapter.ts`（protocol surface `approval_wait`，独立 turn-timeline 行，waiting/resolved 按 approvalId 折叠）、`TaskChatProtocolCard` `ApprovalWaitCard`、`RunTranscriptView` event block、`ui/src/lib/issue-chat-messages.ts`（classic 接口排除该 kind） | host 卡回调 `onApprovalCard`（`runtime-execution.ts` `awaitBoardToolApproval`）在卡存在（新建或复用）后、决策前回报 identity；**waiting 事件仅在有卡时发**（既有 grant 直接放行不产生行），**resolved 事件在桥的每个退出路径配对**（approved / denied / cancelled），AMB-528 无决定收口 = cancelled；emit 失败不阻塞 gate（presentation data）；quiet/verbose 两档都保留该行（同 runtime_request 的 always-keep 契约）；行内链接 `/approvals/:approvalId`（`Link` 自动公司前缀）；截断日志丢 resolved 时，已结束 run 的悬挂 waiting 行折叠为 cancelled | AMB-530 |
| 审批/告警卡受众阶梯（ownerless-chain escalation ladder） | `server/src/services/attention.ts` `resolveAttentionAudience` + `ownerlessChainLadderAudience`（上游 resolver 在 `attention-item-model.ts`） | 人类链步骤后：agent 创建人（`agents.created_by_user_id`，**须为 active 非 viewer 成员——`decisionCapableUserIds` 闸，未载入则不设闸**，AMB-538）→ 项目决策属主 → 个人归属 → 公司默认 → pool；self-system 卡的创建人路由**仅 dev**（生产恢复公司层：已设默认→该人，未设→`self_system_unowned`；env `PILIBALA_SELF_SYSTEM_CREATOR_ROUTING` 双向覆盖，AMB-538）；勿在 upstream merge 中对齐回「self-system 一律跳过 agent owner」 | AMB-534 / AMB-536 / AMB-538 |
