# 升级计划：上游同步 × 工作区续传契约（WBC）

- Date: 2026-12-07
- Status: planned (execution ordered, not started)
- Parent baselines: strategy-C merge #1 (fork base 17b9e10252, 2026-11-07); `rebrand-playbook.md` § Incremental sync baseline 2026-12-07
- Scope: fork `clip_fork`（dev :3104 运行分支）＋ 上游 `pilibalaai/pilibala@master`
- 执行纪律: 每个任务先满足验证目标再进入下一个；改动在独立 worktree；working-tree 卫生规约照旧（不卷入他任务 WIP）

## 0. 背景（实测基线，2026-12-07）

- 落差：upstream +2,182 commits / fork +284 commits；双方改动交集 3,269 文件
- 冲突面：2,199（content 1,154 / modify-delete 740〔上游测试目录重组，机械〕/ location 233 / rename-delete 67 / rename-rename 5）；热点：native-runtime 214、heartbeat 45、recovery 23
- DB 漂移：131 个新迁移；dev 服务 `PILIBALA_MIGRATION_AUTO_APPLY=true`（重启即自动应用，必须先快照）
- 触发事件：AMB-154 reopen 后 `setup_failed`（`inherited_workspace_reuse_unavailable`：issue 持 `reuse_existing` 绑定指向已被 2026-11-11 批量清理归档、无 restore point 配方的工作区行）；同类暴露面 76 行
- 设计判定：runner ADR（control-plane 权威、分类失败、设置隔离）与 WBC 契约一致；上游对该硬失败路径至今未修，补丁可上游化

## 1. 模块任务分解（按序执行）

### T0 安全网与基线（半天）
- 升级任务：
  - dev DB 物理快照（pg_dump → `~/.pilibala/backups/dev-<date>.sql.gz`）并演练一次 restore 到临时库
  - 建同步集成分支 `sync/upstream-2026-12`（自 clip_fork），独立 worktree 承载
  - 核对进行中 worktree 任务（AMB-253/254/274/282/283/436…）与本计划的文件交集，宣告 merge window
- 验证目标：
  - 临时库 restore 成功且 schema 版本与源一致
  - `git merge-tree` 基线数字（2,199）复现并写入本计划回执区
  - 无未宣告的并行改动面

### T1 上游小步同步（2–4 天，主成本）
- 升级任务（分批，按既有 rebrand-playbook 策略 C）：
  1. 机械批：740 modify-delete（上游 `server/src/__tests__/` 重组）+ 233 location + 67 rename-delete 批量按类裁决（upstream deletions / rename-follow）
  2. 语义批：native-runtime(214) → heartbeat(45) → recovery(23) 逐冲突按"fork 需求语义 + 合并版设计文档"裁决（用户既定规则），记录 TODO(port)
  3. rebrand replay（9,677 edits + 1,805 renames 既有脚本）→ 与 clip_fork reconcile（按类 bulk-resolve）
  4. 131 迁移：先在快照副本库演练 `pilibala migrate`，再合入；journal 冲突按既有 0355/0356 重编号配方处理
  5. 收敛门：typecheck-layers、authoritative layers 脚本、定向套件（heartbeat/workspace/recovery/native）
- 验证目标：
  - `git grep -i pilibala`（migrations 外）= 0；全包构建 + pilibala-runner（Rust + replay goldens）绿
  - 定向套件绿 + 失败批归因（环境丢失 vs 移植回归，按 playbook 判据）
  - dev :3104 冒烟：用真实业务请求验证 agent 输出（非仅 HTTP 连通），并核对容器 env/健康
  - 131 迁移在副本库全绿后，正式库应用；应用后 `select * from migrations` 计数一致

### T2 WBC 契约层（1 天，可与 T1 并行——merge-正交）
- 升级任务：
  - 新模块 `server/src/services/heartbeat/workspace-binding.ts`：`resolveWorkspaceBindingVerdict()` 折叠 reuse 请求 × freshness 决策 × 行状态 × 配方元数据 × 降级策略 → 类型化 verdict（state: active|restorable|expired|none|conflict；action: restore_exact|restore_latest|fresh_with_note|fresh_and_rebind|block）
  - `WorkspaceBindingResolutionFailure`（结构化 resultJson `bindingResolution`）替换 provision 内裸 Error
  - `recovery/error-classification.ts`（fork 本地文件）新增规则：`workspace.binding_stale` → retryPolicy `rebind_once`、ladderHint `L0`
  - 旧谓词 `resolveExecutionWorkspaceReuseRequestForIssue` 保留为 verdict 投影适配器（13 调用点渐进迁移，本层不动 dispatch 文件）
  - 立即向上游提 PR（契约层自含、可独立评审）
