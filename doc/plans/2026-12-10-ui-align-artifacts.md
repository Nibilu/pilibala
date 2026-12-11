# UI 对齐工作工件（Artifacts）：执行目的 · 实现方法 · 文件与代码块清单

- 日期：2026-12-10 · 状态：收尾中（commit① 已落，块 2–4 进行中）
- Worktree：`/home/amber/paperclip-ui-align`，分支 `ui-align-origin-head`（基于 `bfdffca9ee`）
- 对齐来源：origin（paperclipai/paperclip）HEAD `cc102faf`（be7f5cdb 已过时，origin 被 rebase）
- 裁决链：① merge 前为准（12-08）→ ② 收窄为仅 harness/runtime 设置页隔离（12-09）→ ③ 功能级隔离精化（样式/布局/导航跟新版，connection/provider/models + quiet/verbose 保 fork）→ ④ 检查点扩展到 chat/issues 输入框模型选择器（12-09）→ ⑤ 快路径归因授权（12-10）

---

## 一、执行目的

1. **总目标**：修复 12-08 squash merge（79b097e9bc）在冲突解决中把大量 `ui/src` 文件保留为 fork 旧版的问题（用户视角="升级后又退回旧版"；测试视角=380 个基线失败）——把 fork UI 对齐到 paperclip 新版，同时保住 fork 特有功能语义。
2. **收尾子任务（当前，第三棒）的 4 块目的**：
   - 块 1：恢复对齐误删的 fork-only `quietForRun` 转录管道（quiet/verbose 隔离区功能）+ composer 模型选择器的 fork 联动符号接回 + typecheck 归零
   - 块 2：剩余 6 个非预期失败文件的归因处置（零未解释回归标准）
   - 块 3：退役测旧 UI 的 fork-only 测试（8 个）+ 全量套件 vs baseline（8573/440）验证
   - 块 4：`packages/shared` fork 字段恢复决策（execution-projection 被 origin 化导致 server typecheck 40 错）+ server 验证
