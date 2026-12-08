# AMB-408 诊断报告：chat/task 模型选择搜索无结果

**结论（一句话）**：composer 的模型目录请求对 `hermes_local` 从来不带 provider，而 Hermes 适配器在无 provider 时按契约返回空数组 → 模型列表为空 → 关键词搜索永远「No catalog match.」。**搜索/模糊匹配本身没有回归**，回归的是「目录来源」：当会话不再命中「绑定连接目录」而回落到 harness 目录时，hermes 的 harness 目录恒为空。

## 1. 根因链路（代码路径）

| 环节 | 位置 | 事实 |
| --- | --- | --- |
| UI 目录来源 | `ui/src/components/task-chat/ComposerRunSettingsPicker.tsx` | 三级优先：`modelOptionsOverride` → 连接目录（`connectionCatalogActive`）→ harness 目录（`fetchedModels`） |
| 目录请求 | 同上 → `ui/src/api/agents.ts` `adapterModels()` | `GET /companies/:id/adapters/hermes_local/models?provider=…` |
| provider 取值 | `ui/src/components/task-chat/composer-run-settings.ts` `composerCatalogProvider()` | 只处理 `pilibala_runner` 与 `opencode_local`；`hermes_local` 一律 `undefined` |
| 服务端短路 | `server/src/adapters/registry.ts` `listAdapterModels()` | `if (!provider …) return;` → 直接返回空目录 |
| 适配器契约 | `packages/adapters/hermes/src/index.ts` `listModels()` | `if (!provider || provider === "auto") return [];`（Hermes 的模型目录必须按 provider 发现） |

因此：**hermes_local 会话的 composer 目录恒为空 → 空列表 + 搜索无命中**，与用户输入的关键词无关。

## 2. 为什么「又退回」了（时间线）

- PRD v1.2（2026-11-23）实活验证时，HM-Cli 绑定在**共享 nvidia 网关连接**上，composer 命中的是第一来源「绑定连接目录」，目录不为空 → 输 minimax / glm 都能正常收窄。
- 现在的 HM-Cli 有效连接是 **Default (Hermes config)**（证据：[AMB-392](/AMB/issues/AMB-392) 保存报错原文点名该路径：model 无 provider 时只有宿主默认模型可解析）→ 连接目录消失 → 回落到 harness 目录 → 空。
- 也就是说：**触发回归的是状态变化（连接绑定清空 / 改为 Default），暴露回归的是 composer 从不给 hermes 传 provider 的代码缺口**。搜索算法（`ui/src/lib/searchable-select.ts` `scoreFuzzyTextFields`）未改动。

## 3. 证据

线上实测（local `127.0.0.1:3104` 与 prod `clip.nibilu.in` 同 commit `615c5d010b`）：

```
GET /api/companies/:id/adapters/hermes_local/detect-model
  → {"model":"z-ai/glm-5.3-flash","provider":"nvidia","source":"config"}
GET /api/companies/:id/adapters/hermes_local/models                 （composer 旧请求：无 provider）
  → []                                                              ← 目录为空 = 搜索无结果
GET /api/companies/:id/adapters/hermes_local/models?provider=nvidia  （修复后请求）
  → 30 个模型
```

用 composer 的**同一评分函数**（`ui/src/lib/searchable-select.ts`）对上面 30 个真实模型打分：

| 关键词 | 命中 | 命中项 |
| --- | --- | --- |
| minimax | 1 | `minimaxai/minimax-m3.1-flash` |
| glm | 1 | `z-ai/glm-5.3-flash` |
| gemma | 2 | `google/gemma-3-12b-it`, `google/gemma-3-4b-it` |
| z-ai | 1 | `z-ai/glm-5.3-flash` |

→ 评分/搜索链路对 hermes 目录完全正常，缺的是目录本身。

## 4. 已排除项

