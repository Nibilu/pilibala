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
| D3 | **原生 provider 路径 + native Default 选项**（2026-12-08 按用户实测扩宽：适用于所有有原生 catalog 的 adapter，非仅 hermes） | `adapterProviders` catalog 查询；`hasProviderCatalog = hermes \|\| catalog.length`；"Model provider" 下拉（`hasProviderCatalog && !usesManagedConnection` 时渲染）**第一项 = agent 自身 native 模型配置作为 default**：hermes 显示 `Default (Hermes config) — <探测 provider>`（附 "Hermes default: <model>"，hint 指明默认继承宿主 Hermes 配置），其余 adapter 显示 `Default`（继承该 adapter 自己配置的 provider，pi 即 ~/.pi managed home）；选中空值 → `provider: undefined` + 清 model；其余选项为 adapterProviders catalog，选中后按 provider 重载模型列表；`detectedHermesModel`（host 探测）；legacy `auto`→""；`!usesManagedConnection && hasProviderCatalog` 时渲染原生 provider+model 下拉 | 整块消失（现树 0 处 hermes 引用；无任何 adapter 呈现 native Default 选项），只剩托管 Connection 下拉 | **回归 R3，以 merge 前为准** |
| D4 | 连接↔模型 mismatch auto-rebind | ProviderModelLinkageConnection 检测"绑定连接不服务所选模型"→ 自动改绑 + hermes provider 清除（AMB-311 P1） | AiConnectionField 无 auto-rebind；ProviderModelLinkageSelect 组件仍在（NewAgentSetup 使用）但编辑表单未接 | **回归 R4，以 merge 前为准** |
| D5 | harness 切换时 incompatible binding 处理 | 无此 effect（靠 D2/D4） | **上游新增**：切换 harness 后 binding 不兼容新 harness → 从 runtime overlay 移除 aiConnection | 上游演进，**保留**；与 R1/R2 互补（删 binding ≠ 清 provider） |
| D6 | opencode openrouter 前缀 | `aiRoutingModel` 给 opencode_local 加注册前缀；表单 `modelProvider` 特判 openrouter 绑定 | 完全一致 | 存活 ✓ |
| D7 | opencode 切换默认模型 / live discovery 仅 local env | DEFAULT_OPENCODE_LOCAL_MODEL + 本地环境提示 | 一致 | 存活 ✓ |
| D8 | pi_local 选择器语义 | connection 必选（不 allowDefault）、groupByProvider、thinking 档位 [auto/off/minimal/low/medium/high/xhigh] | 一致 | 存活 ✓ |
| D9 | ~~AMB-318 pi-custom 投影~~ **通用网关→pi 投影（2026-12-08 修正：已实现，issue 状态陈旧）** | **已实现**：`5645da412e`（generic gateway connections → pi_local via providers projection）+ `31d35966ae`（网关探测凭据，AMB-372）；`isAiRoutingCompatible` 通用分支含 pi_local；`managedProviderRouting` 经 PILIBALA_PI_PROVIDERS 投影（ai-provider-routing.ts L66-74，凭据只进子进程 env） | merge 保留完整 | **存活 ✓；AMB-318 issue 状态 backlog 为陈旧记录——按验收建议核实后关单，不需重新开发** |
| D10 | 共享矩阵/路由层 merge 变更 | — | 纯增量：plugin transport、catalog slug、OPENCODE credential env keys | 无回归 ✓ |
| D11 | hermes 运行时 HERMES_HOME 凭据池（无 managed connection 时） | adapter 读宿主 ~/.hermes provider/key 池，与 board 用户无关 | 服务端 lane 分裂后 adapter 行为保留（playbook hermes-lane 规则） | 存活 ✓（PRD 只需保证编辑表单 D3 不阻碍该路径） |
| D12 | **agent 配置内嵌绑定（default connection）的双 schema 解析** | `effectiveAiConnectionRaw`（runtimeOverlay ?? runtimeConfig）同时按 `aiConnectionBindingSchema`（modelAiBinding = provider/models 联动绑定，驱动 modelCacheIdentity/accountBoundCatalog/connectionModels 查询/hermes 运行时写入 L1106）与 `aiRuntimeConnectionBindingSchema`（运行时路由）双解析 | 结构一致：`currentAiConnection` 同源双解析（L768/1187/1193/1204），accountBoundCatalog + modelCacheIdentity 存活 | 存活 ✓（回归测试锁定） |
| D13 | **responsible_user 延迟绑定模式** | 不存在——绑定一律具体（account/grant-exact，a836345e1e） | 上游新增：`binding.mode === "responsible_user"`（不指向具体连接，运行时经 `personalAiDefault` 解析为负责人个人默认账号）+ Connection 下拉 "Responsible user's default" 选项 | 上游增量，**保留**；与 R3 的边界见 §3.5 |
| D14 | **公司/个人 default connection 管理** | 无（fork 用 grant-exact 具体绑定替代"默认"概念） | `selectDefault` mutation（"must be selected explicitly before a responsible-user binding uses it"）+ AiConnectionDefault 组件 + personalAiDefault 解析链 | 上游增量，**保留**；仅约束：不得改变 R1–R4 的 provider 清理语义 |
| D15 | **"Default connection" 选项的调用处接线**（= agent 自身 native provider/models 配置在托管连接选择器中的呈现，2026-12-08 用户实测发现） | 编辑表单用 `ProviderModelLinkageConnection`：`onBindingClear`（aiConnection:null + hermes provider 清除）→ 组件内 `onClear={onBindingClear}`（ProviderModelLinkageSelect L379）→ `AiConnectionSelect` 渲染 "Default connection" 选项（选中即清绑定、回到 agent 默认配置） | 组件链全部存活（AiConnectionSelect L147/155 选项、AiConnectionField `onClear` 转发、AiConnectionField.test 19/19 绿），但 merge 把编辑表单换成 AiConnectionField 时**调用处未传 onClear**（AgentConfigForm L2216）→ 选项对所有 adapter 消失 | **回归 R2b，以 merge 前为准**——修复属 T2：调用处传 onClear（清绑定 + hermes provider 清除）；T3 另恢复 "Model provider" 原生下拉（两层呈现，D3） |