3. **不变式**：Tier B 隔离区 19 文件（AgentConfigForm + ai-connections/* + adapter 配置面）除一处 additive `onUseHarnessAuth` 外不得改动；Tier A fork-only 89 文件保留。

## 二、具体实现方法

1. **Tier 分层处置**：2663 个共享 ui/src 文件逐个与 origin HEAD 归一化对比 → 187 差异 → 按裁决分层（B 19 / C 168 / 其余 fork-only 89 保留），清单固化 `doc/plans/ui-align-tier-lists.json`。
2. **归一化 3-way merge**（第二棒发现盲替换破坏 fork API 面后改用）：merge base `b1d825e252` 在 fork 与 origin 字节一致 → 以其为基做 3-way 合入而非整文件覆盖，保留 fork-only 侧依赖。脚本：`~/.hermes/cache/scratch/apply_ui_align.py`。
3. **品牌归一化规则**（5 条 + 上下文修正）：`@paperclipai/→@pilibalaai/`、`paperclip_runner→pilibala_runner`、`Paperclip→Pilibala`、`paperclip→pilibala`、`pclip→pil`；lucide 图标保留 `Paperclip as Pilibala`；事件名/storage key（`paperclip:recent-agent-chats`→`pilibala:`）同步。
4. **逐符号联动恢复**：对齐丢失的 fork 语义符号逐一从 fork HEAD（`git show bfdffca9ee:<path>`）取回，接到 origin 新结构上。
5. **基线实证归因**：每个失败文件先建 fork 原生基线（forkbase worktree）实证"失败是否预存"，再定处置——避免把预存问题误记为对齐回归。
6. **小步提交**：每块完成立即 commit（防子代理迭代上限截断丢失进度）。

## 三、修改的文件与代码块（含原因）

### 块 1a — composer 模型选择器联动恢复（裁决 ④ 的直接落实）

| 文件 | 关键代码块 | 原因 |
|---|---|---|
| `ui/src/components/task-chat/ComposerRunSettingsPicker.tsx` | 接回 import：`useConnectionModelsState`（ai-connections connection→model 枚举）、`normalizeModelEntry`（slash 形 id 归一）、`scoreFuzzyTextFields`（词级搜索）、`composerCatalogProvider`/`composerHermesCatalogProvider`（provider 标签与 hermes 目录）、`aiConnectionBindingSchema`/`aiRoutingHarness`（绑定连接 + 路由池 scoping）、`HARNESS_LABELS.hermes_local='Hermes ACP'`；移除 origin 的 closed-trigger effort label | origin 同名文件的 picker 不含这些符号——不接回则 chat 输入框模型选择器丢失 fork 的 connection→model 联动（用户裁决 ④：与 runtime 页同集） |
| `ui/src/components/task-chat/composer-run-settings.ts` | fork 语义保留（supportsComposerModel 等）+ origin 新增兼容（rememberTaskSettings/readRecentTaskRunSettings/confirmTaskEffortModel） | 功能隔离区内 fork 语义优先；origin 增量与 fork 兼容部分保留 |
| `ui/src/components/IssueChatThread.tsx` | 恢复 fork 内联 `IssueAssigneePausedNotice`（用 `hasAgentSetupHold`：读权威 `lifecycleHolds` 回退 `pauseReason`）；移除对上游提取版 `ui/src/components/IssueAssigneePausedNotice.tsx` 的 import（上游只认 `pauseReason==='setup'`，丢 lifecycleHolds 语义）；接回 `quietTranscriptFromAdapterConfig` 与 `quietForRun` 接线 | fork commit 755ee80797（"allow paused agents to resume after setup"）的权威语义在上游提取时被弱化；quiet/verbose 属隔离区功能（裁决 ③④） |
| `ui/src/components/AgentActionButtons.tsx`、`ui/src/components/new-agent/NewAgentSetup.tsx` | `hasAgentSetupHold`/quiet/verbose 字段同步恢复 | 与上述同源语义，保证三处一致 |

### 块 1b — quietForRun 管道恢复（对齐误删 152 行）

| 文件 | 关键代码块 | 原因 |
|---|---|---|
| `ui/src/components/transcript/useLiveRunTranscripts.ts` | option 类型：`quietForRun?: (run: RunTranscriptSource) => boolean`；`quietForRunRef`；cache 条目 quiet 字段；memo 中 `const quiet = hasQuietControl ? quietForRunRef.current(run) : false;`；builder options 接 quiet | origin `cc102faf` 无任何 quiet 引用——对齐按 origin 重写时整段删除，但 quiet/verbose 是用户点名的 fork 隔离区功能；消费端 `TaskChatThread.tsx`（fork HEAD L1087）与 `IssueChatThread.tsx` 都依赖它 |
| 同上两消费端 | `quietForRun: (run) => {...}` 调用点恢复 | typecheck 2 错的直接修复（quietForRun 不在 UseLiveRunTranscriptsOptions） |

### 块 1（已提交 commit① `ab586739c6`）— Tier C 批量对齐

- **186 文件**：`ui/src/components` 96、`ui/src/pages` 39、`ui/src/lib` 27、`packages/shared/dist` 25（构建产物，遗留清理项：应 gitignore）、`ui/src/hooks` 15、`packages/shared/src` 10、`ui/src/context` 5、`ui/src/features` 5、`ui/src/api` 4、fixtures 2、storybook 1、退役 1（`ToolbarSearch.test.tsx`——fork 旧 UI 的 `debounceMs` prop 已被 origin 移除）
- 代表性修改：
  - `ui/src/index.css`：origin 的 mobile token 组 + save-bar 类（对齐前一轮已移植，此轮随 origin 版重定基）
  - `ui/src/pages/IssueDetail.tsx`、`TaskChatThread.tsx`、`OnboardingWizard.tsx`、`Browse.tsx` 等重写组件 → origin HEAD 版
  - `packages/shared/src/board-bootstrap.ts`、`validators/secret.ts` 等 → origin 版（fork 未动过的干净应用）
- **原因**：用户裁决 ②（除设置页隔离区外全面跟新版）；这些文件在 merge 时被保留成 fork 旧版，是"退回旧版"的直接载体

### 块 2 — 剩余失败归因（进行中，快路径已授权）

| 文件（失败数） | 归因方向 | 原因/方法 |
|---|---|---|
| `replay-masking.test.tsx` (4)、`replay-secret-redaction.test.tsx` (1) | MASKED_SURFACES 掩码清单 fork/origin 差异比对；无 fork 特有掩码语义则快路径采纳 origin | 脱敏面是安全相关清单，需确认 fork 没有额外被掩码的 surface |
| `IssueDetail.test.tsx` (1) | Approval 渲染等待断言样本已取样 | 可能含 fork 语义（hasAgentSetupHold 家族），慢路径处理 |
| `apps/AppsConnect.test.tsx` (1)、`sentry.test.ts` (2)、`equals-markdown.test.ts` (1)、`task-chat/antigravity-thread.test.tsx` (7) | 快路径：origin 同样存在 + 无 fork 特有符号 → 直接采纳 origin 契约 | 用户裁决 ⑤：CLI 未安装的适配器测试是代码级契约，不做功能验证，快速分类 |
| `ComposerRunSettingsPicker.test.tsx` (7→修) | closed-trigger 不含 effort 后缀的残留渲染路径 | fork 基线断言（trigger 只显 provider/model 名）；退役已撤销，按保留语义改到绿 |

### 块 3 — 测试退役清单（8 个，待执行）

`pages/NewAgent.test.tsx`、`components/transcript/useLiveRunTranscripts(.streaming).test.tsx`、`AgentChatPicker.test.tsx`、`AgentConversationsSidebar.test.tsx`、`BreadcrumbBar.production.test.tsx`、`IssuesList.test.tsx`、`NewAgentDialog.test.tsx`
- **原因**：这些 fork-only 测试钉在被 origin 重写的旧 UI 结构上（组件已随 Tier C 换新）；"退役仅适用于语义已无处存在的测试"——composer 两测试因语义保留被**撤销退役**（裁决 ④ 的直接后果）

### 块 4 — shared/server 决策（已定，待执行）

- `packages/shared/src/types/execution-projection.ts`：恢复 fork 字段 `blockedReason`/`replayDisposition`/`freshContinuationDisposition`/`adapterType`（对齐采纳 origin 版删了它们，而 fork `server/` 仍产出 → server typecheck 40 错）
- **原因**：fork server 是运行真源，shared 类型必须与 server 实际产出一致；改 shared 而非改 server（server 面大、fork 特有服务多，最小变更原则）

## 四、验证状态（截至本文）

| 项 | 状态 |
|---|---|
| ui typecheck | ✅ 0 错 |
| ui build | ✅ 成功 |
| 全量 ui 套件 | 8847/408 vs baseline 8573/440（块 2/3 后复跑） |
| server typecheck | ❌ 40 错（shared 字段待恢复，块 4） |
| Tier B 保护 | ✅ 19 文件仅 1 处 additive onUseHarnessAuth |

## 五、收尾与后续（2026-12-11 更新）

**已收口**：块 1–4 全部落地（5 commits：ab586739c6 / 76c337cb81 / 6110f1fee3 / 65f85629cf / b9584f4af1），merge `ded788e91f` 入 clip_fork 并部署 3104（served index-CsvzkOht.js）。浏览器走查：新导航/agents 网格/tasks 视图/Plugins 页 ✓，fork 的 IssueAssigneePausedNotice（hasAgentSetupHold→lifecycleHolds）真实 UI 生效 ✓。**composer 模型选择器实测通过**（ACP-dpsk, hermes_local, /AMB/chats/acp-dpsk）：Select model and effort 触发器 + Hermes ACP 标签 + Reset to agent default（Default 语义）+ Use agent default + 自定义 model ID 全部在位；该 agent 连接目录为空故列表仅默认项（与 runtime 一致，数据态非回归）。AMB-451 已关闭（done）。

**后续**：
1. 设置页现代化（origin 新版 AgentConfigForm 布局为基底 + fork 功能块移植 + 9 适配器验收矩阵）= 下一阶段任务（另立 issue）
2. `packages/shared/dist` 构建产物随 src 入库（保 server 运行时一致；gitignore 策略单独裁决）
3. composer 目录枚举的富集验证（绑定非空 connection 的 agent）可随下次真实使用顺带核验