- **不是搜索算法回归**：`3d202a40d0`（composer 关键词搜索契约测试）仍是 HEAD 祖先且通过；`ui/src/lib/searchable-select.ts` 自 `94ee808297` 起未变。
- **不是部署漂移**：prod/local `/api/health` 同 commit；prod bundle 含 `scoreFuzzyTextFields` 与搜索框文案。
- **不是 IME/任务列表搜索改动**（[AMB-384](/AMB/issues/AMB-384)、`eda601258e`）：改的是 `IssueSearchInput` / `TaskListToolbar`，与 composer 模型选择器无关。
- **不是 id 归一化改动**（`aed8eab99a`）：只影响冒号形 id 粘贴，不影响关键词。
- **不是其它 harness**：pi_local / opencode_local / kimi_local / codex_local 的目录不带 provider 也能返回，只有 `hermes_local` 受影响。
- **不是设置页的问题**：设置页 `ui/src/components/AgentConfigForm.tsx`（L1036-1081）与新建向导 `ui/src/components/new-agent/NewAgentSetup.tsx`（L327-372）早已按 provider / 宿主检测 provider 取目录，**只有 composer 漏了**。

## 5. 已实施修复（本仓库改动）

composer 现在与设置页/新建向导使用同一条 effective provider 规则：

1. `agent.adapterConfig.provider`（显式 provider，排除 `auto`）；
2. 否则宿主 Hermes 配置检测到的 provider（`GET .../adapters/hermes_local/detect-model`，本机为 `nvidia`）；
3. 检测未返回前不请求目录（避免「先空后有」闪烁）。

连接目录优先的行为不变（已绑定连接时不再发 detect 请求）。

### 变更文件

- `ui/src/components/task-chat/composer-run-settings.ts`：新增 `composerHermesCatalogProvider()`。
- `ui/src/components/task-chat/ComposerRunSettingsPicker.tsx`：新增 detect-model 兜底、目录按 provider 取、检测期间挂起目录请求。
- `ui/src/components/task-chat/ComposerRunSettingsPicker.test.tsx`：新增回归测试（宿主 provider 兜底 + 显式 provider 优先 + 关键词收窄 + 提交写回）。
- `ui/src/components/task-chat/composer-run-settings.test.ts`：新增 helper 单测。

### 验证

- `pnpm --filter ui exec vitest run src/components/task-chat/composer-run-settings.test.ts src/components/task-chat/ComposerRunSettingsPicker.test.tsx` → 54 passed
- `pnpm --filter ui exec vitest run src/components/task-chat/TaskChatComposer.test.tsx src/components/IssueChatThread.test.tsx` → 243 passed
- `pnpm --filter ui exec tsc -b` → clean

## 6. 风险与假设

- 假设：composer 的模型目录只服务「本次会话运行设置」（[AMB-311](/AMB/issues/AMB-311) plan §P3），不修改 agent 配置；本次改动未改变写回语义（仍是 model/effort/fast）。
- 风险：宿主 Hermes 配置的 provider 若与用户想跑的 provider 不同，目录会按宿主默认 provider 展示（与设置页 Default 选项的既有语义一致）。
- 风险：detect-model 增加一次请求（仅 hermes 且无显式 provider 且未命中连接目录时）。
- 未做浏览器级复现：板面需要 Better Auth 会话，当前无凭据；已用与 composer 完全相同的 HTTP 请求 + 同一评分函数在真实目录上验证等价行为。

## 7. 仍需用户侧处理 / 后续 TODO

1. **最快恢复原体验**：把 HM-Cli 重新绑定到 nvidia 网关连接（PRD v1.2 验证过的状态），composer 会立刻回到「连接目录优先」，minimax / glm 直接可选。
2. **[AMB-392](/AMB/issues/AMB-392) 仍需在 agent 配置层解决**：Default (Hermes config) 下 provider 为空时只有宿主默认模型 `z-ai/glm-5.3-flash` 能解析；composer 写回仍限 model/effort/fast，选中其它 provider 目录中的模型需要 agent 层 pin provider。
3. **同一缺口存在于 issue 属性面板的模型覆盖选择器**（`ui/src/components/issue-properties/IssueProperties.tsx` L760-830，`catalogProvider` 只对 `pilibala_runner` 赋值）——本次未改动（超出 AMB-408 的 chat 窗口范围），建议同批处理。
4. **部署**：修复在 `clip_fork` 工作区，未部署；生产仍为旧行为，需走独立发布流程后复验。
