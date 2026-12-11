# 设置页现代化嫁接图谱（AMB-452 侦察，纯分析）

- 日期：2026-12-11 · 状态：分析完成，未改任何源码
- 对照对象：fork HEAD `84113412cb`（clip_fork）vs origin `cc102faf`（经 `/home/amber/paperclip_origin` 对象库 `git show` 提取；注意该 checkout 的工作 HEAD 停在 `5e3f843e48`，与 cc102faf 同主题不同提交，blob 以 cc102faf 为准）
- 方法：双侧文件全量提取到 scratch → `diff -u` 全量比对（AgentConfigForm 差异仅 734 行）；对 Tier B 全表面（ai-connections/*、adapters/*、hermes 两侧 config-schema）逐一做 fork↔cc 与 merge-base↔cc 双向 diff；符号行号以 fork HEAD 工作树（已验证与 84113412cb 一致）为准
- 语义权威：`docs/design/connection-provider-model-parity-prd.md`（§3.1–§3.7）、`doc/plans/2026-12-08-connection-provider-model-parity-plan.md`（T1–T6 receipts）、rebrand-playbook L149–169、`doc/plans/2026-12-10-ui-align-artifacts.md`

---

## 0. 核心结论（先读）

1. **origin cc102faf 的 AgentConfigForm.tsx 与 12-08 merge base（b1d825e252）字节一致**（diff = 0 行）。origin 的"新版布局"就是 fork 在 12-08 merge 已采纳、又在 T1–T5（e19d2c3d76/b10cf5c5a8/5e70670953/06120e94da）上补回 fork 语义的那套骨架。**表单本身不存在"待换的新版基底"**：fork HEAD 表单 = origin 布局 + 4 个 fork 功能块 + 品牌 token，fork ⊇ origin。
2. ai-connections/* 同样基本冻结：origin cc102faf 相对 merge base 仅 `useAiConnectionDefaults.ts` 演进（account_changed 409 修复，11 行）——**fork 已含该修复**（fork↔cc 仅品牌差异）。
3. 因此阶段 2 的真实工作量不在表单重排，而在 **4 个双向分歧的 ai-connections 载体文件**（AiConnectionField / AiConnectionSelect / useConnectionModels / AiProviderSetup，外加 PoolConnector 一处）：fork 侧是"fork-era 版本 + fork 功能提交"，origin 侧是 merge-base 原版——fork 功能块（onClear/canManageConnections/compat-requirement/目录富集）要移植到 base 版的运动/分析掩码/harness-auth/多 provider 连接流之上。
4. 两处 playbook 记录需修正（本文为准）：
   - L168"quiet/verbose 是 origin 没有的 key"——**对 cc102faf 已不成立**：origin 的 hermes_local schema 同样有 quiet/verbose（`packages/adapters/hermes/src/server/config-schema.ts` cc 版 L81/L88）。真正的 fork 差异是 (a) **语义**：fork 的 quiet=纯展示层转录过滤（正交输出契约，`ui/src/adapters/transcript.ts:15` quietTranscriptFromAdapterConfig），origin 的 hint 是"给 Hermes 传 `--quiet`/`--verbose` 标志"；(b) hermes_gateway schema 的 quiet/verbose/promptTemplate 三个字段 fork 独有；(c) hermes_local schema 的 ACP engine 块（engine/agentCommand/mode/nonInteractivePermissions/permissionMode/stateDir/warmHandleIdleMs）+ `pilibalaApiUrl` 键名（origin 为 `paperclipApiUrl`）。
   - L168"quiet/verbose 的 surface 是 NewAgentSetup ~L1568 onlyKeys"——**已失效**：12-08 origin 重写移除了该调用面；现树 `onlyKeys`/`hiddenKeys` 仅在 `ui/src/adapters/schema-config-fields.tsx:326/416`、`ui/src/adapters/types.ts:22` 定义，**全仓零调用点**（休眠 API）。quiet/verbose 的设置页表面 = 服务端 config-schema → `SchemaConfigFields` 通用渲染（hermes_local 的 UI adapter `ui/src/adapters/hermes-local/index.ts` 直接 `ConfigFields: SchemaConfigFields`）。
5. 品牌归一化规则照旧（`@pilibalaai/`、pilibala_runner、Pilibala Sandbox 等），对照中全部按可忽略噪声处理；下文不再逐条标注。

---

## 1. 区块对照表（fork 84113412cb ↔ origin cc102faf）

fork 行号 = `ui/src/components/AgentConfigForm.tsx` @ 84113412cb；origin 行号 = 同文件 @ cc102faf（fork 5150 行 / origin 4928 行，差 222 行 ≈ fork 功能块）。"一致"= 除品牌 token 外无差异。

| UI 区块 | fork 行号 | origin 行号 | 对照结论 |
|---|---|---|---|
| Identity（edit-only：名称/头像/负责人等） | L2003–2130 | L1953–2080 | **一致**（无语义差异） |
| Harness 选择 + 切换 handler（编辑态） | L2134–2262 | L2084–2212 | **fork 语义 1 处**：本地→本地尾分支 `{ provider: undefined }`（fork L2254，R1/T1）vs origin `{}`；其余（external/dedicatedAcpx 分支、runner transition、模型默认值表）一致 |
| Connection 绑定（AiConnectionField 调用点，非 hermes） | L2269–2292 | L2219–2242 | **fork 语义 3 处**：① 调用守卫排除 `hermes_local`（fork L2269，origin 不排除）；② onChange 内 hermes provider 清除（fork L2278–2280，R2/T2）；③ `onClear`（fork L2283–2292，"Default connection"，R2b/D15/T2）。origin 调用点无 onClear、无 provider 清除、且对 hermes_local 也渲染连接区（违反 PRD §3.1，若照抄即回归） |
| Runtime adapter 配置字段（`renderAdapterFields("adapter")`） | L2345 | L2295 | 接线**一致**（`fieldsUiAdapter.ConfigFields` + `ClaudeLocalAdvancedFields`，fork L1380–1383）；字段内容差异走服务端 schema（见 §2d） |
| **hermes 原生路径（fork 独有块）** | L2346–2455 | **不存在**（origin 全文 0 处 `hermes_local`） | "Model provider" NativeSelect（Default (Hermes config) 首项 + 宿主探测，fork L2353–2379）；`ProviderModelLinkageConnection`（legacy+advancedConnection+onBindingChange/onBindingClear，L2382–2407）；`ProviderModelLinkageModelSelect`（onAutoRebind + AMB-326 T0 pin-provider 的 onModelSelect，L2409–2454）。origin 对 hermes_local 走与非 hermes 完全相同的 AiConnectionField+ModelDropdown 路径 |
| Model 绑定（非 hermes ModelDropdown 分支） | L2460–2570 | L2310–2420 | **fork 语义 2 处**：① onChange 内 `resolveConnectionModelLinkage` mismatch 自动改绑（fork L2504–2512，R4/T4）；② auto-rebind 提示行 `autoReboundConnection`（L2562–2565）。allowDefault/required 表达式、groupByProvider、creatable 等一致（品牌除外） |
| Effort/Thinking 档位 | L1721–1745 起 | 对应一致 | **一致**（thinkingEffortKey 三元、openCode/claude/kimi 档位表、showThinkingEffort 条件均无 fork delta） |
| Configuration / Advanced / Environment / Secrets / Run policy | L2634 / L2707 / L2723 / L1877 / L2749 | 对应一致 | **一致**（"Pilibala Sandbox" 标签、raw-tracing 文案为品牌；runPolicy 折叠结构一致）。create 态 HarnessSelect（L4699 区段）与 native model presentation（L4866 区段）同样一致（品牌除外） |

补充：fork 相对 origin 多出的**状态/查询块**（服务 §1 的功能块）：`configuredModelProvider`/`selectedModelProvider`（L1192–1195）、`adapterProviders` 查询（L1196–1203）、`hasProviderCatalog`（L1204）、`detectedHermesModel` 探测（L1205–1212）、`runtimeAiBinding`/`usesManagedConnection`（L1213–1216）、`linkageProviderBaseUrl`（L1217–1219）、`modelProvider` hermes 三元（L1220–1224）、`autoReboundConnection` + `handleConnectionAutoRebind`（L1231–1243）。origin 的 `modelProvider` 只有 opencode/runnerProvider 两元（cc 版 L1181）。

---

## 2. fork 功能块清单及嫁接点（任务 a–e）

### a. ProviderModelLinkage 选择器接线（call-site prop wiring，D15 教训）
- 组件宿主：`ui/src/components/ai-connections/ProviderModelLinkageSelect.tsx`（**fork 独有文件**，origin 树无此文件；全仓唯一生产调用方 = AgentConfigForm，NewAgentSetup 用的是裸 AiConnectionField）。
- 编辑表单接线链（全部在 fork AgentConfigForm）：
  - `ProviderModelLinkageConnection` L2382–2407：`legacy`+`advancedConnection`，`onBindingChange`（L2393–2399：mark aiConnection + **mark adapterConfig.provider=undefined** + accountBoundCatalog 刷新）、`onBindingClear`（L2403–2406：aiConnection:null + provider:undefined）。
  - 组件内转发：`ProviderModelLinkageSelect.tsx` L375–379（`initialWizardProvider/Protocol/BaseUrl ← wizardPresets`，`onChange=onBindingChange`，**`onClear=onBindingClear`**）→ `AiConnectionField` L2283 链 → `AiConnectionSelect` 渲染 "Default connection" 项。
  - `ProviderModelLinkageModelSelect` L2409–2454：`onAutoRebind=handleConnectionAutoRebind`（L2413）、`onModelSelect` 内 AMB-326 T0 pin-provider（L2425–2447：Default 态下从 provider-scoped catalog 选模型时 `mark("adapterConfig","provider",modelProvider)`，防孤儿 pair）、`providerBaseUrl=linkageProviderBaseUrl`（L2418）、`modelDropdownProps`（L2454–2467：allowDefault true/required false 的 hermes 常量表达式）。
- **D15 教训落点**：嫁接任何新基底时，prop 接线必须在**表单级**有 render 断言（"Default connection" 选项出现），组件级测试不能替代（AiConnectionField.test 19 绿但表单漏传 onClear 的前科）。
- 嫁接点：表单已接好（现状即 T2/T3 产物）；若未来换基底，接线锚点 = 上列行号，勿动组件内部。

### b. Default connection 语义（AiConnectionSelect onClear）
- `ui/src/components/ai-connections/AiConnectionSelect.tsx`（fork 版）：`onClear` prop L43/50；`change()` 的 `id==="default"` 分支 L106；触发器 value 映射 `value?.connectionId ?? (onClear ? "default" : "")` L133；触发器文案 "Default connection" L148–149；SelectItem（RotateCcw 图标）L154–158。
- `AiConnectionField.tsx`：`onClear` prop L77/88 + 转发 L184（fork 版；origin 版字段**无此 prop**）。
- 表单调用点：AgentConfigForm L2283–2292（清绑定 + hermes provider 清除）。
- **嫁接冲突**见 §4-2：origin 同文件有互斥的 `harness_auth` 触发器映射。

### c. adapterProviders 查询 + auto-rebind
- `adapterProviders` 查询 L1196–1203（`agentsApi.adapterProviders`，enabled: isLocal）；`hasProviderCatalog = hermes_local || catalog.length` L1204；`linkageProviderBaseUrl` L1217–1219；`detectedHermesModel` 探测 L1205–1212（enabled: hermes_local && !selectedModelProvider）。
- `handleConnectionAutoRebind` L1232–1243（mark aiConnection + hermes provider 清除 + 去重守卫）+ `autoReboundConnection` 提示 L2562–2565。
- 两条触发路径：hermes 经 `ProviderModelLinkageModelSelect.onAutoRebind`（L2413）；非 hermes 经 ModelDropdown onChange 内 `resolveConnectionModelLinkage`（L2504–2512，fork 独有 lib `ui/src/lib/connection-model-linkage.ts`，origin 无此文件）。
- 嫁接点：查询/状态块为表单内自包含块（L1189–1243），换基底时整块平移；`resolveConnectionModelLinkage` 调用嵌在 ModelDropdown onChange 内，需按新基底 onChange 结构重缝（保持"仅修复实际 mismatch、不静默改路由无绑定态"语义）。

### d. adapter 配置字段（schema-config-fields，含 quiet/verbose）
- 渲染链：服务端 `GET /api/adapters/:type/config-schema` → `ui/src/adapters/schema-config-fields.tsx`（通用渲染；fork 增量仅 `onlyKeys`/`hiddenKeys` 两个过滤器 prop，L326/416，现零调用点）→ 各 adapter：hermes_local = `SchemaConfigFields`（`ui/src/adapters/hermes-local/index.ts`）；pi_local = `ui/src/adapters/pi-local/config-fields.tsx`（SchemaConfigFields + instructions-file 字段，AMB-333）；hermes_gateway = `ui/src/adapters/hermes-gateway/config-fields.tsx`（自绘字段含 quiet/verbose/promptTemplate toggle，L139/259–260）。
- **schema 差异（fork↔origin cc，`packages/adapters/hermes/`）**：
  - `src/server/config-schema.ts`（hermes_local）：双端共有 provider/timeoutSec/graceSec/maxTurnsPerRun/toolsets/persistSession/worktreeMode/checkpoints/**quiet/verbose**/promptTemplate；fork 增 engine/agentCommand/mode/nonInteractivePermissions/permissionMode/stateDir/warmHandleIdleMs（ACP engine 块，含 visibleWhen engine=acp/cli）+ `pilibalaApiUrl`（origin `paperclipApiUrl`，键名随品牌，**非可改**）。quiet/verbose 的 **hint 语义分叉**：fork = 纯展示/正交契约（quiet 不传 flag，verbose→DEBUG 诊断），origin = "Pass Hermes --quiet/--verbose"。**保 fork**（否则 toggle 含义静默改变）。
  - `src/gateway/server/config-schema.ts`（hermes_gateway）：fork 增 quiet/verbose/promptTemplate 三字段（origin gateway schema 无）。
