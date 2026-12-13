# 实施方案: Connection / Provider / Model 语义对齐（merge 前为基准）

- 日期: 2026-12-08；PRD: `docs/design/connection-provider-model-parity-prd.md`（语义权威来源）
- 关联: AMB-450（render 契约重定位，本计划的 T5 落点）、AMB-318（T6 独立立项）、AMB-431/AMB-326（裁决来源）
- 执行纪律: 按 rebrand-playbook —— 任务按依赖序执行，每个任务先写验证目标，完成后在 §receipts 追加回执；不在未提交状态下开工

## 任务分解（依赖序）

### T1 恢复 harness 本地→本地切换的 stale-provider 清除（R1，最小单元）
- 文件: `ui/src/components/AgentConfigForm.tsx` 切换 handler 尾分支（~L2200）
- 改动: `: {}` → `: { provider: undefined }`（覆盖顺序保持: external/dedicatedAcpx/pilibala_runner 分支在前，本地→本地为兜底尾分支）
- 验证: A1 —— jsdom 用例：pi→hermes→pi 切换后提交 payload 无旧 provider；跑 ProviderModelLinkageSelect/AiConnectionField 套件防回退
- 风险: save 路径本就剥离 undefined（merge 前注释已确认），无持久化副作用

### T2 hermes 绑定 onChange 的 provider 清除 + "Default connection" 选项恢复（R2 + R2b/D15）
- 文件: 同上，`<AiConnectionField …>` 调用处（~L2216）
- 改动:
  1. onChange 内对 `adapterType === "hermes_local"` 追加 `mark("adapterConfig", "provider", undefined)`（对齐 pre-merge onBindingChange 语义）
  2. **传 `onClear`**：`() => { mark("runtime", "runtimeConfig", { ...runtimeConfig, aiConnection: null }); if (adapterType === "hermes_local") mark("adapterConfig", "provider", undefined); }` —— 恢复 AiConnectionSelect 的 "Default connection" 选项（现树组件链完好、仅调用处漏传，AiConnectionSelect L147/155 + AiConnectionField onClear 转发均已验证）
- 验证: A2 前半 + A2b —— jsdom：改绑后 provider 为 undefined；连接选择器出现 "Default connection" 选项，选中后绑定清空、回到 agent 默认配置
- 依赖: 无；可与 T1 同批

### T3 hermes 原生 provider 路径 re-host（R3，中等工作量）
- 现状: ProviderModelLinkageSelect 仍导出 `legacy` + `advancedConnection` props（组件语义存活，仅编辑表单未接）
- 改动:
  1. 恢复 `adapterProviders` catalog 查询 + `hasProviderCatalog`（hermes 恒有 catalog）
  2. 恢复 `selectedModelProvider`（legacy `auto`→""）与 `detectedHermesModel` 探测查询
  3. `modelProvider` 三元恢复 hermes 分支: `selectedModelProvider || detectedHermesModel.data?.provider || undefined`（provider-scoped discovery，query key 已含 provider）
  4. 编辑表单连接区对 hermes 恢复渲染 `<ProviderModelLinkageConnection legacy advancedConnection onBindingChange onBindingClear>`（props 与 pre-merge 对齐，组件在 `ai-connections/ProviderModelLinkageSelect.tsx`），其余 local adapter 维持 AiConnectionField（上游演进，无 fork delta）
  5. `!usesManagedConnection && hasProviderCatalog` 时渲染原生 provider+model 下拉（pre-merge 行为）
- 验证: A3 —— jsdom: 无绑定时 provider 下拉含宿主探测项、provider 变更触发带 provider 的 adapterModels 查询、Advanced 展开绑定后宿主选择器隐藏；浏览器实测 :3104 hermes agent
- 风险: 与上游 compat-effect（D5）交互——绑定移除后回原生路径应自然呈现（overlay.aiConnection 移除 → usesManagedConnection=false）；需用例覆盖"移除不兼容 binding 后原生下拉回归"
- 依赖: T2（onChange 清除语义在 hermes 分支内实现）

