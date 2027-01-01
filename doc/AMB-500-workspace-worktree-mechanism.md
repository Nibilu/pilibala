# Pilibala Workspace / Worktree 完整工作机制

- **Issue**: AMB-500（检查 pilibala dev 默认启用 isolated workspace 后的默认行为、委派选择、增长与清理、adapter 差异）
- **调研基线**: pilibala dev（http://127.0.0.1:3104），仓库执行 worktree `AMB-500-…`（基于 `origin/clip_fork` @ `651ffc8a09`）
- **日期**: 2026-12-19
- 所有机制结论均来自当前代码（代码是行为真相源），并附 `path:line` 证据；pilibala dev 的实例级实测证据见 §2.4 与 §9。

---

## 0. 结论速览（对应原始问题）

| # | 问题 | 结论 |
| --- | --- | --- |
| 1 | 默认启用 isolated workspace 后，用户不选时还是用项目默认目录的 shared workspace 吗？ | **不是**。实例开关 `enableIsolatedWorkspacesByDefault` 开启后，"项目有已配置 workspace 且项目自身没有 workspace 策略"的任务会被代入 `{enabled:true, defaultMode:"isolated_workspace"}`，**默认得到每任务独立 worktree**。但三个例外优先级更高：① 项目存有自己的策略（包括显式 `enabled:false` = 明确留在共享 checkout，不会被默认值填充）；② 任务创建/编辑时的显式 workspace 选择（issue 级 settings 永远最优先）；③ 项目没有配置 workspace 或任务没有项目时保持原行为（普通托管目录 / 现状）。若实例未开启该开关，兜底才是 `shared_workspace`（项目主目录）。 |
| 2 | Agent 委派其它 agent 的子任务，workspace 怎么选？ | **子任务永不与父/任何祖先共享 workspace**（共享父任务"已实化"的目录/分支在代码里已被禁止）。子任务只继承父的 workspace *策略*（mode、baseRef、branchTemplate、provision/teardown 命令、runtime、并发与网络策略、environmentId），丢弃一切"实化身份"：workspace id、`reuse_existing` 偏好、`existingBranch` 钉定分支、`operator_branch`。首次运行时按项目基线实化自己的 workspace——在默认隔离下就是自己的 worktree + 自己的分支。 |
| 3 | 若最终是 shared workspace，改代码是直接改项目 checkout 还是独立 worktree？ | **直接在项目工作区目录（共享 checkout）里改，不建 worktree**（strategy=`project_primary`，无独立分支）。共享目录上的并发由 `sharedWorkspaceConcurrency`（auto/serialize/allow）按执行环境决定：local/ssh 默认可并发，sandbox/plugin 默认串行。只有 isolated 模式才建每任务独立 worktree（`.pilibala/worktrees/<branch>`）。 |
| 4 | Workspace 会无限制增加吗？ | 记录层：每个任务一行 `execution_workspaces`，recurring 任务每次 run 一个 workspace，行会被 reaper 归档但**不会删除**。物理层：**默认配置下 worktree 目录不会被删除**——terminal 1 小时后只"压缩"（删 node_modules/dist 等可再生目录），源文件与分支保留；因此源码级文件随任务数线性增长。要自动回收磁盘需运维开启 `PILIBALA_GIT_CACHE_EXPIRATION_ENABLED`（+ 可选 `PILIBALA_GIT_RESTORE_POINTS_ENABLED`）；无项目的任务目录默认完全不清理（retention 默认关）。原生 runner 的会话/同步缓存与远端快照有默认 7 天保留。 |
| 5 | isolated workspace/worktree 有没有定期清理？什么情况下启动？ | **没有固定周期的 cron**。workspace 清理由 delivery-work 调度器**事件 + deadline 驱动**：issue 树变 terminal、issue 变更、到期 deadline、服务器启动时触发（5 分钟退避重试，每批 50、游标轮转）。归档条件：issue 树全部 done/cancelled + 1 天冷却 + **交付证明**（PR 已合并或分支已并入 base；未交付则跳过保留）。物理删除 worktree 仅在开启 git cache expiration 后：closed ≥ 3 天且远端能精确复现（开启 restore points 后未推送工作可先存 90 天再删）；开放任务树 7 天无活动也可删。小时级后台 sweep 属于其它缓存（skill 版本、native 会话备份），不是 worktree 清理。 |
| 6 | 不同 adapter 有差异吗？ | workspace 实化在服务端、先于任何 adapter 启动，对 adapter 的契约统一为 **cwd + `PILIBALA_WORKSPACE_*` 环境变量**。差异在"模式"与"环境"：`agent_default`（`adapter_managed`）模式 Pilibala 不建目录/worktree（聊天/外部对话 provider 没有任务文件系统）；执行环境 local/ssh/sandbox/plugin 的共享并发语义不同；native runner 的 sandbox 工作区可注册远端快照存储（S3），host/local-folder 工作区保持 legacy 路径；Cursor Cloud 原生档位由服务端决定放置（provider_api）。 |