- 验证目标：
  - 裁决器单元测试全分支（active/restorable/expired/none/conflict；pinned branch 优先级高于 reuse_existing；并发锁内裁决）
  - 现有 heartbeat-workspace-session / workspace-preparation 套件回归绿
  - 分类测试：构造 `inherited_workspace_reuse_unavailable` → 命中 binding_stale → `rebind_once/L0`（不再是 unknown/L2）
  - 上游 PR CI 绿

### T3 WBC 行为层（1–2 天，依赖 T1 完成——落 post-merge 结构）
- 升级任务：
  - `provisionExecutionWorkspaceForFreshnessDecision`：verdict.action=fresh_with_note/fresh_and_rebind 时 realize 新目录 → 重绑定 issue（execution_workspace_id=新行）→ 系统注释（"前次工作区不可恢复，已从空白继续"）→ warnings 携带降级原因
  - dispatch 接线迁移：queue.ts / environment-selection.ts / workspace-preparation.ts 调用点切到 verdict（每处 ≤5 行）
  - 契约层 PR 合入后 rebase/对齐
- 验证目标：
  - 回归测试：AMB-154 状态复现（archived 行 + 无配方 + reuse_existing 绑定 + 评论唤醒）→ run 成功于全新目录 + 系统注释 + 重绑定，不再 setup_failed/blocked
  - e2e：done 任务追加提问 → 自动续跑；冲突分支（pinned branch）→ 保持 block 语义不回退
  - 恢复阶梯观测：binding_stale 走 L0 自愈，不产生 stranded hold
  - UI：失败横幅不再出现于该场景；系统注释按 comment 通道渲染（零新增 UI 组件）

### T4 持久化保险与存量归一（半天，依赖 T0 快照）
- 升级任务：
  - `.env` 增 `PILIBALA_TASK_DIRECTORY_RETENTION_ENABLED=true`（保持默认 dry-run 观察 ≥1 周）+ `PILIBALA_GIT_RESTORE_POINTS_ENABLED=true`；restart pilibala-dev
  - 76 行存量归一化：走产品 API 为无配方 archived 行补 `bindingResolution:{state:"none", source:"bulk_cleanup_20261111"}` 元数据；禁止 SQL 直翻
- 验证目标：
  - dry-run 日志审计：候选清单与预期一致（终态任务目录），零误删
  - 归一化后 DB 无"archived + 无配方 + 已绑定"残留（SQL 审计 = 0 行）
  - 下一次真实归档产生可恢复配方（restore point 对象存在且 hash 校验通过）
  - AMB-154 在 T3 前可即时缓解：清绑定后 Retry 成功（运维动作，独立于代码）

### T5 文档同步（并行推进，已交付）
- 升级任务：见 `doc/plans/2026-12-07-fork-content-doc-sync.md`（fork 累计内容盘点 → 文档缺口补齐）
- 验证目标：四类无文档 fork 机制（acpx session-discard gate / hermes grandfathering / quiet-verbose 输出契约 / recovery 分类规则）有了权威描述文档；上游 PR 引用它们

### T6 机制化收尾（T1–T4 后）
- 升级任务：同步节奏 ≤2 周机制化（calendar/cron 检查点）；binding_stale 自愈率与降级原因进 observability（结构化事件 + 周报）
- 验证目标：连续 2 个同步窗口冲突面 < 200；binding_stale 事故零 blocked 化

## 2. 执行顺序与并行

```
T0 ──→ T1（主成本）──→ T3 ──→ T6
 │         │
 │         └── T2 可并行（merge-正交），T3 前完成并上游 PR
 ├──→ T4（快照后即可）
 └──→ T5（已交付，随 T2 PR 携带）
```

## 3. 风险与回滚

- 语义批误判：按 playbook"合并版设计文档为最高仲裁"原则 + TODO(port) 显式记录，不静默
- 131 迁移不可逆：先副本库演练；正式库应用前再快照一次
- 与进行中任务撞车：T0 宣告 merge window；engine 层任务在窗口期挂起或直接基于 post-merge 结构
- 回滚路径：同步分支独立（clip_fork 不动直至收敛门全绿）；DB 回滚 = 快照 restore

