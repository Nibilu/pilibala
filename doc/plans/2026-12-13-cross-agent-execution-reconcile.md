# 跨 agent reconcile：run 属主 ≠ 当前执行人时允许操作者显式 reconcile（AMB-457B）

## 决策状态

- 状态：已实施（fork commit 见分支 `fix/amb-457-cross-agent-reconcile`，2026-12-13，任务 AMB-464 / 方案 B 落地 AMB-457）
- 结论：`validateExecutionReconciliationInScope` 移除 `run.agentId !== agentId && !isCurrentReviewer` 子句；resolve 时把恢复动作的 `returnOwnerAgentId` 重置为当次 resolve 的任务执行人
- 上游状态：upstream/master（fetch 于 2026-12-13，`084e95c166`）**逐字保留**该校验子句（`server/src/services/execution-recovery-resolution.ts` 校验块与 fork 基线 cc0b251032 相同）——本文档记录 fork 分歧点，合并时按下文策略处理

## 实证缺陷（AMB-170，2026-12-13/14）

操作者在面板（ExecutionReconciliationPanel）提交 reconciliation 被拒：`The recovery source or task owner changed. Inspect the current execution before continuing.`。根因：resolve 路由传 `agentId = lockedIssue.assigneeAgentId`（routes/issues.ts reconciliation 分支），校验要求 `run.agentId === agentId`。AMB-170 实例：run 属 Hermi（11-05 创建），任务 11-16 改派 ACP-dpsk → 恒拒 → reconcile 死端（改派后的任务永远无法通过面板 reconcile 续传；retry 腿另计，AMB-457 方案 B 只覆盖 reconcile 腿）。

## 语义：操作者背书的是终态 run 的观测结果

校验放宽的**仅一条**：`run 属主 ≠ 当前执行人不再拒绝`。操作者在面板上背书的是终态 run 的观测结果（provider 已停 + 外部动作结果 + 证据），这一背书与谁现在拥有任务无关。全部安全不变量保留且位于该检查下游，全部未动：

- run terminal（failed/interrupted/timed_out/cancelled；repairOnly 的 legacy succeeded）
- run 属于本 issue（`nativeIssueId ?? contextSnapshot.issueId === issueId`）
- 无 live coordinator / 未释放 lease / 存活进程
- 操作者显式提交（面板表单，providerStopped=true 契约）
- continuation 强制 `forceFreshSession`（buildReconciledContinuationContext 不变）
- `task.assigneeAgentId !== agentId` 防御保留（resolve 路由传锁定 assignee，即调用方仍绑定当前任务属主）
- resolve 后再次改派：`deliverReconciledExecutions` 的 `task.assigneeAgentId !== action.returnOwnerAgentId` → invalidated（保护保持）

## 变更清单

| 文件 | 变更 |
| --- | --- |
| `server/src/services/execution-recovery-resolution.ts` | 校验块移除 `run.agentId !== agentId && !isCurrentReviewer`（连带移除仅为其服务的 in-review participant 探测）；`markExecutionReconciliation` 增加可选 `options.continuationOwnerAgentId`，在写 evidence 的同一事务内 update 该 action 行的 `returnOwnerAgentId`；workspaceRepairOnly / controllerContainmentOnly 传入该参数时显式拒绝 |
| `server/src/routes/issues.ts` | reconciliation 分支的 `markExecutionReconciliation` 传 `{ continuationOwnerAgentId: lockedIssue.assigneeAgentId }`（controllerContainment 分支保持 containment-only，不改 owner） |
| `server/src/__tests__/execution-recovery-cross-agent.test.ts` | 新增：跨 agent 接受（校验通过+evidence 落盘+owner 重置+wake 投递当前 assignee）、仍拒绝（他 issue run / live coordinator / 未释放 lease）、done/cancelled 投递失效、resolve 后再改派失效、settled replay=blocked reopen 跨 agent（route 级）、workspaceRepairOnly 跨 agent 记录 evidence 不建续传、resolve 路由端到端 |
| `ui/src/components/ExecutionReconciliationPanel.tsx` | 源 run 属主 ≠ 当前 assignee 时显示提示行（`data-testid=reconciliation-cross-owner-note`）：源 run 属 <旧 agent>；reconcile 后续传将在 <当前 assignee> 启动 |
| `ui/src/pages/IssueDetail.tsx` | 挂载点传入解析后的 `sourceRunAgentName` / `currentAssigneeAgentName`（agentMap 命中名，缺名回退 id） |