- 转录消费端：`ui/src/adapters/transcript.ts`（quietTranscriptFromAdapterConfig/quietTransformTranscriptEntry，12-10 对齐块 1a 已恢复）——设置页 toggle 的行为兑现处，属隔离区随行保护对象。
- 嫁接点：此表面**无 origin 增量可采**（origin==base），维持 fork 版即可；验收用 `GET /api/adapters/hermes_local/config-schema` / `hermes_gateway/config-schema` 断言字段集与 hint。

### e. adapter-aware 行为（aiProviderForAdapter / 不渲染连接区的预期）
- `aiProviderForAdapter`：`ui/src/components/ai-connections/AiConnectionField.tsx` L32–47。映射表：claude_local→anthropic、codex_local→openai、opencode_local→openrouter、pi_local→openrouter、grok_local→xai、copilot_runtime→github、antigravity_runtime→google、gemini_local→google、hermes_local→openrouter。
- **映射表缺席的 adapter（kimi_local、cursor、cursor_cloud、hermes_gateway、process、pilibala_runner、openai_dot、muse）→ undefined → `if (!provider) return null`（L92）→ 不渲染 connection 区——这是设计预期**（playbook L149），验收矩阵按"缺席=通过"记。
- 编辑表单的 adapter-aware 分支：hermes_local 走原生路径块（§1），其余 local 走 AiConnectionField+ModelDropdown；`aiRoutingHarness(adapterType, provider, acpxAgent)` 在两个调用点把 adapter 折算为路由 harness（L2269、L2396 区段）。