### T4 非 hermes 的 mismatch 处理 + unsupported 列表门控（R4 残余 + PRD §3.7 裁决 #3）
- 依据: pre-merge auto-rebind 由 ProviderModelLinkageModelSelect 的 mismatch 检测驱动，对所有 local 生效；方式 A 下非 hermes 保留上游 ModelDropdown/AiConnectionField 基底，mismatch 检测需另接。另有用户裁决 #3：unsupported 连接对普通用户隐藏、仅管理权限用户置灰。
- 改动:
  1. **mismatch 处理（非 hermes）**: AgentConfigForm 的 ModelDropdown onChange（~L2301）——当 `connectionModels` 存在且所选模型不在绑定连接 catalog（或无绑定而所选模型需账号目录）时：优先在可见连接中找服务该模型的连接自动改绑（mark runtime.aiConnection），找不到则在模型项下方显示提示（复用现 error/notice 样式）；不引入新组件。hermes 的对应能力由 T3 的 linkage onAutoRebind 承载，不重复实现。
  2. **unsupported 门控**: `AiConnectionSelect` 的 `unsupported.map` 置灰块与协议脚注包在 `canManageConnections` 条件内（该字段已在 accounts 响应，AiConnectionField 透传给 AiConnectionSelect 新 prop）；普通用户隐藏。已选中不兼容项的解释保留（AMB-431）。
  3. **AMB-318 收尾**: 状态核实（generic gateway→pi 投影已实现，5645da412e）→ 按验收建议跑一遍（pi agent 配置页可见网关连接→run env 注入→composer 目录）→ 关单。
- 验证: jsdom——mismatch 自动改绑/提示两分支；unsupported 列表对 canManageConnections=false 隐藏、true 置灰；浏览器实测 pi agent 网关连接可见性
- 依赖: T2（同文件）；可与 T3 并行

### T5 测试契约重定位（AMB-450）+ 新语义用例
- 按 origin 17 用例新契约重写 `AgentConfigForm.render.test.tsx`（品牌归一化），fork-era 断言迁移: provider 清理（T1/T2/T4）、hermes 双路径（T3）以新 UI 宿主重驱动；fork-only 无法驱动场景 it.skip + TODO(port)
- 验证: 全绿 + 新用例覆盖 PRD A1–A3

### T6 AMB-318 pi-custom 投影 + 矩阵放行（独立立项，不阻塞 T1–T5）
- 范围已锁定（见 AMB-318 描述）: `routing.kind=pi-custom` 连接类型、`managedProviderRouting` pi 分支投影（PILIBALA_PI_PROVIDERS + envKey 注入、凭据留 vault）、`isAiConnectionCompatible`/`isAiRoutingCompatible` pi-custom 分支、`validateModelCatalog` 同步
- 验收: 按 AMB-318 验收建议执行

## 明确不做
- preview-pause 调试器移植；共享路由层语义变更；pi 配置文件机制重做；上游 compat-effect 移除。