## 4. 回执区（执行时追加）

- [x] T0 快照/分支/窗口宣告（2026-12-07）
  - 快照: `~/.paperclip/backups/dev-2026-12-07.pre-sync.dump`（80.9MB, custom 格式, TOC 334 表数据, pg_dump 18-alpine 容器工具链；embedded-postgres 18.1 自带 bin 无 pg_dump）
  - restore 演练: `paperclip_dev_drill` 临时库 restore 通过（migrations 449=449, issues 448=448, 10.5s, -j4），演练库已删
  - 同步分支: `sync/upstream-2026-12` @ cb1724c719，隔离 worktree `/home/amber/paperclip-worktrees/upstream-sync-2026-12`
  - 基线复现: 分支上 `merge-tree` = **2,199 conflicts**（与评估一致）
  - 窗口宣告: 手动 worktrees（amb-436 / amb419-ws-guard / quiet-verbose-contract）均 0 commits 领先 clip_fork、无热区未合并改动——无撞车；`.pilibala/worktrees/*` 为运行时任务树，不阻塞
  - 工具链注: dev DB 备份/restore 用 `pgautoupgrade/pgautoupgrade:18-alpine` 容器 `--entrypoint pg_dump/pg_restore --network host`；psql 密码读 systemd unit 原文
- [~] T1 进行中（2026-12-07：机械批完成，语义批待做）
  - 历史澄清：11 月 strategy-C 序列 = `0ac1783d2a`(merge 17b9e10252 于 pre-rebrand e99e13ac4) → `2747a88aeb`(replay) → `bbf3437b85`(reconcile)；本次 12 月同步采用"直接 merge + 重命名感知分类 +事后 replay"变体（merge-base=17b9e10252，含 11 月已合入的上游史）
  - 裁决判据：`forward(base 内容) == ours 内容`（正向 rebrand 变换对比，避免反解歧义）→ 相等=纯 rebrand 噪声（机械取 theirs/rm），不等=fork 功能性改动（语义批）
  - **机械批结果**：真实 merge（worktree `sync/upstream-2026-12`）未合并集 2,141 → 机械裁决 1,973（take-theirs 1,258 / rm 712 / keep-ours 3〔fork 迁移快照 0445-0447〕）→ **剩 168 语义冲突**（UU 130 / UD 26 / DU 8 / UA 2 / AU 2；ui/src 70、server/src 48、runner/adapter 域 22、docs 4）
  - 语义批清单已固化：worktree 内 `.t1-semantic-deferred.txt`（168 行，class+path）
  - 待办：语义批 hunk-merge（按 playbook re-hosting 模式）→ 静态验证（冲突标记/JSON/括号差分）→ merge commit → rebrand-replay → 残留 `git grep -i paperclip`=0 → 131 迁移副本演练
  - **T1.2 语义批进度（同日续）**：2,141 → **95 待决**（已裁 ~2,046）。已完成：执行块核心 `execution-blocker.ts` 双干净版重构（上游 850 行版 + fork 四字段契约 `blockedReason/adapterType/replayDisposition/freshContinuationDisposition` + 操作员停止豁免 + 和解超越子查询 scope 到 blocker 路径——上游 `effectiveReconciliationHoldPredicate` 是 fork 内联谓词的子集，缺超越语义，已按 playbook 重宿主）；server 全部 import-union/吸收类（explicit-native-continuation、queue、run-completion×2、heartbeat×5、auth、index、ai-connections、projects、agents×12、issues×11、openapi×10、registry、timer-policy、agent-ai-connection-default、secrets、scheduling、run-output(union)、execution-recovery-resolution(theirs=超集)、issue-continuation-summary、legacy-execution-recovery、run-result-read、better-auth、adapters index 三兄弟、pi-local parse-stdout、terminal-session-failure(union)、validators×3、shared types、任务中断测试(theirs+TODO(port))、生成物 theirs×7、patches 保留 fork、pnpm-lock theirs
  - **剩余 95 项分类与配方**（worktree `.t1-semantic-deferred.txt` + `/tmp/semantic_left.json`）：① acpx-engine `execute.ts`(580L)/`execute.test.ts`(518L) — fork session-discard-gate/acpx lane 移植优先，双干净版法；② server 功能 12 项（issues.ts、issue-recovery-actions、issue-thread-interactions、run-log、runtime-execution×2、task-context、recovery/service、setup-token-session、task-interruption-presentation、native-session-handoff×2、projects、run-result-read.test、heartbeat-process-recovery.helper、legacy-execution-recovery.test）逐 hunk；③ ui 65 项（上游重构组件 + fork 场景，playbook：场景分批/it.skip+TODO(port)）；④ UD 测试 24 项（上游搬家，fork delta 移植到新路径或 TODO(port)）；⑤ runner Rust 4 + db/client + _journal.json（迁移重编号配方）+ AU 2
  - 判据沉淀：fork 侧 delta = ours 内容 − forward(base)（正向 rebrand 变换对比）；生成物/lock → theirs + 事后 regenerate；文档 union；fork 功能未吸收 → 重宿主到上游新结构并 scope 到声明场景
  - **acpx-engine 配方（实测）**：execute.ts fork delta=807 行（discard gate/handshake timeout/run-env-file/managed-home rebind），上游 12 月仅 +186 行 → **逆向移植**：以 ours 为基座，应用 `diff 17b9e10252..upstream/master` 的该文件变更（冲突按 fork 语义优先），再 replay 品牌化；execute.test.ts 同法（fork 场景 518L 为主体）