---

## 3. 双向分歧文件（阶段 2 的实际移植面）

origin cc102faf 对以下文件 == merge base 原版；fork 版 = fork-era 版本 + fork 提交。移植方向：**以 origin（=base）版为基底，把 fork 列移植上去**。

### 3.1 `AiConnectionField.tsx`（fork↔cc 差 298 行，最大的分歧面）
- **fork 侧（保留移植）**：
  1. `onClear` prop + 转发 AiConnectionSelect（D15/R2b）；
  2. `canManageConnections={accounts.data?.canManageConnections ?? true}` 转发（T4/PRD §3.7-3）；
  3. 兼容校验重写：`isAiConnectionCompatible(aiConnectionCompatRequirement(connections, value, currentUserId), adapterType, model)`（fork lib `@/lib/connection-model-linkage`），含 opencode/pi 的 model 在场守卫 `!["opencode_local","pi_local"].includes(adapterType) || Boolean(model)`；
  4. 向导预选 prop：`initialWizardProvider/initialWizardProtocol/initialWizardBaseUrl` → AiProviderSetup `initialProvider/initialProtocol/initialBaseUrl`（消费方：ProviderModelLinkageSelect wizardPresets L375–377；AiConnectionField.test L91 有契约）。
- **origin/base 侧（采纳）**：
  1. `AccountDialogBody/AccountDialogView` 动效（AnimatePresence/MotionConfig + CARD_ENTER/EXIT + ResizeObserver 高度动画）+ `viewGeneration/showSetup/closeConnection` 代守卫（fork 用裸 setState，无动效）；
  2. `ANALYTICS_MASK_CLASS` 掩码类（select/DialogTitle/Dialog 文案，origin 分析加固，playbook 对齐教训 (e)）；
  3. `multiProviderHarness`（pi/opencode）从 model 前缀推断连接向导 provider（`model?.split("/")[0]` + supportedMultiProviders 白名单）；
  4. `apiKeyOnlyHarness`（pi/opencode）强制 `method:"api_key"` + `fixedMethod`；
  5. CredentialStep 增参：`defaultAccountDialog`/`onOtherModels`/`defaults`/`loginAgentId`（两侧 CredentialStep 组件均已有这些 props，仅字段是否传不同——无传递性组件改动）；AiProviderSetup `providerGrid`/`hideProviderHeading`；
  6. Google 命名 "Antigravity"（fork 仍 "Gemini"）。
