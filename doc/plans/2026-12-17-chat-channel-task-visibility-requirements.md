# Chat 渠道任务可见性需求（AMB-482 · Pilibala fork 调整）

- 日期：2026-12-17（v1）
- 来源：AMB-482 讨论纪要（issue 评论 14efab67 / f838019e / 8f0a5e9a / 0c05abaa）；上游 merge 保留要求由 AMB-482 issue 作者指定
- 状态：需求已确认（用户 2098c9ab 同意最终方案并追加徽标要求）；实施任务见 AMB-482 的 plan 文档与串行子任务
- **性质：本文记录的是 Pilibala fork（clip_fork）相对上游的功能调整。未来从上游 merge 新代码时，下列需求与对应实现必须保留，不得被上游版本覆盖。**

## 1. 需求内容

### R1 — Coordinator 模式 Tasks 入口纳入直接任务与 IM 渠道任务

Coordinator workspace 开启时，chat 第三屏 Tasks 入口（`CoordinatorConversationTasksPanel`）的数据源从"仅 `chat_task_handoffs` 移交任务"扩展为 union **directTasks 分支**：

- 现有 directTasks 分支（`server/src/services/conversation-decision-receipts.ts` `taskScopes()`，条件 `createdByUserId = 会话 owner AND assigneeAgentId = 会话 agent AND 无 handoff 记录`）扩展为 `createdByUserId OR responsibleUserId` 匹配会话 owner（覆盖 IM 渠道中未绑定发送者、任务由 sponsor 代持的场景）。
- **IM 渠道任务不受 `sessionGeneration` 过滤**：渠道会话不属于任何 web 会话代，`/new` 不得把它们从列表刷掉。
- 非 Coordinator 模式（`AgentTasksPanel`，`participantAgentId` 列表）零改动：IM 渠道任务（assignee=该 agent）今天已经会在列。

### R2 — IM 渠道徽标（"+l"）

Tasks 入口任务行上，`originKind = "chat_channel"` 的任务显示来源渠道徽标：

- 已知 provider（Discord / Telegram / Slack / Microsoft Teams / GitHub / iMessage Photon / AgentMail / Speko）显示对应渠道图标；provider 未知时显示通用"渠道"徽标。
- 覆盖两个面板：Coordinator 面板行（`chat-handoffs` 投影需补充 provider 字段，经 `chatConversations → chatEndpoints` 关联）与 `AgentTasksPanel` 行（issues 列表行）。
- 徽标为纯展示，不影响任务操作与授权。

### R3 — 不做侧栏 Channels 分组（备选保留）

Chat 侧栏暂不新增 "Channels" 分组（原方案乙）。若未来需要把渠道会话区分为独立入口，再行分离；当前选择不锁死该路径。

## 2. 上游 merge 保留要点

| 分歧点 | 位置 | 保留理由 |
| --- | --- | --- |
| `listCreatedTasks` union directTasks 分支 | `server/src/services/conversation-decision-receipts.ts` | 上游该函数只读 `chat_task_handoffs`；fork 扩展为 handoff ∪ direct（含 IM 渠道任务） |
| directTasks 条件放宽（`createdByUserId OR responsibleUserId`） | 同上 `taskScopes()` | 覆盖 sponsor 代持的渠道任务 |
| Tasks 面板文案与 count（"Tasks created from this conversation" → 含渠道任务） | `ui/src/components/coordinator/CoordinatorConversationTasksPanel.tsx` | 与 R1 语义一致 |
| 渠道徽标组件 + `chat-handoffs` 投影 provider 字段 | `ui/src/components/chat/`、`server/src/routes/issues.ts`（chat-handoffs）、shared 类型 | R2 |
| 分类口径 | `doc/plans/2026-10-22-recovery-ladder-requirements.md` §10 | IM 来源 issue = 普通 issue + chat 来源绑定（`conversationAgentId` 为空），本需求按此口径把渠道任务按普通任务呈现 |

不改动：会话身份模型（`issues_conversation_identity_idx`）、`chat_task_handoffs` 表结构、IM 绑定代码（`chat_identity_links`）、侧栏 agent 列表（`AgentChatSidebar`）。

## 3. 验收标准

1. Coordinator 开：会话第三屏 Tasks 入口同时显示当前代 handoff 任务与该 owner 的 direct/IM 渠道任务；`/new` 后渠道任务仍在列。
2. Coordinator 关：行为不变（IM 任务本就在列）。
3. 两面板中 `originKind=chat_channel` 任务行显示渠道徽标；非渠道任务行无徽标。
4. 定向测试通过（`conversation-decision-receipts` 相关 vitest + 面板测试）；`pnpm verify` 无新增失败。
