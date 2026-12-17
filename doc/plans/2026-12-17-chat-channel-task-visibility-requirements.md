# Chat 渠道任务可见性需求（AMB-482 · Pilibala fork 调整）

- 日期：2026-12-17（v1）；2026-12-17（v2：恢复侧栏 Channels 入口为需求，用户评论 2a4adb4d）；2026-12-17（v3：S4 实测发现 R3 的组件落点有误——上游 #14706（2026-09-30）已把 chat 侧栏换成 `AgentConversationSidebar`，v2 指名的 `AgentChatSidebar.tsx` 在现应用中已不再被任何路由挂载；v3 把 Channels 分组的目标侧栏更正为实际挂载的侧栏，并要求分组渲染其中。组件本体 `AgentChatChannelsGroup.tsx` 不变）
- 来源：AMB-482 讨论纪要（issue 评论 14efab67 / f838019e / 8f0a5e9a / 0c05abaa / 2098c9ab / 2a4adb4d）；上游 merge 保留要求由 AMB-482 issue 作者指定；v3 修正依据 AMB-487 S4 的 dev 实测（渠道数据下侧栏无 Channels 分组）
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

### R3 — Chat 侧栏 IM 交互入口（Channels 分组，v2 恢复为需求；v3 更正目标侧栏）

Chat 侧栏新增 **Channels 分组**：IM 渠道交互的历史/进展入口。用户确认的理由（评论 2a4adb4d）：用户通过 web/IM 与 agent 交互、任务在 task 中执行、反馈回到 chat；需要查看进展或历史任务时，以该 agent 的 chat 为入口，并能从侧栏找到交互历史入口——这样更贴近 coordinator 主线。

- **目标侧栏（v3 更正）**：应用在 agent-chat 路由实际挂载的侧栏是 `ui/src/components/AgentConversationSidebar.tsx`（由 `AgentConversationsSidebar.tsx` 组装、`Layout.tsx` 挂载，标题 "Chat contacts"）。上游 #14706（2026-09-30）把 chat 侧栏从 `AgentChatSidebar.tsx` 换成了它，v2 所指文件已不被路由挂载。Channels 分组组件（`ui/src/components/AgentChatChannelsGroup.tsx`）不变，但必须渲染在这个实际挂载的侧栏内（花名册之后）。

- 数据：`chatEndpointsApi.list` → 每端点 `GET /chat-endpoints/:id/conversations`（客户端聚合，端点数少；无新后端、无 schema）。
- 行：渠道徽标（复用 R2 组件）+ `externalLabel`（#频道 / TG 群名 / `repo #123`）+ 任务标题/identifier + 会话状态；点击 → `/issues/:id` 任务线程。
- 粒度：一行 = 一个绑定的外部会话线程（chat_channel 任务），不是连接身份；连接管理仍归 Agent 详情 Channels 面板与 Apps → Chat。
- 排序与体量：按最后活动时间倒序，条数有界（首版 20）。

## 2. 上游 merge 保留要点

| 分歧点 | 位置 | 保留理由 |
| --- | --- | --- |
| `listCreatedTasks` union directTasks 分支 | `server/src/services/conversation-decision-receipts.ts` | 上游该函数只读 `chat_task_handoffs`；fork 扩展为 handoff ∪ direct（含 IM 渠道任务） |
| directTasks 条件放宽（`createdByUserId OR responsibleUserId`） | 同上 `taskScopes()` | 覆盖 sponsor 代持的渠道任务 |
| Tasks 面板文案与 count（"Tasks created from this conversation" → 含渠道任务） | `ui/src/components/coordinator/CoordinatorConversationTasksPanel.tsx` | 与 R1 语义一致 |
| 渠道徽标组件 + `chat-handoffs` 投影 provider 字段 | `ui/src/components/chat/`、`server/src/routes/issues.ts`（chat-handoffs）、shared 类型 | R2 |
| Chat 侧栏 Channels 分组（IM 交互历史入口） | 分组组件 `ui/src/components/AgentChatChannelsGroup.tsx`；渲染位置 `ui/src/components/AgentConversationSidebar.tsx`（实际挂载的 chat 侧栏，v3 更正，原 `AgentChatSidebar.tsx` 挂载点已失效） | R3（v2/v3）：上游侧栏无 channel 概念，fork 增补；复用现有 chat-endpoints conversations API |
| 分类口径 | `doc/plans/2026-10-22-recovery-ladder-requirements.md` §10 | IM 来源 issue = 普通 issue + chat 来源绑定（`conversationAgentId` 为空），本需求按此口径把渠道任务按普通任务呈现 |

不改动：会话身份模型（`issues_conversation_identity_idx`）、`chat_task_handoffs` 表结构、IM 绑定代码（`chat_identity_links`）、侧栏 agent 花名册的结构与排序（Channels 分组是侧栏内的**新增分组**，不改花名册本身）。

## 3. 验收标准

1. Coordinator 开：会话第三屏 Tasks 入口同时显示当前代 handoff 任务与该 owner 的 direct/IM 渠道任务；`/new` 后渠道任务仍在列。
2. Coordinator 关：行为不变（IM 任务本就在列）。
3. 两面板中 `originKind=chat_channel` 任务行显示渠道徽标；非渠道任务行无徽标。
4. Chat 侧栏出现 Channels 分组：IM 渠道会话行带渠道徽标与外部位置标签，点击打开对应任务线程。
5. 定向测试通过（`conversation-decision-receipts` 相关 vitest + 面板测试）；`pnpm verify` 无新增失败。
