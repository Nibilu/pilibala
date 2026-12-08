# PRD: Agent 编辑表单 Connection / Provider / Model 语义对齐（以 merge 前为基准）

- 状态: draft-for-confirmation（用户裁决规则：**有冲突以 merge 前为准**）
- 日期: 2026-12-08
- 触发: 79b097e9bc（12-08 upstream squash merge，2182 提交）后 AgentConfigForm 编辑表单语义回退
- 关联: AMB-431、AMB-318、AMB-326、AMB-311（P1/P5）、AMB-290、AMB-450；commit 35c26325a（hermes runtime 布局）、a4af20d2be（linkage 统一）、395aa2de66→2f421f725cb（hermes provider-scoped discovery 回归修复）
- 实施方案: `doc/plans/2026-12-08-connection-provider-model-parity-plan.md`

## 1. 背景与问题

12-08 merge 采纳了上游重写的 AgentConfigForm（分组模型选择 / runner 面板 / AiConnectionField 通用连接绑定），但 fork 在该表单上积累的 per-adapter 语义（hermes 原生 provider 双路径、stale-provider 清除、auto-rebind）在合并中丢失。共享路由层（aiRoutingModel/aiRoutingHarness）与兼容矩阵的核心分支**未被破坏**；损失集中在编辑表单的**选择语义与状态清理**。

权威裁决记录：
- 2026-11-22（AMB-326 讨论）: (a) 模型名冒号/slash 转换只改前端或后端**一处**；(b) 各 adapter 的 default connection 解析可各自独立维护；(c) 公司全局 personal/shared connection 应全系统**一个组件**、UI/UX 与后端解析一致，**先统一 hermes/pi**。
- 2026-10-21（hermes runtime 布局，35c26325a）: 选 hermes 后 UI 不再暴露 connection 概念，呈现为 "select model provider"，默认指向 Hermes 已配置 default；"Advanced: Connect a provider account" 默认收起；provider 变更重载 hermes 模型列表；展开 Advanced 选用 managed connection 后走 runtimeConfig.aiConnection 并隐藏 host provider 选择器。
- 2026-10-26（harness 切换修复）: 本地→本地切换显式 `provider: undefined`，防止旧 adapter 的持久化 provider 经 eff() 回退穿透到新 adapter。
- AMB-431: harness 不兼容的 connection **保持可见并解释原因**（不静默消失）。

## 2. 逐项差异清单（merge 前 `79b097e9bc^` vs 现树 HEAD）

| # | 语义项 | merge 前 | 现树 | 判定 |
|---|---|---|---|---|
| D1 | harness 本地→本地切换清 stale provider | 切换 handler 尾分支 `{ provider: undefined }`（eff() 回退防护） | 尾分支 `{}`，provider 残留穿透 | **回归 R1，以 merge 前为准** |
| D2 | hermes 绑定变更/清除清 provider | `onBindingChange`/`onBindingClear` 内 `mark("adapterConfig","provider",undefined)` | AiConnectionField `onChange` 无此逻辑 | **回归 R2，以 merge 前为准** |
| D3 | hermes 原生 provider 路径 | `adapterProviders` catalog 查询；`hasProviderCatalog = hermes \|\| catalog.length`；`detectedHermesModel`（host config 探测）；legacy `auto`→""（继承宿主）；`!usesManagedConnection && hasProviderCatalog` 时渲染原生 provider+model 下拉；provider 变更→重载 hermes 模型列表 | 全部消失（现树 0 处 hermes 引用）；hermes 与其它 local 一样只走 AiConnectionField 通用路径 | **回归 R3，以 merge 前为准** |
| D4 | 连接↔模型 mismatch auto-rebind | ProviderModelLinkageConnection 检测"绑定连接不服务所选模型"→ 自动改绑 + hermes provider 清除（AMB-311 P1） | AiConnectionField 无 auto-rebind；ProviderModelLinkageSelect 组件仍在（NewAgentSetup 使用）但编辑表单未接 | **回归 R4，以 merge 前为准** |
| D5 | harness 切换时 incompatible binding 处理 | 无此 effect（靠 D2/D4） | **上游新增**：切换 harness 后 binding 不兼容新 harness → 从 runtime overlay 移除 aiConnection | 上游演进，**保留**；与 R1/R2 互补（删 binding ≠ 清 provider） |
| D6 | opencode openrouter 前缀 | `aiRoutingModel` 给 opencode_local 加注册前缀；表单 `modelProvider` 特判 openrouter 绑定 | 完全一致 | 存活 ✓ |
| D7 | opencode 切换默认模型 / live discovery 仅 local env | DEFAULT_OPENCODE_LOCAL_MODEL + 本地环境提示 | 一致 | 存活 ✓ |
| D8 | pi_local 选择器语义 | connection 必选（不 allowDefault）、groupByProvider、thinking 档位 [auto/off/minimal/low/medium/high/xhigh] | 一致 | 存活 ✓ |
| D9 | AMB-318 pi-custom 投影 + 兼容矩阵放行 | 未实现（AMB-311 P5 立项） | 未实现 | 非合并回归；维持立项 |
| D10 | 共享矩阵/路由层 merge 变更 | — | 纯增量：plugin transport、catalog slug、OPENCODE credential env keys | 无回归 ✓ |
| D11 | hermes 运行时 HERMES_HOME 凭据池（无 managed connection 时） | adapter 读宿主 ~/.hermes provider/key 池，与 board 用户无关 | 服务端 lane 分裂后 adapter 行为保留（playbook hermes-lane 规则） | 存活 ✓（PRD 只需保证编辑表单 D3 不阻碍该路径） |

