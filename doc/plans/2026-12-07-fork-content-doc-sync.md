# Fork 内容盘点 → 开发计划文档同步

- Date: 2026-12-07
- Scope: clip_fork 自 strategy-C merge #1（fork base 17b9e10252）以来累计 284 commits、46 个 AMB 工单的开发内容，对照 `doc/`（GOAL/PRODUCT/SPEC/architecture/plans）的文档覆盖
- 目的: 上游同步与 PR 时，fork-era 机制有权威描述可引用；避免"只有 skill/工单记忆、没有 repo 文档"的失传面

## 1. 已有文档覆盖（无需新增）

| Fork 内容 | 文档锚点 |
|---|---|
| ACP fingerprint model-exclusion（AMB-436） | `doc/plans/2026-12-01-acp-fingerprint-model-exclusion.md` |
| Recovery ladder / 医生诊断 / 提案闭环 | `doc/plans/2026-10-22-recovery-ladder-requirements.md`、`doc/task-recovery.md` |
| Durable continuation scheduler | `doc/architecture/durable-continuation-scheduler.md` |
| Native status arbitration | `doc/architecture/native-status-arbitration.md` |
| Runner vs direct-CLI 边界（唯一分支缝） | `doc/runner-vs-direct-cli-comparison.md`、`doc/architecture/pilibala-runner.md` |
| Workspace lifecycle / ownership / migration | `doc/plans/2026-11-07-workspace-lifecycle.md`、`2026-11-07-ownership-inventory.md`、`2026-11-07-online-workspace-migration-entry.md` |
| 产品边界（task/comment 内建、非通用 chat app） | `doc/PRODUCT.md` §control-plane identity |
| 恢复对账 reconciliation-analysis 委派 | `doc/SPEC-implementation.md`、recovery-ladder-requirements |
| Board tool-approval 流水线（AMB-455 去重复用 / AMB-462 可回溯编辑自动同意与 rev.3 / AMB-516 git 根锚定 / ACP 权限桥） | `doc/plans/2026-12-25-board-tool-approval-pipeline-requirements.md`（需求级不变量 + merge watchlist）+ `doc/FORK-PRESERVE.md`（统一登记表） |

## 2. 缺口 → 本文档补齐（§3–§6）

以下 fork-era 机制此前**零文档**，仅在 skill/工单记忆中存在；本节起为权威描述。

## 3. ACPX session-discard gate 与诊断控制面（clip_fork 63783aafb5，已部署 dev :3104）

- **引擎门**（`packages/adapter-utils/src/acpx-engine/session-discard-gate.ts`）: 每条 `discardPersistentState` 结算路径（direct close / warm close / channel-lost early return / handshake-abandoned / operator stop）必须确认持久化记录已消失或携带 `reset_on_next_ensure`；补救动作由门自身写标记；未确认即抛 `acpx_session_discard_unconfirmed`（Phase 3 记录，永不静默）；discard 路径上的 close 错误记录、不吞。
- **JWT actor 边界**: `reconciliationAnalysisWriteAllowed` —— 诊断 run 携带 `wake_context` claim（是限制、不是授权；独立字段，不动 key_scope），只允许 GET 证据 + POST 一份 advisory draft（越权返回 `reconciliation_analysis_write_blocked` 403）。
- **Doctor 选择 preflight**（cli/acp lanes）: `supportsLocalAgentJwt` 走精确类型注册表匹配（未知类型 fail closed，`getServerAdapter` 的进程回退会误报）+ `agentJwtSigningConfigured()` 可铸性检查；缺口持久化为 `reconciliationAnalysis.preflightExcluded`。
- **交付处置（Fix #4，AMB-135）**: succeeded run 在源 issue 上产出 ≥1 条 `allow_self` 评论即视为已记录交付处置（`reconcileDispositionRepair` 顶部单点插入，覆盖首派 + 修复 episode）；无长度阈值（60 字日期回答即完整交付）；run 末尾自动 mirror（`internal_agent_write`）不计。谱系: 上游 PR #16410（2026-10-15）引入恢复阶梯，fork 在其上补交付语义。
- **不变量**: 验收规则活在控制面 —— 永不要求用户改 agent 侧代码。

## 4. Hermes 适配器 grandfathering（AMB-392/AMB-431）

- 已存的 hermes provider/model 对在**所有** agent 更新路径与配置写边界被 grandfathered（不因无关字段变更而被拆散重配）；提交 5216107d1a（写边界）、c55abfba6b（更新路径）、60dda598c0（测试）。
- Harness 不兼容的连接**保留在列表中**并给出原因说明（AMB-431，30d471cc46），而非隐藏。
- 与 ACP fingerprint model-exclusion（`2026-12-01` 计划）共同构成 hermes 模型路由 diverge 面；上游同步时这两处按 fork 语义保留，上游吸收动机后记 TODO(port)。

## 5. Quiet/Verbose 输出可见性契约

- Run log 可见性**只经** `ctx.onLog`。ACPX runtime 的 `verbose` 直接 `process.stderr.write`（SERVER 进程），在 run log 原始视图**不可见**——把 config 开关接到这类库选项上等于假开关。
- 引擎级诊断要进 run log，必须由 executor 自身 `ctx.onLog("stderr", …)` 发出；上游原生库行为不动，fork 侧并行补发。
- 排障锚点: "config toggle 无输出" 先查该选项的写点（stderr vs onLog），再查 run log 通道。

## 6. Recovery 失败分类规则表（fork 本地文件）

- `server/src/services/recovery/error-classification.ts`（fork-era，上游无此文件）: 声明式 `Rule{signal, category, subcategory?, retryPolicy, ladderHint, test}` 表；优先级 SESSION_BINDING > BOOT > PROVIDER > ERROR_CODE（闭式 errorCode 压过消息启发式；`process_lost` 不被 stderr 重裁）。
- 未命中任何规则 → `{unknown, retryPolicy:"never", ladderHint:"L2"}`：**未分类失败必须进医生阶梯/看板，绝不进自动重试循环**。
- 消费方: recovery/service、issue-continuation-summary、reconciliation-analysis（8 调用点）。
- 扩展纪律: 新失败类（如 workspace 绑定陈旧 `binding_stale` → `rebind_once`/L0，见升级计划 T2）按同一表追加，保持"结构化证据优先于消息正则"。

## 7. 遗留缺口（不在本次范围，记录备查）

- `fix(pi-local)`×5 / `feat(new-agent)`×5 等细分域尚未有独立计划文档（均以工单为锚，无跨工单机制）。
- 2026-11-11 孤儿目录批量清理属运维操作，其规约记录在 agent skill（pilibala-instance-ops / workspace-cleanup-safety），repo 侧由 `doc/recoverable-disk-cleanup.md` 覆盖产品路径；两处不混写。