## 3. 目标语义规格（以 merge 前为基准）

### 3.1 hermes_local（用户裁决的呈现规则）
1. 编辑表单对 hermes 呈现 "select model provider"，**不暴露 connection 概念**（后端仍用 connection）。
2. **native Default 选项（agent 自身 native 模型配置）必须是 provider 下拉第一项**：hermes 为 `Default (Hermes config) — <探测 provider>`；选中即继承宿主配置（provider=undefined、model 清空待探测）；未选 provider 时显示宿主 Hermes 探测到的 default provider/model（detectedHermesModel；legacy `auto` 值视同未选）。
3. "Advanced: Connect a provider account" 默认收起（`advancedConnection`）；展开并选择 managed connection 后：走 `runtimeConfig.aiConnection`、模型列表来自该连接 catalog、隐藏宿主 provider 选择器。
4. provider 变更 → 以该 provider 重载 hermes 模型列表（provider-scoped discovery，AMB-326 修复语义）。
5. 绑定变更/清除/auto-rebind → `adapterConfig.provider = undefined`（防 pair guard 拒绝连接所服务模型之外的旧值）。
6. Execution engine 仍由 `adapterConfig.engine` 决定（cli/acp），切换 provider 不动 engine。

### 3.2 pi_local
1. **native 继承的两态呈现（2026-12-08 逐 adapter 实测校正）**：`listAdapterProviders` 仅 hermes 实现（registry.ts L1302 "currently hermes_local"），pi 无 provider catalog → "Model provider" 下拉对 pi 从未渲染。pi 的 native 继承呈现为**两态**：无绑定时 = LegacyNotice（"Existing authentication — not managed by Connections" + "Choose a managed connection" adopt CTA）；有绑定时 = 连接选择器内的 "Default connection" 选项（清空绑定回到 native）。两者 merge 前后行为一致（AiConnectionField.tsx 0 diff；pre-merge linkage 组件同样向其传 legacy）。
2. 托管路径：connection 必选（pi 在模型 picker 无 allowDefault）、模型列表按 provider 分组（`groupByProvider`，`!connectionModels && !modelAiBinding` 时 live/native 发现）。
3. thinking 档位保留 auto/off/minimal/low/medium/high/xhigh（键 `thinking`）。
4. 自定义网关可见性 = AMB-318（routing.kind=pi-custom + 服务端 providers 投影 + 矩阵放行）；在落地前，公司网关连接对 pi 不可见是**已知限制**而非缺陷。native 继承与 AMB-318 正交：一个继承 agent 自身配置，一个放行系统 connections。