- 冲突缝：origin 的 `provider = multiProviderHarness ? 推断 : aiProviderForAdapter(...)` 替换 fork 的 `provider = aiProviderForAdapter(adapterType)`——合并时两者共存（推断只作用于 pi/opencode，预选 prop 只作用于 hermes 链）。

### 3.2 `AiConnectionSelect.tsx`（差 135 行）
- **fork 侧**：onClear/"Default connection" 项（§2b）；`canManageConnections` + `unsupported` 置灰列表 + 协议脚注（L86–95/174–178/195–203，AMB-431 可见性 + §3.7-3 门控）；文案 "Create a connection…"。
- **origin/base 侧**："Use harness sign-in" 项（`harness_auth` SelectItem + 触发器映射 `?? (onUseHarnessAuth ? "harness_auth" : "")`）；文案 "Connect an account…"；responsible_user 项条件 `canUseDefault || value?.mode === "responsible_user"`（fork 为 `personal && canUseDefault`，语义差：origin 在已处于 responsible_user 态时保留选项可见）。
- **当前 fork 侧潜伏缺口**：NewAgentSetup L1233 对 multiProvider 传 `onUseHarnessAuth`，但 fork 版 Select 不渲染 harness_auth 项（change() L107 有分支、选项不可见）——create 流的 "Use harness sign-in" 供能当前是死的；合并 origin 的该项即顺带修复（需合并触发器映射，见 §4-2）。