## receipts（完成后追加）
- 2026-12-13 服务端缝补漏收尾 — commit 9f2bad3c32：12-08 squash merge 采用 upstream 单参 `listAdapterModels(type)`，route 传入的 `?provider=` 在 registry 被静默丢弃（hermes adapter `listModels()` 无 provider 按设计返回 `[]`），T1–T6 只覆盖 UI 半边，per-provider 模型目录自 12-08 起全部空返（HM-Cli 下拉仅剩 当前+detected+Default）。修复=恢复 pre-merge `listAdapterModels(type, provider?)` 并线程至 `adapter.listModels(provider)`；新增 2 个回归测试锁 provider 线程（registry.test.ts 69/0）。实测：`/adapters/hermes_local/models?provider=nvidia` 0→33；opencode openrouter 对照 466 不变；HM-Cli 下拉 3→34 项。教训已沉淀 source-upstream-upgrade skill：删 fork 标识符的 merge 缝补必须按行为回归对待（UI 层 parity 修复不覆盖 server 缝）。
- 2026-12-08 T1+T2 — commit e19d2c3d76：切换尾分支 `{}` → `{ provider: undefined }`（含 pre-merge 注释原样回填）；AiConnectionField 调用处新增 hermes onChange provider 清除 + `onClear`（恢复 "Default connection" 选项，R2b/D15）。验证：typecheck 0 错；AiConnectionField 19 绿 + ProviderModelLinkageSelect 18 绿 + AgentActionButtons 8 绿；:3104 部署后浏览器实测 dfdf（codex_local）Connection 下拉出现 "Default connection" 选项（index-CYNP9ZW9）。偏离：A1 的 jsdom 切换断言与 A2 的 auto-rebind 断言随 T5 新契约文件落（现 render 契约文件为 AMB-450 待重定位状态，不往 38 失败的文件里加用例）；A2b 已浏览器级验证。
- 2026-12-08 T3 — commit b10cf5c5a8：hermes 原生路径移植——恢复 adapterProviders 查询/hasProviderCatalog/selectedModelProvider（legacy auto→""）/detectedHermesModel 探测/linkageProviderBaseUrl/modelProvider hermes 分支/autoReboundConnection 状态 + handleConnectionAutoRebind；渲染层 hermes 分支 = "Model provider" NativeSelect（native Default 项）+ ProviderModelLinkageConnection（advancedConnection，onBindingChange/onBindingClear 含 provider 清除）+ ProviderModelLinkageModelSelect（onAutoRebind + AMB-326 T0 pin-provider）；非 hermes 保持上游基底（AiConnectionField+ModelDropdown）。验证：typecheck 0 错（修一处 TS 窄化：分支内 allowDefault/required 求值为常量 true/false）；三套件 33+1 绿；:3104 部署后浏览器实测 Amber Robotics/HM-Cli：provider 下拉第一项 "Default (Hermes config) — nvidia"、宿主目录 50+ providers、"Hermes default: nvidia/llama-3.3-flash" 提示行、"Advanced: Connect a provider account" 折叠托管入口、Model 选择器正常（index-BkO4Hqgz）。偏离：A2 的运行时 auto-rebind 实测留待有网关连接可绑时验证（组件层 onAutoRebind 行为已由 ProviderModelLinkageSelect 套件覆盖）；modelDropdownProps 按 ModelDropdownSiteProps 契约补 allowDefault/required（hermes 求值为 true/false）。
- 2026-12-08 T4 — commit 5e70670953：①非 hermes mismatch 处理——ModelDropdown onChange 接入 resolveConnectionModelLinkage（仅修复"有 routing 绑定且不服务所选模型"，空绑定不静默改路由），经 handleConnectionAutoRebind 改绑 + 非 hermes 分支渲染 rebind 提示行；②unsupported 门控（裁决 #3）——AiConnectionSelect 新增 canManageConnections prop（默认 true 保持其它调用面行为），AiConnectionField 透传 accounts 响应字段，unsupported 置灰块+协议脚注仅管理权限可见，已选中不兼容项的解释保留（AMB-431）；③AMB-318 收尾——浏览器验收 pi02 adopt 态连接选择器可见"全员 Nvidia chat_completion"网关连接可选、responses 类置灰、Default connection 在位，评论+关单（done）。验证：typecheck 0 错；三套件 33+1 绿。
- 2026-12-08 T5 — commit 06120e94da：AgentConfigForm.render 契约重定位（AMB-450）——旧 202 用例（38 失败钉在 pre-rewrite 表单）替换为 origin 17 用例新契约（品牌归一化一次通过）+ 3 条 fork 平价回归（T1 切换清 provider / T3 hermes native catalog + provider-scoped discovery / T2 表单级 onClear→Default connection）。现状 20/20 绿。逐 adapter 浏览器验证矩阵（9 类型：hermes_local/codex_local/opencode_local/pi_local/kimi_local/cursor/hermes_gateway/pilibala_runner/process）全部与 merge 前语义一致（commit e4f1dfebee，PRD §3.2 两态呈现校正）。偏离：旧契约未迁移断言或由新回归覆盖、或随上游 UI 重写废弃（AMB-450 关单记录）；全量套件 ~450 失败/34 文件为 12-08 merge ui 收敛批次遗留（基线 merge commit 上即 380 失败，失败集合对比+隔离重跑证明与本次改动无关）→ 跟踪单 AMB-451。