### 3.3 opencode_local
1. `aiRoutingModel` 注册前缀语义不变（配置值 = `openrouter/<vendor>/<id>`；adapter 取首段为路由 provider、余段进 `--model`）。
2. 切换到 opencode 时 model 置 DEFAULT_OPENCODE_LOCAL_MODEL。
3. live model discovery 仅 Local 环境（非 local 环境显示提示并用 curated 列表）。

### 3.4 default connection / 内嵌绑定语义（用户定义：agent 配置中内置的 provider/models 联动 connection 信息）
1. 内嵌绑定唯一存放点 = `runtimeConfig.aiConnection`（编辑期 overlay 同字段）；provider/models 联动由 `aiConnectionBindingSchema` 解析（modelAiBinding），运行时路由由 `aiRuntimeConnectionBindingSchema` 解析——双解析结构是 fork 语义，保持不变。
2. modelAiBinding 驱动：模型目录来源（accountBoundCatalog 时按绑定账号取 catalog）、connectionModels 查询参数、modelCacheIdentity、adapterModels 刷新的 aiConnection 参数、hermes 运行时写入（R3 落地后恢复 L1106 语义）。
3. 解析顺序（现树，保留）：agent 显式内嵌绑定 → responsible_user 模式经 personalAiDefault 解析负责人个人默认 → 公司级 default（selectDefault 显式设置后才可被 responsible_user 使用）。
4. 上游 responsible_user 模式为**增量**保留，但边界：hermes_local 编辑表单按 §3.1 呈现（不暴露 connection 概念），responsible_user 模式不得替代 hermes 的原生 provider 路径；其余 local adapter 可用。
5. R1/R2/R4 的 provider 清理语义对两种绑定模式同样生效（切 harness 清 provider 不因绑定模式而豁免）。

### 3.5 通用（全部 local adapter）
1. harness 本地→本地切换：`adapterConfig.provider = undefined`（保留 pilibala_runner transition 与 external 分支的现状覆盖顺序）。
2. harness 切换后上游 compat-effect（移除不兼容 binding）保留，作为第二道防线。
3. 连接↔模型 mismatch → auto-rebind（以 merge 前 ProviderModelLinkageConnection 语义为准），并在 auto-rebind 中执行 hermes provider 清除。
4. AMB-431：不兼容连接在选择器中保持可见并解释（现 `AiConnectionSelect` incompatible 分支，存活项，回归测试锁定）。

### 3.7 connection 列举与可见性（2026-12-08 用户三类裁决 + 代码事实补全）

**两类 "default" 严格区分**（用户问询的答案）：
1. **"Default connection"**（fork 语义，merge 前统一命名 ✓）：清空显式绑定 → agent 回到**自身 native 配置**。无论 native 配置来自 signin（subscription：claude OAuth→CLAUDE_CODE_OAUTH_TOKEN、codex→CODEX_HOME、antigravity→GEMINI_HOME）还是配置文件解析（hermes 宿主 config、pi ~/.pi managed home），呈现统一为这一个选项。merge 前不存在第二种 default。
2. **"Responsible user's default"**（上游 D13 新增）：不是 native 配置——是**延迟绑定模式**（binding.mode=responsible_user），运行时经 personalAiDefault 解析为负责人个人默认账号；前提是公司级 default 已由 selectDefault 显式设置。两者名字相近但层不同：一个继承 agent 自身配置，一个解析"人"。