### 3.3 `useConnectionModels.ts`（差 107 行）
- **fork 侧（全部保留，origin==base 无可采）**：目录按传输解析 id 去重（seenIds + aiRoutingModel）；`refreshRoutingModels`（gateway/local 连接的服务端重发现，走 **fork 独有 API** `aiConnectionsApi.refreshModels`，`ui/src/api/ai-connections.ts:16`，POST `.../models/refresh`）；`deriveCatalogProviders`/`resolveCatalogRoutingKind`（**fork 独有 lib** `ui/src/lib/model-selection.ts`，AMB-326 P2 连接归属路由）；导出 `routingKind`、`pending`。
- 风险关联：composer 联动（ComposerRunSettingsPicker）与 runtime 页共用此 hook，任何"采纳 origin 版"都会同时打断两处（playbook 裁决 ④）。

### 3.4 `AiProviderSetup.tsx`（差 72 行）
- fork 增：`initialBaseUrl` prop（L79/95 + baseUrl 初始值 L132）+ gateway/local 说明文案（远程端点/仅 localhost 语义，L352–357）；origin 侧的 `providerGrid`/`hideProviderHeading` 参数两侧都有。
- 3.1-4 的预选链终点，随 AiConnectionField 合并顺带移植。

### 3.5 `AiConnectionPoolConnector.tsx`（差 39 行，低优先）
- fork 用 `createUuid()`（`@/lib/uuid`）替代 `crypto.randomUUID()`（非安全上下文 LAN HTTP 兼容）；品牌常量。采纳 origin 版时需回植 createUuid（或确认 origin 的 LAN 修复覆盖此点——origin 末段提交同主题但此处仍用 crypto.randomUUID，**保留 fork 写法**）。