workspaceRepairOnly 路径同步受益：同一校验函数的 board repair 分支在跨 agent 时也可记录 evidence（不建续传，`returnOwnerAgentId` 不动）。

## 投递链（未改动部分，行为核对）

- `deliverReconciledExecutions` 无改动：wake / contextSnapshot / forceFreshSession 原样；`returnOwnerAgentId` 已指向当前 assignee，其 owner-mismatch invalidated 判定随之通过，并在 resolve 后再次改派时保持拒绝。
- routes/issues.ts 其余 `returnOwnerAgentId` 消费点语义核对：
  - `assertSafeRecoveryHandBackGates`（L7626 一带）：safe hand-back 仍要求「记录的原始 owner 仍是当前 assignee」——跨 agent reconcile 走 `requireRecoverySourceMutationAuthority`（board 操作者放行），行为与改派前一致；
  - disposition retry 分支（L11028 一带）：要求 `assigneeAgentId === returnOwnerAgentId`，与 reconcile 分支无关，未动；
  - `recordedOutcome`（L11326 一带）：跨 agent reconcile 记 `restored` 而非 `handed_back`（旧 owner ≠ 当前 assignee，语义正确）。

## 与上游合并时的冲突处理（重点）

上游校验子句仍在（截至 `084e95c166`）。合并涉及本分歧时：

1. **冲突文件与处置**：
   - `execution-recovery-resolution.ts` 校验块：保留 fork 版（无 run-agentId 子句 + AMB-457B 注释）；若上游在别处新增安全不变量，接受新不变量、维持本放宽。仅当上游已落地等价修复（跨属主 reconcile 被接受）时采纳上游版本并删除本文档。
   - `markExecutionReconciliation` 的 `continuationOwnerAgentId`：上游无此参数；若上游重构该函数签名，把「resolve 时 owner 重置为当前 assignee」语义迁入新形态后再合并。
   - `routes/issues.ts` reconcile 分支调用点：保留 fork 版实参。
2. **识别标记**：代码内注释锚 `AMB-457B` / `doc/plans/2026-12-13-cross-agent-execution-reconcile.md`；测试锚 `execution-recovery-cross-agent.test.ts`。

## 验证记录

- 单测：`server && ./node_modules/.bin/vitest run src/__tests__/execution-recovery-cross-agent.test.ts` 10 通过（embedded Postgres，含 route 级 resolve 端到端 + 投递断言）
- 回归：`heartbeat-native-restart-suspension.test.ts`（resolve 路由既有契约）+ recovery 相关单测套件（结果见 AMB-464 交付评论）
- UI：`ExecutionReconciliationPanel.test.tsx` 7 通过（含跨属主提示行新测试）
- 逐文件 standalone tsc（--ignoreConfig --skipLibCheck）：`execution-recovery-resolution.ts`、`routes/issues.ts` 与基线 cc0b251032 错误多重集完全一致（476=476，零新增）
- AMB-170 复验步骤（部署后）：以 Hermi 期间失败的 run、任务已改派 ACP-dpsk 的任务为例，操作者在面板重提交 reconciliation 表单 → 应成功；`issue_recovery_actions.evidence.executionReconciliation` 落盘；`return_owner_agent_id` = ACP-dpsk；续传 wake 投递 ACP-dpsk（`forceFreshSession`）。