---

## 1. 三个概念

| 概念 | 存储 | 含义 |
| --- | --- | --- |
| **Project workspace**（项目工作区） | `project_workspaces` 表 | 项目的源代码来源：配置的本地目录（`cwd`）或 Git 仓库（`repoUrl`+`repoRef`），`isPrimary` 标记主工作区。 |
| **Execution workspace**（任务执行工作区） | `execution_workspaces` 表 | 每个任务的执行绑定：`mode`、`strategyType`、`status`、`cwd`、`branchName`、`baseRef`、`providerType/providerRef`、`sourceIssueId`（创建它的任务）。本任务 AMB-500 的行：`mode=isolated_workspace, strategyType=git_worktree`。 |
| **Worktree / task directory** | 磁盘目录 | 物理形态：git worktree（`<repoRoot>/.pilibala/worktrees/<branch>`）或无项目任务的私有目录（`<instance>/isolated-workspaces/<companyId>/<issueId>/`）。 |

模式（`ExecutionWorkspaceMode`）：`shared_workspace` / `isolated_workspace` / `operator_branch` / `agent_default`，另有绑定偏好 `reuse_existing` 与 `inherit`。
策略（`ExecutionWorkspaceStrategy.type`）：`project_primary` / `git_worktree` / `adapter_managed` / `cloud_sandbox`（`server/src/services/execution-workspace-policy.ts:33-53`）。

---

## 2. 默认模式决策链

### 2.1 优先级（`resolveExecutionWorkspaceMode`，execution-workspace-policy.ts:381-400）

1. **任务级显式选择**（issue 的 `executionWorkspaceSettings.mode`，来自新建/编辑任务的 workspace 入口）——非 `inherit`/`reuse_existing` 时直接生效；
2. **项目策略** `executionWorkspacePolicy.defaultMode`（`enabled` 时）：`isolated_workspace` / `operator_branch` / `agent_default` / `shared_workspace`；
3. legacy 指派覆盖 `useProjectWorkspace=false` → `agent_default`；
4. **兜底 `shared_workspace`**（项目主目录）。

另外：低信任 `low_trust_review` 任务解析为 shared 时**强制改判 isolated**（`server/src/services/execution-workspaces.ts` `resolveSourceWorkspaceConfiguration`）。

### 2.2 实例级两个开关（board-only 实验设置，`ui/src/pages/InstanceExperimentalSettings.tsx:479-486,660-671`）

- `enableIsolatedWorkspaces`：总开关。关闭时项目策略整体被门控（`gateProjectExecutionWorkspacePolicy` 返回 null，execution-workspace-policy.ts:164-170），任务级设置里只有 `networkEgress` 生效。
- `enableIsolatedWorkspacesByDefault`：**运算符默认隔离**。`applyDefaultIsolatedExecutionWorkspacePolicy`（execution-workspace-policy.ts:200-209）：开关开启 + 项目有已配置 workspace + 项目**没有**自己的策略 → 代入 `{enabled:true, defaultMode:"isolated_workspace"}`。
  - 项目存储了策略就永不填充——包括显式 `enabled:false`（那是有意留在共享 checkout 的租户决定，注释原文）；
  - 项目没有配置 workspace、或任务没有项目（如 agent chat）→ 保持原行为（isolated 需要可切 worktree 的 Git 源）；
  - 该设计是"代入一条真实策略"而非移动兜底分支，保证 mode 与 strategy 一致（`hasWorkspaceControl`，execution-workspace-policy.ts:172-199 注释）。