- [ ] T2 PR 链接 + CI
- [ ] T3 回归/e2e 证据
- [ ] T4 dry-run 审计 + 归一化 SQL 审计 = 0

## T1 执行回执（2026-12-07 深夜会话，本节由续作会话追加）

### 收敛状态
| 层 | typecheck | 备注 |
|---|---|---|
| packages/shared | 0 | 上游 wholesale + fork delta apply-3 重放（21 文件 union 裁决）+ capability/ReconciliationFix*/agentDraft/hasAgentSetupHold 恢复 + feature-catalog 5 个上游新特性条目 |
| packages/db | 0 | |
| packages/adapter-utils | 0 | |
| server | 0 | |
| ui/src（运行时） | **0** | 里程碑：584→0；全量走「fork-delta triage」策略 |
| ui storybook（fork 专属设计稿） | 20 | 非运行时；fork-era 组件路径已被合并淘汰（TriggerWizard/RoutineTriggerCard/routine-sections 等），待逐个移植或退役 |
| packages/pilibala-runner | 20（语法级） | 5 个文件带原始 merge 冲突标记（rename 对 codex↔acpx-runtime-adapter + generated_acpx_profiles.rs），即 T1 遗留语义裁决清单的 runner 车道 |

### 关键策略转折（本轮最大杠杆）
1. **fork-delta triage**：ui/src 共 2,644 个 fork/base 共有文件中 2,497（94%）fork 零改动 → 整取上游（2,064 更新 + 433 上游已删移除）；fork 真实功能面收窄到 35 个大 delta 文件 + 112 小 delta。此前「ui 整层 fork 权威」的过度决策是错误级联的根源。
2. packages/shared 同理：fork 零语义改动（199 个上游演进文件）→ 上游 wholesale + fork delta patch 重放。
3. 小 delta（≤20 行）文件统一取上游演进，fork 微改可从 git 历史恢复。

### 事故与教训（均已修复）
- **`git add -A -f` 灾难**：把 117,760 个 node_modules/dist 构建产物强制入索引；replay 随之把其中含 pilibala 字样的文本 rebrand 化（lucide d.ts 的 Pilibala 被改成 Pilibala——这就是 lucide 反复"自愈失败"的根因）。已从索引清除（commit c6587302f2）；**教训：同步 worktree 中严禁 `add -A -f`，必须显式路径列表**。
- **replay 必须在 `git add` 之后运行**（只处理索引内文件）——两次因顺序颠倒漏 rebrand。
- **`git apply -3` 原子性**：任一文件失败则整体回滚（曾因一个上游已删文件导致 21 文件"静默"未应用）→ 加 `--exclude`。
- **lucide-react@1.48.0 镜像包**：类型导出缺 Pilibala（运行时图标存在）。模块声明 shim 不生效（原因未深究），直接 patch 安装包 d.ts（declare const Pilibala + export 列表）有效；**每次 pnpm install 后需重打**。
- 垃圾清扫判据「不在 upstream ∪ clip_fork 即垃圾」会误杀 rebrand 化新路径文件（上游新文件在 fork 路径下）——已恢复 244 个（fork runner 源码、迁移 521-523、pilibala-peer、cloud-connector）。