### 3.6 fork 独有文件（origin 无对应，无"基底"问题，随行保护）
`ProviderModelLinkageSelect.tsx`(+test 18 用例)、`AiConnectionField.test.tsx`、`lib/connection-model-linkage.ts`(+test)、`lib/model-selection.ts`(+test)、`ui/src/api/ai-connections.ts` 的 refreshModels 成员。

---

## 4. 风险清单（origin 新版 × fork 语义冲突点）

1. **hermes 语义整体缺位（最高风险）**：origin 表单对 hermes_local 无任何特判——照抄 origin 调用点会同时丢 R1/R2/R2b/R3/R4 五项（连接区对 hermes 误渲染违反 PRD §3.1）。表单块必须保持 fork 版调用点，不参与"跟 origin"的任何整文件替换。
2. **AiConnectionSelect 触发器映射互斥**：fork `onClear ? "default"` vs origin `onUseHarnessAuth ? "harness_auth"`。合并必须改为组合映射（`value?.connectionId ?? (onClear ? "default" : onUseHarnessAuth ? "harness_auth" : "")`）且两个 SelectItem 并存，否则一侧供能静默消失（D15 前科同型：call-site/prop-wiring 级丢失，组件测试全绿）。
3. **连接向导行为分叉**：origin 的 multiProviderHarness 推断 + apiKeyOnlyHarness 会改变 pi/opencode 打开向导时的 provider/method 默认；与 fork 的 compat-requirement 校验、hermes 预选链共存时需 jsdom 双路径用例（pi：模型前缀→provider 推断 + api_key 固定；hermes：wizardPresets 预选不回归）。
4. **兼容校验双实现**：origin `isAiConnectionCompatibleForSelection(value, adapterType, model)` vs fork `isAiConnectionCompatible(aiConnectionCompatRequirement(...), ...)`。取 fork 版（信息更全：connections+currentUserId），但保留 AMB-431"已选不兼容项解释"渲染（两侧都有，注意条件差异 §3.2）。
5. **quiet/verbose 语义静默漂移**：若采纳 origin schema 的 hint 文案，toggle 含义从"展示层过滤"变成"CLI flag 透传"，与 `ui/src/adapters/transcript.ts` 管道矛盾。schema 文件禁入 origin 化清单。
6. **fork-only API/lib 断链**：`aiConnectionsApi.refreshModels`、`lib/model-selection`、`lib/connection-model-linkage`、`ProviderModelLinkageSelect` 是 4 个分歧文件的依赖根；任何整文件替换先跑符号 grep（playbook 对齐教训 (a)：禁盲目盲替换）。
7. **Brand-normalize 陷阱**：`pilibalaApiUrl` 是运行时键名（服务端消费），品牌归一化脚本不得触碰 schema key 字符串；`__pilibala_custom_model__`（ModelDropdown native 态哨兵值）同理。
8. **测试契约**：AiConnectionField.test/ProviderModelLinkageSelect.test 是 fork-only 契约文件，合并后必须全绿并**新增表单级断言**（Default connection 项 + harness_auth 项共存渲染）；AgentConfigForm.render 现契约 20 用例是回归底线。