## 3. 目标语义规格（以 merge 前为基准）

### 3.1 hermes_local（用户裁决的呈现规则）
1. 编辑表单对 hermes 呈现 "select model provider"，**不暴露 connection 概念**（后端仍用 connection）。
2. 未选 provider 时：显示宿主 Hermes 探测到的 default provider/model（detectedHermesModel；legacy `auto` 值视同未选）。
3. "Advanced: Connect a provider account" 默认收起（`advancedConnection`）；展开并选择 managed connection 后：走 `runtimeConfig.aiConnection`、模型列表来自该连接 catalog、隐藏宿主 provider 选择器。
4. provider 变更 → 以该 provider 重载 hermes 模型列表（provider-scoped discovery，AMB-326 修复语义）。
5. 绑定变更/清除/auto-rebind → `adapterConfig.provider = undefined`（防 pair guard 拒绝连接所服务模型之外的旧值）。
6. Execution engine 仍由 `adapterConfig.engine` 决定（cli/acp），切换 provider 不动 engine。

### 3.2 pi_local
1. connection 必选、无 default 选项；模型列表按 provider 分组。
2. thinking 档位保留 auto/off/minimal/low/medium/high/xhigh（键 `thinking`）。
3. 自定义网关可见性 = AMB-318（routing.kind=pi-custom + 服务端 providers 投影 + 矩阵放行）；在落地前，公司网关连接对 pi 不可见是**已知限制**而非缺陷。

### 3.3 opencode_local
1. `aiRoutingModel` 注册前缀语义不变（配置值 = `openrouter/<vendor>/<id>`；adapter 取首段为路由 provider、余段进 `--model`）。
2. 切换到 opencode 时 model 置 DEFAULT_OPENCODE_LOCAL_MODEL。
3. live model discovery 仅 Local 环境（非 local 环境显示提示并用 curated 列表）。

### 3.4 通用（全部 local adapter）
1. harness 本地→本地切换：`adapterConfig.provider = undefined`（保留 pilibala_runner transition 与 external 分支的现状覆盖顺序）。
2. harness 切换后上游 compat-effect（移除不兼容 binding）保留，作为第二道防线。
3. 连接↔模型 mismatch → auto-rebind（以 merge 前 ProviderModelLinkageConnection 语义为准），并在 auto-rebind 中执行 hermes provider 清除。
4. AMB-431：不兼容连接在选择器中保持可见并解释（现 `AiConnectionSelect` incompatible 分支，存活项，回归测试锁定）。

## 4. 验收标准

- A1（R1）：pi_local agent 切到 hermes_local 再切回，保存后 adapterConfig 无旧 provider 值（jsdom 断言 overlay/提交 payload）。
- A2（R2/R4）：hermes agent 改绑一个不服务当前模型的 connection → 自动改绑生效且 provider 被清除；清除绑定 → provider 清除。
- A3（R3）：无 managed connection 的 hermes agent：显示 provider 下拉（含宿主探测 default）、provider 变更触发 provider-scoped 模型查询（query key 含 provider）；Advanced 折叠项展开后可绑定 managed connection 并隐藏宿主选择器。
- A4：opencode/pi 现行为零回退（现有绿测试保持绿：task-status/ProviderModelLinkageSelect/AiConnectionField 套件）。
- A5：AgentConfigForm.render 契约重定位后（AMB-450），上述新用例入新契约文件。

## 5. 非目标

- 不重做 pi 配置文件机制（AMB-318 范围已界定：仅服务端投影 + 矩阵放行）。
- 不移植上游 preview-pause 调试器。
- 不改共享路由层 aiRoutingModel/矩阵核心分支（D6/D10 现状即 fork 语义）。
- 不动上游 compat-effect（D5）。