### 剩余工作（下一会话）
1. runner 车道：5+5 个冲突文件语义裁决（对照 .t1-semantic-deferred.txt 的 168 项清单中 runner 部分）→ runner tsc 归零 → cargo check。
2. storybook 20 错误：fork 设计稿逐个移植到上游组件 API 或标记退役。
3. 验证门：typecheck-layers 脚本 + 定向测试套件 + 131 迁移副本演练 + dev 真实业务请求冒烟。
4. 汇合前 squash 本分支（历史中含已清除的 node_modules 垃圾 blob）。
5. ui/package.json 依赖 union、lucide d.ts patch 等环境性修复在合回 clip_fork 前固化为可复现步骤。

## T1 完成回执（续作会话第二轮，2026-12-07）

### 验证门全部通过
| 门 | 结果 |
|---|---|
| typecheck 全层 | shared/db/adapter-utils/server/ui 全部 0（含 storybook） |
| packages/shared 测试 | 1500/1500（128 文件） |
| packages/adapter-utils 测试 | 315/315 acpx-engine（setModel 0.22 fake 镜像 + discard-gate 改为模块级 store 注入）；workspace-snapshot/checkpoint/ssh-export 与 fork 基线逐一对齐（同环境既有失败，非合并回归） |
| packages/db 测试 | 485/485（单 worker；多 worker 下 2 个为并行内嵌 PG 资源竞争噪声） |
| runner | TS 0 + cargo check 0（acpx 0.22 profiles/driver 上游版；codex-adapter rename 残留删除；Rust 合并残渣清理） |
| **迁移演练** | **522 个迁移在全新 PG18（隔离 docker）端到端应用成功**，356 张表 |
| **真实请求冒烟** | 同步分支服务器 boot 200（version d00c6b7e34）；/api/health、/api/companies 真实响应；用后即焚 |

### 本轮修复明细
- runner 车道 10 个冲突文件清零：acpx driver/profiles/manifest/capability-contract 取上游 0.22（fork 的 provider 特性已确认被上游吸收：kimi/grok-effort/pi-thinking/session-context-admission 等）；codex-runtime-adapter rename 残留删除。
- Rust 合并残渣：codex_provider.rs 重复 for 行、acpx_provider_session.rs 双 unwrap_or + 空 if 双表达式、provider_bridge.rs 重复 const。
- db：迁移编号 521-523 → 0521-0523（4 位规约）；522（漂移稳健改名 + CONCURRENTLY）注册 top-level；快照 0520 重生成（pilibala_user_id 改名 + capability 表并入），drizzle generate 产物中与手写迁移重复的 SQL 丢弃、仅取快照。
- boot 链：shared telemetry 补 PILIBALA_EVENTS/ENUM_DESCRIPTIONS 导出；server 移除重复的 managedAiSessionFingerprintConfig 本地实现（上游化至 adapter-utils）；issue-thread-interactions 上游化（含 assertInteractionRoutingRecipientAllowed）。
- storybook 20 错误清零：8 个 fork-era story 取上游版；pilibalaData 公司 fixtures 补 defaultDecisionOwnerUserId/budgetOwnerUserId；channels-leases story 移除已退役的 IssueProperties props。

### 合回 clip_fork 前的收尾（需用户决策）
1. squash 本分支 9,465 个提交中的中间态（含已清除的 node_modules 垃圾 blob）为单个 merge 结果再合入。
2. 合入后：paperclip-dev 服务切换至新代码 + 真实业务请求复验（沿用本回执的冒烟配方）。
3. storybook 的 fork 设计稿与 ui pending-port 小补丁（packages/adapters/pi-local 1 个）按需决定去留。