---

## 5. 分阶段实施顺序（每步 = 最小可验证单元）

> 前提修正：表单基底已是 origin 版，阶段 2 = "4 文件移植 + 全面验收"，不是表单重写。全部在独立 worktree + 分支执行（沿用 ui-align 惯例），每步 commit + 套件数回执。

- **P0 冻结基线验证（无代码）**：ui typecheck + build；三套件（ProviderModelLinkageSelect 18 / AiConnectionField / AgentConfigForm.render 20）全绿；§1 区块表逐块 brand-diff 复核（脚本化，同 12-10 方法）。产出：基线数字记录到本文件 §6。
- **P1 AiConnectionSelect 合并（最小单元）**：origin 版为基底 + 移植 fork 的 onClear 项/canManageConnections 门控/unsupported 脚注 + 组合触发器映射（§4-2）+ 文案裁决（建议 fork 版 "Create a connection…"，单独一行 diff 可逆）。验证：AiConnectionSelect.test 全绿 + 新增"两选项共存"用例 + 浏览器实测 codex_local agent 的 Default connection（D15 live）+ multiProvider 新建向导的 Use harness sign-in 供能复活。
- **P2 AiConnectionField + AiProviderSetup 合并**：origin 版动效/掩码/代守卫/multiProvider 推断/apiKeyOnlyHarness/CredentialStep 增参 + 回植 fork 四件（§3.1 fork 侧 1–4，initialBaseUrl 一并）。验证：AiConnectionField.test + ProviderModelLinkageSelect 18 + 新 jsdom：pi/opencode 向导 provider 推断与方法默认、hermes 预选链、compat 双实现行为对拍。
- **P3 PoolConnector createUuid 回植**（若采纳 origin 版；否则跳过）。验证：该组件测试 + LAN HTTP 冒烟。
- **P4 useConnectionModels：零移植确认**（origin==base；fork 版保留），仅跑 composer+runtime 联动回归（ComposerRunSettingsPicker.test + IssueChatThread 相关）。
- **P5 9 适配器验收矩阵（收口）**：按 PRD §3.2/§3.7 + playbook L149 法——每 adapterType 过一遍 /runtime 表单，断言 `[aria-label="Connection"]` 在位性、Default connection 项、hermes 原生路径（provider 下拉首项 Default (Hermes config) + Advanced 折叠 + provider-scoped 目录）、kimi_local/cursor/hermes_gateway/process 连接区缺席=预期、unsupported 门控（普通用户隐藏/管理者置灰）、quiet/verbose 字段经 config-schema 端点断言。hermes_gateway 用 agent 实跑一次 quiet 转录兑现（transcript 管道端到端）。
- 明确不做：表单结构重排（无 origin delta）；共享路由层/矩阵核心；pi 配置机制；上游 compat-effect（D5 保留）。

## 6. 假设与证据

- 假设 1：以 cc102faf blob 为"origin 新版"定义（任务给定；该提交在 12-10 对齐时即 origin HEAD，且相对 merge base 的表单零演进，结论对 origin 后续新提交不敏感——若 origin 再前进，重跑 §0-1 的 base↔new diff 即可增量）。
- 假设 2：`ui-align` worktree（/home/amber/paperclip-ui-align）未再改动这些文件（本次未读它；fork HEAD 的 AgentConfigForm 与 84113412cb 一致已验证）。
- 证据命令：`git show 84113412cb:ui/src/components/AgentConfigForm.tsx` / `git show cc102faf:…`（origin 库）→ scratch diff；`git diff b1d825e252 cc102faf --stat -- <settings surface>`（仅 useAiConnectionDefaults + paperclip-runner/index.ts 两处非零）。