解析入口 `resolveSourceWorkspaceConfiguration`（execution-workspaces.ts:1619 起）串起：任务/指派覆盖 → 实验开关 → 项目策略门控与默认隔离代入 → 任务设置解析 → 信任预设 → mode → adapter config（含 `workspaceStrategy` 缺省补 `git_worktree`）→ 最终策略类型。heartbeat 侧同样计算 `defaultIsolatedWorkspacesEnabled = enableIsolatedWorkspaces && enableIsolatedWorkspacesByDefault`（heartbeat.ts:2549-2556，注释说明单开一个标志无效）。

### 2.3 结论（问题 1 的完整答案）

- 开启默认隔离后，用户**不选**的普通项目任务 → **isolated per-task worktree**，不是共享 checkout；
- 用户在任务创建/编辑入口**显式选了**"Project default"（shared）→ 尊重选择走共享（低信任除外）；
- 项目配置了自己的策略 → 按项目策略（哪怕策略是 shared 或 disabled）；
- 实例没开默认隔离（或项目无配置 workspace / 任务无项目）→ 兜底 `shared_workspace` / 原行为。

### 2.4 pilibala dev 实测证据（本任务即样本）

`GET /api/issues/bd58b0c4…/workspace`（agent 可读）返回本任务的实化工作区：

- `executionWorkspaceSettings = {"mode":"isolated_workspace"}`（任务级设置，未显式选择时由默认隔离路径写入）；
- 实化结果：`mode=isolated_workspace`，`strategyType=git_worktree`，`providerType=git_worktree`，`baseRef=origin/clip_fork`（项目 repoRef），`branchName=AMB-500-pilibala-dev-isolated-workspace-…`，`cwd=/home/amber/paperclip/.pilibala/worktrees/AMB-500-…`，`metadata.source=project_primary`、`createdByRuntime=true`；
- 主 checkout `/home/amber/paperclip` 下现有 **24 个** `AMB-*` 兄弟 worktree（`/home/amber/paperclip/.pilibala/worktrees/`）；
- 无项目任务目录同样在盘上可见：`~/.pilibala/instances/default/isolated-workspaces/<companyId>/<issueId>/`。
- 实例实验开关的**精确值**读取需要 board 身份（`GET /api/instance/settings/experimental` 对 agent 凭证返回 403，by design）。确认入口：Pilibala 网页 → 设置 → Instance → Experimental（`/company/settings/instance/experimental`）。

> 行为上可以确认 dev 的默认隔离在生效：本任务未被特殊配置却拿到了独立 worktree；但要区分"默认隔离开启"与"项目自带策略"这两种来源，需要 board 用户看一眼上面的设置页（或项目配置里的 workspace policy）。

---

## 3. 物理目录形态（实化规则，`server/src/services/workspace-runtime.ts`）

| 形态 | 目录 | 分支 |
| --- | --- | --- |
| `shared_workspace`（strategy `project_primary`） | 项目工作区目录：配置的本地目录直接使用（本部署 paperclip 项目 = `/home/amber/paperclip`）；`repoUrl` 来源用受管克隆 `<instance>/projects/<companyId>/<projectId>/<repo>-<hash12>`（online-workspace-source.ts:211、managed-project-checkout-name.ts:32） | 无独立分支（`branchName=null`，workspace-runtime.ts:3490-3497），直接工作在共享 checkout 当前分支上 |
| `isolated_workspace` + `git_worktree` | `<gitOwnerRepoRoot>/.pilibala/worktrees/<branch>`；可被 `workspaceStrategy.worktreeParentDir` 覆盖（workspace-runtime.ts:3537-3541） | 模板渲染分支，默认 `{{issue.identifier}}-{{slug}}`（:3528，即本任务分支名的来源）；baseRef 缺省用项目 repoRef；`existingBranch` 为严格附加模式（只 attach 已存在分支，不创建/重命名/重置，缺失即 `workspace_validation_failed`，绝不回退共享 checkout） |
| `isolated_workspace` 无 Git 源（无项目的任务；local/sandbox/plugin 环境、无显式策略请求） | 私有任务目录 `<instance>/isolated-workspaces/<companyId>/<issueId>/`（isolated-task-directory.ts:15-37；同任务跨轮次/改派保持同目录） | 不适用（非 Git，`provider=local_fs`） |
| isolated + git_worktree 但既无项目又无可复用 workspace 且无可恢复的历史工作区 | 校验失败 `workspace_worktree_requires_project`（execution-workspace-policy.ts:13-17,91-109） | — |

