# UI 对齐方案重整：除 harness/runtime 设置页外，全面对齐 paperclip 新版（origin HEAD be7f5cdb）

日期：2026-12-09 · 来源：用户裁决（AMB-451 衍生）
背景：79b097e9bc squash merge 在冲突解决中保留了 fork 旧版组件（这正是"升级后又退回旧版"的机制，也是 380 基线测试失败的根源）。origin HEAD 仅比 merge 点新 20 个提交（27 个 ui/src 文件，+1311/−133，多为修复）。实例设置 `enableStreamlinedUi: true` 已开，问题不在开关而在文件内容。

## 处置分层

### Tier B — 隔离区（用户 2026-12-09 精化：功能级隔离）
**定义**：merge 前 fork 新增**功能**保持 fork 行为——connection/provider/models 联动、quiet/verbose output 等 adapter 配置字段；**页面样式/布局/导航栏等其他一切跟新版**（origin HEAD）。
- 功能载体文件先冻结保持 fork（现状执行）：`AgentConfigForm.tsx`（+render test）、`ai-connections/*`、`connection-model-linkage.ts`、`ProviderModelLinkage*`、`adapters/{hermes-gateway,hermes-local,pi-local}/*`、`adapter-display-registry.ts`、`schema-config-fields.tsx`、`adapters/types.ts`、`use-adapter-capabilities.ts`、`new-agent/NewAgentSetup.tsx`（含 quiet/verbose 字段，origin 无）
- **后续任务（对齐落地后）**：设置页现代化——以 origin 的 AgentConfigForm 新版布局为基底，把 fork 功能块（ProviderModelLinkage 选择器、Default connection 语义、adapter providers、auto-rebind、quiet/verbose 等 adapter 字段、adapter-aware 行为）移植进去；逐 adapter 验收矩阵（9 类型，见 PRD §3.2/§3.7）复验
- `transcript.ts` 为聊天面随 Tier C

### Tier C — 对齐区（升级为 origin HEAD，品牌归一化 paperclip→pilibala）
- 179 个共享差异文件：components 64 / lib 45 / pages 28 / hooks 9 / context 7 / api 5 / features 3 + index.css / main.tsx
- 真新增文件（origin 独有，非品牌同名）：`artifacts/*` 全家、`task-chat/ComposerStopButton.tsx`、`TaskChatRunnerTimeline.tsx`、`useStopStartingRun.ts(+test)`、`OnboardingWizard.typing-burst.test.tsx`、`AgentAvatar.test.tsx`、`fixtures/TaskChatReplyLayoutHarness.tsx` 等
- 跳过品牌同名假差异：`paperclip-runner↔pilibala-runner`、`PaperclipLockup↔PilibalaLockup`、`AnimatedPaperclipIcon↔AnimatedPilibalaIcon`、`paperclip-mdxeditor-scope↔pilibala-*` 类

### Tier A — fork-only（保留）
- adapters/hermes-gateway 页面与测试、pilibala-runner、pi-local 测试、PilibalaLockup、AnimatedPilibalaIcon、CapabilityCheckCard、ExecutionReconciliationPanel、ModelDropdown、IssueSearchInput、hermes/pilibala adapter 测试等
- 其配套 fork-only 测试保留；测共享组件旧 UI 的 fork-only 测试（OnboardingWizard.test、IssuesList.test、AgentChatPicker.test、NewAgentDialog.test、AgentChat/ConversationsSidebar.test 等）按"测旧 UI 即退役"处置，由 origin 随附测试替代

## 服务端与共享包依赖
origin 20 提交含 83 个 server/shared/adapters 文件变更：
- fork 未动过的 20 个 → 干净应用
- fork 动过的 63 个 → 逐个甄别：`server/src/__tests__/*` 直接采纳 origin 版本；`packages/adapters/claude-local/*`（fork 核心域）按需甄别；其余以"新 UI 依赖"为准
- 验证门：server typecheck + 相关测试 + 全量 ui 测试

## 执行顺序
1. 建独立分支 `ui-align-origin-head`
2. Tier C 文件批量替换 + 新增（脚本化：checkout origin 版本→归一化→写入）
3. Tier B/Tier A 确认未被触碰（git status 白名单校验）
4. typecheck → `pnpm --filter @pilibalaai/ui run build` → 共享区测试套件 → AMB-451 计数
5. server/shared 依赖应用（同法）→ server 测试
6. 部署 3104（prepare-server-ui-dist）→ 浏览器走查：navigation / agent overview / issues / apps / admin
7. 分批 commit（Tier C 组件/lib/pages 分开）+ AMB-451 收尾报告

## 回滚
单分支承载；任何阶段失败可整分支废弃，主 checkout 不动。