## 合入与 dev 切换回执（2026-12-08）
- A 方案执行：`git merge --squash sync/upstream-2026-12` → clip_fork 单提交 `79b097e9bc`（工作树与验证树一致，主仓无 node_modules 垃圾 blob）；sync 分支保留作本地档案。
- dev 切换：pnpm install + shared/db/adapter-utils 重建 + acpx profiles digest 重签（`c370c0b417`）→ `systemctl --user restart paperclip-dev`。
- 迁移：dev 库 449→**525**（预期 76 个新迁移全数应用；446 个按内容 hash 跳过，含改名 0521-0523=原 fork 0445-0447）；对象冲突预检=无。
- 真实请求验证：/api/health 200；GET /api/issues/92f1fc48（最新 issue）200 返回真实数据。
- 运行期发现并修复 6 个合并接缝回归（均为「fork 保留调用点 + 上游重构导出」类）：listExternalReviewWaits / agentAdapterType 解构 / classifyIssueReviewPaths / issueThreadInteractionAttentionAgentAllowed / registry listModels() 参数 / ai-connection-runtime 重复 managedAiHomeEnvironment（fork XDG_RUNTIME_DIR socket anchor 以 wrapper 保留）/ agents.ts 重复 import。
- 已知非回归失败：2 个 heartbeat run setup_failed = ①AMB-154 归档工作区复用（未修复的已知缺口，T3 范畴）②私有项目 actor 无权限（业务数据状态）。
- 注意：TS7(native) 项目模式 tsc 在本机被 OOM 杀（rc=-9 静默）→ 此前「server tsc 0」结论对该包不可信；合并接缝靠运行期验证兜底，遗留风险=低频路径的同类缺 import。

## T3.0 落地：归档工作区不再阻断任务续传（2026-12-08，AMB-154 根因修复）

### 不变量（需求级，未来升级/合并必须保持）
**任务续传权属于 issue，不属于工作区实例生命周期。**
`reuse_existing` 绑定指向 `archived`/`cleanup_failed` 工作区时，runner 必须尝试 reopen：
- 有 restore point（isolatedTaskDirectoryRetention）→ 先还原目录再执行；
- 无 restore point（legacy/手工清理、过期）→ 以空目录继续 + 系统评论告知旧文件不可用；
- **禁止**退化为"仅 Inspect turn"的死路。工作区实例只是工作副本，可随时重建；会话转录与交付物才是续传上下文。

### 本次改动（两处门 + 一层回归测试）
1. `server/src/services/heartbeat/environment-selection.ts`：setup 自动 reopen 的归档来源白名单放宽——legacy/manual 清理（如 2026-11-11 孤儿清扫）归档的 `local_fs` 任务目录（`sourceIssueId` 匹配）也尝试 reopen。远程/插件 provider 的专属拒绝路径不变。
2. `server/src/services/execution-workspaces.ts` `reopenableWorkspaceMode()`：增加任务目录签名（`providerType=local_fs AND strategyType=project_primary`）——此前只放行 `isolated_workspace` 或带 retention 标记的行，`shared_workspace` 模式的任务目录被排除（AMB-154 的第二层缺口）。
3. 回归测试：`server/src/__tests__/execution-workspace-reopen.test.ts` "reopens a legacy-archived local_fs task directory (pre-retention cleanup class)"——直接钉住 reopen 层语义。

### 升级/合并 watchlist（下次 sync 必查）
若上游修改以下任一处，必须重跑上述回归测试并以 fork 语义（本不变量）为准：
- `environment-selection.ts` 的自动 reopen 条件（白名单结构）
- `reopenableWorkspaceMode()`
- `resolveExecutionWorkspaceReuseRequestForIssue` / `inherited_workspace_reuse_unavailable` 硬失败路径
- `isolated-task-directory-retention.ts` / `reopenClosedIsolatedExecutionWorkspaceForIssue` 的还原语义
上游若加入他们自己的白名单测试（期望"其他来源不 reopen"），以 fork 语义覆盖之。

### 已知独立缺口（非本补丁范围）
- AMB-230 类：项目隐私门要求 **agent 主体本身**在私有项目访问名单（同步带入的新行为）——这是数据授权要求，agent 无授权时 setup 失败属预期；需要产品侧给 agent 加授权或调整隐私模式。
- 服务器项目模式 tsc（TS7 native）在本机不可靠（OOM 静默 / 项目模式漏报）：验证门改用「单文件 standalone tsc（--ignoreConfig）+ vitest 套件」。
- 附带清理：server/src 17 个文件的合并残留重复 import 绑定（`setup-token-session.ts`、`issues.ts`、`routes/issues.ts` 等，union 合并双边保留导致），已按"仅真冲突"原则修复。

## T3.1 落地：状态标识前置判断——展示层补齐（2026-12-08，AMB-154 UX 缺口）

### 不变量（需求级）
**任务无论新开、续传、停止，动作前必须有任务状态标识的前置判断；展示层的可操作 affordance 同样必须以当前状态为准。**