同仓库的 worktree 互不干扰：每个任务独立分支 + 独立工作目录；对象库共享在项目源仓库/受管克隆里，新任务只增加工作文件（嵌套附加仓库 `.pilibala-repositories/<name>-<key>` 也是每公司/项目/URL 一个共享克隆上的 worktree，见 doc/recoverable-disk-cleanup.md "Nested project repository worktrees"）。

---

## 4. 任务创建/编辑时的 workspace 选择入口

- UI 组件 `IssueWorkspaceCard`（任务详情侧栏；Routine 运行变量对话框复用）提供三选项（ui/src/components/IssueWorkspaceCard.tsx:31-33）：
  - **Project default**（= `shared_workspace`，跟随项目默认）
  - **New isolated workspace**（= `isolated_workspace`，每任务独立）
  - **Reuse existing workspace**（= `reuse_existing`，绑定一个已存在的 execution workspace）
- 选择以 `TaskWorkspaceSelection` 持久化到 `issues.workspaceSelection`（intent）+ `executionWorkspaceSettings`，类型三种（packages/shared/src/validators/task-workspace.ts:22-24）：`task_directory`（无项目私有目录）/ `existing`（指定 workspaceId）/ `configured_source`（指定 projectWorkspaceId + mode `shared|managed_isolated`）。
- 绑定 API：`GET /api/issues/{id}/workspace`（查看持久绑定）、`PUT /api/issues/{id}/workspace`（申请下一次绑定，绑定修订号 + 请求键防重放；选择在下一次正常 admission 时应用，不打断进行中的 run；maps/agent-access-map/workspaces.md `binding` 节）。
- 新建子任务对话框只给 mode，其余字段继承父策略（`mergeExplicitWorkspaceSettings`，task-workspace-lineage.ts:60-82）。

---

## 5. Agent 委派（子任务）的 workspace 选择

核心文件 `server/src/services/task-workspace-lineage.ts` + `server/src/services/issues.ts`。

- **原则**：子任务永不与父或任何祖先共享 workspace。旧的 `executionWorkspaceInheritanceMode` 字段已废弃并被忽略——所有模式都按旧的 `strategy_only` 语义处理（issues.ts:9927-9932 注释）。
- **继承什么**（`buildIndependentTaskWorkspaceSettings`，task-workspace-lineage.ts:17-58）：
  - 保留：`mode`（除 `inherit`/`reuse_existing`/`operator_branch` 外）、`workspaceStrategy` 的策略字段（`type`、`baseRef`、`branchTemplate`、`worktreeParentDir`、provision/runtimeProvision/teardown 命令）、`workspaceRuntime`、`sharedWorkspaceConcurrency`、`networkEgress`、`environmentId`；
  - 丢弃：workspace id、`reuse_existing` 偏好、`existingBranch`（钉定的是父的分支）、`operator_branch`（会落到项目默认）。
- **跨项目**：子任务换目标项目时连策略也不继承（策略属于父的项目；issues.ts:9938-9955）。
- **显式 id 防线**：任何路由都不允许把新子任务绑到祖先的 workspace——即使请求里显式复制了父任务的 `executionWorkspaceId`（旧客户端/skills 这么干过）也会被丢弃，只保留策略（issues.ts:10756-10774）；绑定变更时 `bindsRelativesExecutionWorkspace`/`isAncestorExecutionWorkspace`（task-workspace-lineage.ts:122-188、execution-workspaces.ts:1562）同样拦截"绑到亲属 workspace"的行。
- **实化**：首次运行按项目基线实化子任务自己的 workspace——与顶层任务完全相同；在默认隔离下即自己的 worktree + 模板分支（`{{子任务.identifier}}-{{slug}}`）。
- **限额与放置**：helper 创建的子任务上限 25 个活跃子任务（issues.ts:340, 9921）；超过深度限制的"孙子"按 flatten 落在请求者旁边（`privacyParentIssueId`），lineage 检查同时覆盖两侧祖先链。