**多 provider 联动 picker**：hermes = provider 下拉 → provider-scoped 模型发现（T3）；非 hermes = ModelDropdown `groupByProvider` + 矩阵的模型前缀约束（`model.startsWith(provider/)`，openrouter/路由类强制）+ T4 的 mismatch 处理。

**列举与可见性规则（裁决 #2/#3 + 代码事实）**：
1. **权限层（已实现，无需改）**：连接 grant 为 user（subjectUserId）或 organization（audience 成员）；服务端 accounts 列表已按 `canUseCredential` 过滤（ai-connections.ts L239）——无权限连接**不下发**，天然不显示。
2. **harness 兼容矩阵事实（裁决 #2 的核对结果）**：claude_local = anthropic 订阅(signin)/api_key + bedrock 路由 + **openrouter 路由**（"不支持第三方"指不收任意 api_key 网关，openrouter 路由例外）；codex_local = openai 订阅/api_key + responses 协议 + openrouter 路由（通用 chat_completions 网关不兼容，"对第三方兼容性差"属实）；通用网关（chat_completions+baseUrl）= opencode/hermes/**pi（经 PILIBALA_PI_PROVIDERS 投影）**；antigravity 仅 google；copilot_runtime 仅 github。
3. **unsupported 项的门控（裁决 #3，需改动）**：现树 `AiConnectionSelect` 把 unsupported 连接对**所有人**置灰列出（附协议脚注）→ 改为按 `canManageConnections`（响应已携带，L262；viewer 角色与无 `connections:configure` capability 者为 false）门控：普通用户**隐藏** unsupported 列表及脚注；有管理权限用户保留置灰+解释。
4. **保留的例外**：当前**已选中**的不兼容连接仍显示置灰+原因（AMB-431 核心语义——这是既有绑定的错误态说明，不是列表项；对所有可见者保留，含普通用户）。

## 4. 验收标准

- A1（R1）：pi_local agent 切到 hermes_local 再切回，保存后 adapterConfig 无旧 provider 值（jsdom 断言 overlay/提交 payload）。
- A2（R2/R4）：hermes agent 改绑一个不服务当前模型的 connection → 自动改绑生效且 provider 被清除；清除绑定 → provider 清除。
- A3（R3）：hermes（唯一有原生 catalog 的 adapter）在未用托管连接时：provider 下拉第一项为 `Default (Hermes config) — <探测 provider>`，附 "Hermes default: <model>"；选中 native Default → 提交 payload 无 provider 值；选择 catalog provider → 模型查询带该 provider（query key 断言）；Advanced 折叠项展开后可绑定 managed connection 并隐藏宿主选择器。**非 catalog adapter（pi/opencode/codex/claude）的 native 继承由连接选择器的 "Default connection" 选项承载（A2b），不涉及 provider 下拉。**
- A4：opencode/pi 现行为零回退（现有绿测试保持绿：task-status/ProviderModelLinkageSelect/AiConnectionField 套件）。
- A5：AgentConfigForm.render 契约重定位后（AMB-450），上述新用例入新契约文件。
- A6（default connection/内嵌绑定）：a) 切 harness 后双 schema 解析仍分别产出 modelAiBinding 与运行时绑定且互不串扰；b) responsible_user 绑定经 personalAiDefault 解析出的账号参与 compat 校验（现树 L1214-1215 行为保持）；c) hermes（R3 落地后）内嵌绑定写入即含 provider/models 联动（modelAiBinding 形态），清除绑定/改绑后 provider 字段为 undefined；d) selectDefault 未设置时 responsible_user 模式不生效（上游原语义）。

## 5. 非目标

- 不重做 pi 配置文件机制（AMB-318 范围已界定：仅服务端投影 + 矩阵放行）。
- 不移植上游 preview-pause 调试器。
- 不改共享路由层 aiRoutingModel/矩阵核心分支（D6/D10 现状即 fork 语义）。
- 不动上游 compat-effect（D5）。