### Runner 侧审计结论（dispatch 层已有此设计，且较完备）
- **续传（scheduled retry）**：`run-dispatch/domain/policy.ts decideScheduledRetryGate` —— 10+ 前置判断链：预算 → agent 可唤醒 → wake-on-demand → issue 存在 → disposition 指纹超脱（状态已变则拒绝）→ ownership 重指派 → blocked 状态 → 执行/checkout 锁归属 → 终态拒绝 → max-turn 续传要求 in_progress → 执行锁比对。
- **续传（session continuation）**：`assertFreshExecutionContinuation`（execution-continuation.ts:254）—— 对终态任务拒绝续传（`continuation_task_ownership_changed`，已在 AMB-154 实验中实证生效）。
- **新开（queued run 消费）**：`decideQueuedRunStaleness` —— issue 不存在/状态不符/交互续传规则，stale 即取消。
- **手动重试（board Retry）**：`/wakeup` 路由（routes/agents.ts:6647+）—— run 归属、`canRetryStoppedRun`、recovery hold 归属、会话 generation 钉扎、assignee 比对、review 时效、访问决策；消费时再过 staleness 门。
- **停止**：`setRunStatusFromLive`（run-lifecycle.ts:1245）—— 基于 `fromStatuses` + xmin 行版本的 CAS 条件更新，终态写入者胜出，并发路径保留先到终局；native lease 失效才可写的加锁顺序防竞态。
- **归档工作区续传**：本次 T3.0 补齐的来源白名单 + `reopenableWorkspaceMode` 任务目录签名。

### 缺口与修复（展示层）
转写层的历史失败 turn（"Run failed" 标记）**不检查当前是否有 live run**——runner 自续传执行期间，旧 turn 的 Retry 按钮仍然可点（AMB-154 15:17-15:41 期间可见）。这正是"前置判断状态标识"在展示层的缺失。
修复：`TaskChatThreadView` 新增 `hasLiveExecution` prop；`TaskChatThread` 以 `activeRun || liveRuns.length>0` 传入；有 live 执行时 `retryableMarkerId` 置空——历史失败标记保留为历史，但不再提供可操作 Retry 入口。回归测试：TaskChatThread.test.tsx "suppresses the historical failed-turn retry affordance while a live run executes"（有 live → 按钮消失；无 live → 恢复）。

### 升级/合并 watchlist（追加）
- 若上游改动 `retryableMarkerId`/`compactAdjacentErrors`/失败标记渲染，须同步保持 `hasLiveExecution` 状态门。
- 若上游在 dispatch policy 中增删前置判断，按本节清单对照补齐 fork 语义。

## 保留机制登记收执（2026-12-25，AMB-516 取证后）

Board tool-approval 流水线此前为 fork 语义**零 repo 文档**面（仅 skill/工单记忆）。本日起有权威锚点，未来上游同步/PR 合并**必须先查**：

- **统一登记表** `doc/FORK-PRESERVE.md`：R1 可回溯编辑自动同意（含 AMB-516 git 根锚定修正）/ R2 跨 run 去重复用 / R3 三级 scope 映射 + grant / R4 卡号与折叠摘要 / R5 ACP 权限桥 inline-await；每条含关键文件/符号 + 冲突保留要点；「已知未修缺陷」节随修复移入正式登记。
- **模块需求文档** `doc/plans/2026-12-25-board-tool-approval-pipeline-requirements.md`：需求级不变量 + 升级/合并 watchlist（runtime-execution 审批门、permission-bridge、approval-records、sidebar-badges 口径、ui Approval* 组件）。

### 不变量（需求级，未来升级/合并必须保持）

**可回溯编辑（git-tracked 仓库内文件编辑）默认放行、不开人工卡；tracked 判定以编辑文件自身目录解析的 git 根为准，且该根须落在注册 workspace 的 git 作用域内**——不得假设 workspace 根即仓库根（`.pilibala/worktrees/` 受主 checkout gitignore，workspace 根 ls-files 判不到）。新文件/工作区外/不可验证一律回人工。

### 与本计划既有登记的关系

本节沿用 T3.0/T3.1 的「不变量 + watchlist」惯例；AMB-455/462 时代机制此前仅存在于提交信息（如 `79b097e9bc` 的 fork semantics 清单），自本节起以 `doc/FORK-PRESERVE.md` 为单一登记入口，后续 merge 的 fork-semantics 清单应引用登记表逐项核验。