---

## 6. 共享 workspace 的并发策略（问题 3 的补充）

`sharedWorkspaceConcurrency`（任务覆盖项目覆盖默认 `auto`，execution-workspace-policy.ts:431-438；语义见 doc/experimental/issue-worktree-support.md "Shared workspace concurrency policy"）：

| 值 | 行为 |
| --- | --- |
| `auto`（默认） | local/ssh 环境**可并发**同目录；sandbox/plugin 环境**串行**（后来者走 `workspace_busy` 重试等待）。K8s 强制实例按 sandbox 处理。 |
| `serialize` | sandbox/plugin 串行等待持有者 run 结束（父 run 存活但 1 小时无输出仍持有目录 → 子任务 `configuration_incomplete: shared_realization_unsupported`，不无限等待）；local/ssh 目录依旧并发（本地文件夹从不排它）。 |
| `allow` | 仅 local/ssh 可并发派发；其它环境有存活持有者直接失败，不排队。 |

允许并发时，Pilibala 把持有者 run/issue 写进新任务上下文，便于 agent 用提交协调并发修改。任务 checkout（单一指派）与每 agent 并发限制仍然生效。

---

## 7. 增长与清理（问题 4、6）

### 7.1 终态工作区 reaper（默认即存在）

- **调度**：delivery-work 调度器，**deadline 驱动**而非固定 cron——服务器启动、issue 状态变化（`terminalWorkspaceWorkSettled` → 通知）、注册的到期 deadline 触发；无到期任务则不排队（server/src/services/terminal-workspace-work.ts:125-127 + index.ts:1740-1760）。
- **扫描**：每批最多 50，`sweepTerminalWorkspaces` 用 (updatedAt,id) 游标轮转并冻结上界（execution-workspaces.ts）；失败 5 分钟退避（TERMINAL_WORKSPACE_RETRY_MS）。
- **归档（archive）**：条件 = 任务树 terminal（源任务 + 绑定的后代任务全部 done/cancelled）+ 冷却 `PILIBALA_WORKSPACE_REAPER_COOLDOWN_DAYS`（**默认 1 天**，0 关闭冷却；config.ts:303-317）+ **交付证明**：PR 已合并（`merged_via_pr`）或分支已并入 base（`merged_by_ancestry`）；未交付（unmerged）→ `skippedUndelivered` 保留（execution-workspaces.ts:443-449、sweep 候选过滤）。归档是记录状态变化；**归档不删除 worktree 目录**。
- **压缩（compaction，默认开启）**：任务树 terminal 后 `PILIBALA_WORKSPACE_COMPACTION_DELAY_HOURS`（**默认 1 小时**，`PILIBALA_WORKSPACE_COMPACTION_ENABLED=false` 关闭）删除可再生目录：`node_modules, dist, build, coverage, storybook-static, target, .cache, .next, .nuxt, .parcel-cache, .svelte-kit, .turbo, .vite`——仅当目录名在集合内、被 git ignore 且无 tracked 文件；`.git`/`.pilibala` 永不下探（config.ts:319-330、workspace-compaction.ts:6-31）。恢复任务时由 provision 命令/agent 重新生成。

### 7.2 worktree 目录的物理删除（默认关闭，运维 opt-in）

| 机制 | 开关（默认） | 条件 |
| --- | --- | --- |
| Git cache expiration | `PILIBALA_GIT_CACHE_EXPIRATION_ENABLED`（**默认 false**；dry-run 默认 true） | issue 树 closed ≥ `PILIBALA_GIT_RESTORE_POINT_TERMINAL_DELAY_DAYS`（默认 **3 天**）且远端能精确复现 worktree（无未推送提交/未提交文件等）；开放任务树 7 天无任何活动也可删（`PILIBALA_GIT_RESTORE_POINT_IDLE_DAYS`=7，0 关闭）。 |
| Git restore points | `PILIBALA_GIT_RESTORE_POINTS_ENABLED`（**默认 false**） | 允许删除含未推送/未提交工作的 worktree：先存加密 restore point（bundle + index/工作树快照，忽略 `.env`、`node_modules` 类），保留 `PILIBALA_GIT_RESTORE_POINT_RETENTION_DAYS`（默认 **90 天**）；之后重开任务可恢复。 |
| 任务目录 retention | `PILIBALA_TASK_DIRECTORY_RETENTION_ENABLED`（**默认 false**；dry-run 默认 true） | 无项目任务目录 `<instance>/isolated-workspaces/...`：树 closed 3 天 + 无存活 run/lease/service/恢复动作 → 存 restore point 后删除；孤儿目录 grace `PILIBALA_TASK_DIRECTORY_ORPHAN_GRACE_DAYS`（默认 **7 天**）；上限 20,000 文件/64MiB 每/256MiB 总。 |
| 隔离私有克隆 rehome / 嵌套克隆迁移 | `PILIBALA_ISOLATED_SOURCE_REHOME_ENABLED` / `PILIBALA_NESTED_CLONE_MIGRATION_ENABLED`（默认均 false） | 把旧式私有整克隆迁到共享克隆后删除私有克隆（清理历史遗留磁盘占用）。 |

### 7.3 默认开启的其它保留期（不同 worker，均为 hours/小时级或事件驱动）

- Native harness failover 备份：默认启用，issue 关闭 7 天后过期（`PILIBALA_NATIVE_HARNESS_BACKUP_EXPIRATION_DAYS`）；
- Native workspace sync 目录：默认启用，run 结束 7 天后删除（`PILIBALA_NATIVE_WORKSPACE_SYNC_RETENTION_DAYS`）；
- 远端 workspace 快照（S3）：被取代版本 7 天宽限后回收；当前版本被引用/固定时不回收；
- Skill 版本缓存：默认启用，非当前版本 1 小时未用即可逐出；
- continuity-break/quarantine 证据：7 天保留。

### 7.4 直接回答

- **会无限制增加吗？** 记录行：会持续累积（归档不删行，属于审计/恢复历史）。物理目录：默认配置下**源码级内容不会被回收**（只有依赖/构建产物被压缩），worktree 数量随完成的任务线性增长；开启 §7.2 的 expiration + restore points 后才自动回收磁盘。原生 runner 相关缓存（会话备份、sync 目录、快照）有默认 7 天保留，不受此影响。
- **清理什么时候启动？** 没有固定周期。触发器 = 任务树变 terminal、issue 被修改、deadline 到期、服务器启动。归档还需 1 天冷却 + 交付证明；物理删除再叠加 3 天 terminal delay（+可复现性/restore point 条件）或 7 天 idle/orphan grace。

---

## 8. Adapter 差异（问题 5 的"不同 adaptor"）

1. **实化与 adapter 解耦**：workspace 由服务端在 dispatch 前实化好，对 adapter（legacy 或 native runner）暴露统一契约：进程 cwd + `PILIBALA_WORKSPACE_*` 环境变量（`CWD/PATH/WORKTREE_PATH/BRANCH/BASE_CWD/REPO_ROOT/REPO_URL/REPO_REF/SOURCE/CREATED`，workspace-runtime.ts:3051-3060）。本 agent 的 run env 即携带这些变量，`PILIBALA_WORKSPACE_CWD` 指向本任务的 worktree。
2. **`agent_default`（strategy `adapter_managed`）**：metadata-only，Pilibala 不建 worktree/目录，适配器在它自己的默认位置工作。聊天会话、外部对话 provider（它们"没有任务文件系统"）、以及 legacy `useProjectWorkspace=false` 走这条路（execution-workspace-policy.ts:64-66,396-398）。
3. **执行环境 driver 差异**：`local`（控制面主机）/ `ssh`（远程主机）/ `sandbox`（Pilibala Runner 沙箱）/ `plugin`（插件 worker，workspace 路径形如 `/workspaces/<id>`）。差异体现在共享并发语义（§6）与清理/快照能力；`resolvedMode` 与环境无关，环境只决定并发与远端能力。
4. **Native runner + 远端 workspace 存储**（实验，Cloud/自托管默认开）：Runner 沙箱工作区注册到 Postgres+S3 加密快照；网络 Git 远端用 blobless partial clone。host 工作区与配置的本地文件夹保持 legacy 路径直到显式导入；local/ssh/plugin driver、legacy adapters、Dot 不走该路径（doc/workspace-storage.md）。
5. **provider_api 放置**（Cursor Cloud 原生档位）：服务端推导放置，调用方不能提供路径/命令（maps/agent-access-map/agents.md）。
6. **信任差异**：低信任任务强制 isolated；任务目录形态仅 sandbox（低信任）或 local/sandbox/plugin（标准且无显式选择）支持（isolated-task-directory.ts:15-37）。

---

## 9. pilibala dev 现状小结与运维建议

- 实测：默认隔离在 dev 上已实际生效（本任务与全部 AMB 任务均拿到 `.pilibala/worktrees/AMB-*` 独立 worktree；无项目任务有 `isolated-workspaces/<co>/<issue>/` 私有目录）。
- 开关确认入口（board）：设置 → Instance → Experimental（`/company/settings/instance/experimental`）→ "Enable Isolated Workspaces" / "Use Isolated Workspaces By Default"。agent 凭证读取为 403（by design，本报告未绕过）。
- 若担心 `/home/amber/paperclip/.pilibala/worktrees` 累积：启用 `PILIBALA_GIT_CACHE_EXPIRATION_ENABLED=true`（建议连同 `PILIBALA_GIT_RESTORE_POINTS_ENABLED=true`，先 dry-run 观察日志再放开），即可在任务树关闭 3 天后自动回收 worktree（未推送工作先存 90 天 restore point）。
- 无项目任务目录如需回收：`PILIBALA_TASK_DIRECTORY_RETENTION_ENABLED=true`（同样先保持 dry-run 观察候选）。

---

## 10. 证据索引（关键代码位置）

- 模式解析：`server/src/services/execution-workspace-policy.ts:55,164,200,215,381,431,440`
- 服务端解析入口：`server/src/services/execution-workspaces.ts:1619`（resolveSourceWorkspaceConfiguration）、`:1683` 起 validateSelection；`server/src/services/heartbeat.ts:2549-2556`
- 委派独立设置：`server/src/services/task-workspace-lineage.ts:17,66,89,122,162`；`server/src/services/issues.ts:9927-9997,10680-10774,340`
- worktree 实化：`server/src/services/workspace-runtime.ts:3490-3620`（分支模板/父目录/baseRef/existingBranch）、`:3051-3060`（env 契约）
- 任务目录：`server/src/services/isolated-task-directory.ts:15-37`
- 受管克隆路径：`server/src/services/online-workspace-source.ts:211`、`server/src/services/managed-project-checkout-name.ts:32`
- reaper/压缩：`server/src/index.ts:1690-1760`、`server/src/services/terminal-workspace-work.ts:4,125-127`、`server/src/services/execution-workspaces.ts:443-449,2002-2020,sweepTerminalWorkspaces`、`server/src/services/workspace-compaction.ts:6-31`
- 清理开关默认值：`server/src/config.ts:303-330,399-424`
- 共享并发：`doc/experimental/issue-worktree-support.md`；清理机制全文：`doc/recoverable-disk-cleanup.md`
- UI：`ui/src/pages/InstanceExperimentalSettings.tsx:479-486,660-671`、`ui/src/components/IssueWorkspaceCard.tsx:31-33`、`ui/src/pages/IssueDetail.tsx:8752`
- selection 类型：`packages/shared/src/validators/task-workspace.ts:22-24`
- Agent 权限面：`maps/agent-access-map/workspaces.md`
- 实例实测：`GET /api/issues/bd58b0c4-f948-4893-bf6d-73367b9ffcb0/workspace`（2026-12-19）；磁盘：`/home/amber/paperclip/.pilibala/worktrees/`（24 个 AMB worktree）、`~/.pilibala/instances/default/isolated-workspaces/`
