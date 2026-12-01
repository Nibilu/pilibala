# ACP session fingerprint 排除 requestedModel（换模型不孤儿化会话）

## 决策状态

- 状态：已实施（fork commit `7f524ca1a9`，2026-12-01，任务 AMB-436）
- 结论：`requestedModel` 从 `SessionFingerprintIdentity` 移除（17→16 字段）；模型是 per-session 状态，不是会话身份
- 上游状态：upstream/master（fetch 于 2026-12-01，`6678554a5a`）**仍保留** `requestedModel` 于指纹 —— 本文档记录的是 fork 分歧点，合并时按下文策略处理

## 背景

AMB-431 实测：任务在多次换模型后续传时**每次都从头重新执行**（6 次 run 全部 `resume=none(fresh)`；换模型 3 次；最终 run 与最初 run 的源码文件调查重合 18/26）。根因：`requestedModel` 参与 session fingerprint → 模型一变 → `sessionKey`（`pilibala:companyId:agentId:taskKey:fingerprint`）变化 → acpx record store 寻址落空 → 全新会话 + wake prompt 整场重放。

设计依据（均为既有成文契约，非新设计）：

- `packages/adapter-utils/src/acpx-engine/execute.ts` fingerprint 构建处注释：interrupted-continuation contract 要求下一 run **resume 同一会话**（run token 已因此被刻意排除在指纹外，token 隔离改由进程生命周期承担）
- `doc/plans/2026-10-17-runtime-identity-broker-follow-up.md` 需求 8：跨 agent 续传 = task context + continuation summary + workspace + artifacts，**不复用 provider session，也不是从头重跑**
- `doc/plans/2026-10-17-acp-session-isolation-alternative.md`：同一 agent 连续 run 可复用对话上下文
- acpx runtime 语义：模型经 `setSessionModel` 应用并作为 record 的 desired model 持久化，重连时自动 replay（`replayDesiredModel`）——会话存活期内切模型本就不需要新会话

## 机制：两条续传通道（合并排查时先分清）

1. **显式 resume 通道**：`ctx.runtime.sessionParams` 携带 `acpSessionId`，经 `isCompatibleSession()`（要求 `configFingerprint` 一致）→ `ensureSession(resumeSessionId)`。日志标记 `resume=<id>`。
   - hermes lane **不走此通道**：成功 run 后服务端刻意只持久化 canonical `{sessionId}`（`run-state.ts` `requiresCanonicalSessionIds` 分支丢弃 `acpSessionId`/`configFingerprint`）。
2. **record store 通道**：`ensureSession` 按 `sessionKey` 调 `sessionStore.load()`，命中即经 `shouldReuseExistingRecord` 复用既有 record（仅 `reset_on_next_ensure`/cwd/agentCommand 变化阻断）。**指纹稳定本身即足以复用会话**，这是 hermes lane 的实际通道。
   - 日志注意：走此通道时 run 日志仍打印 `resume=none(fresh)` —— 该标记只反映通道 1，**不是**"从头重跑"的证据。会话延续要靠行为证据（agent 记得上一 run 的私有上下文）。

## 变更清单（7f524ca1a9）

| 文件 | 变更 |
| --- | --- |
| `packages/adapter-utils/src/acpx-engine/run-contracts.ts` | `SessionFingerprintIdentity` 移除 `requestedModel`；注释写明模型为 per-session 状态（AMB-436 依据） |
| `packages/adapter-utils/src/acpx-engine/execute.ts` | `fingerprintIdentity` 字面量同步移除；`applySessionConfigOptions` → `setSessionModel` 送达机制不变（fresh/resumed 通用） |
| `packages/adapter-utils/src/acpx-engine/execute-identity.test.ts` | sample 更新为 16 字段；新增模型无关性 + effort/fastMode 仍失效的守卫 |
| `packages/adapter-utils/src/acpx-engine/execute.test.ts` | 指纹维度 `it.each` 移除 `"model"`；新增行为测试 "delivers a mid-task model switch to the resumed session instead of restarting it" |

## 覆盖范围

| adapter | 共享 engine | 模型送达 | 换模型续传 |
| --- | --- | --- | --- |
| hermes_local (ACP) | ✅ | session model control | ✅ dev 实机 e2e（暗号延续 + 模型自报） |
| claude_local | ✅ | `ANTHROPIC_MODEL` env（进程启动）+ setSessionModel | 引擎级生效，未实机验证 |
| codex_local | ✅ | `CODEX_CONFIG` 启动配置 | 引擎级生效，未实机验证 |
| gemini_local | ✅ | `GEMINI_MODEL` env + setSessionModel | 引擎级生效，未实机验证 |
| kimi_local | ✅ | config option | 引擎级生效，未实机验证 |

- 不走共享引擎的 adapter（hermes-gateway、cursor-cloud、openclaw-gateway、cursor/grok/opencode/pi local 等）无 acpx 指纹机制，不受影响。
- 后端会话跨 run 连续性取决于各 bridge 的 `agentCapabilities.loadSession`（运行时 initialize 决定）。hermes-acp 声明了；claude/codex/gemini/kimi bridge 若不声明，其跨 run 后端连续性本来就不存在（上下文由控制面重建），本修复对它们的收益是 record/staged-runtime 不再随换模型 churn。

## 验证记录

- 单测：acpx-engine 全套 489 通过（含新行为测试：同 task 两 run 仅差 model → 指纹与 sessionKey 不变 → resumeSessionId 保持 → setSessionModel 送达新模型）；hermes adapter 35 通过；adapter-utils/server 直接 tsc 0 错误（全仓 typecheck 在 `ai-provider-routing.test.ts` 有 6 个既有错误，主 checkout 同样存在，与本变更无关）
- dev 实机：run1（zor-cn/deepseek-flash，记住暗号 PINEAPPLE-42）→ 切换 provider/model 至 zor-glm-flash/glm-5.3-flash → 评论唤醒 run2 → run2 日志 `Applied ACPX hermes model=custom:zor-glm-flash:glm-5.3-flash via session model control`，回复同时含暗号与新模型名。证据任务 AMB-439（已结）。

## 与上游合并时的冲突处理（重点）

上游 `SessionFingerprintIdentity` 仍含 `requestedModel`（截至 `6678554a5a`）。合并涉及本分歧时：

1. **冲突文件与处置**：
   - `run-contracts.ts`：保留我们的 16 字段版本与 AMB-436 注释；若上游给 identity **新增**其它字段，接受新字段、维持 `requestedModel` 排除。仅当上游已落地等价修复（文档+注释表明 model 刻意排除）时采纳上游版本并删除本文档。
   - `execute.ts` `fingerprintIdentity` 字面量与注释：同上；`buildSessionFingerprint` 的 `runAuthTokenHash` 排除逻辑两边一致，无冲突面。
   - `execute.test.ts`：上游的 `it.each` 指纹维度测试**仍含 `"model"`** —— 合并后再次移除该维度（并清掉 `changed` 表里的 `model` 项），保留我们的行为测试 "delivers a mid-task model switch..."；若上游改写了该测试结构，以上游结构为准但必须恢复"model 不进指纹"的断言语义（可用新行为测试替换）。
   - `execute-identity.test.ts`：sample 字段数以我们的 16 字段为准；上游新增字段照加。
2. **识别指纹是否仍含 model 的快速检查**：
   ```sh
   grep -n "requestedModel" packages/adapter-utils/src/acpx-engine/run-contracts.ts
   # 期望：仅在非指纹上下文出现（如 AcpxPreparedRuntime / billing）；SessionFingerprintIdentity 内不得出现
   grep -n '"model"' packages/adapter-utils/src/acpx-engine/execute.test.ts
   # 期望：it.each 维度列表中无 "model"；存在 mid-task model switch 行为测试
   ```
3. **运行时回归口径**：合并后跑 `npx vitest run src/acpx-engine/`（adapter-utils 目录）；实机口径 = AMB-439 式双 run 实验（换模型 + 评论唤醒 → agent 复述上一 run 私有暗号 + 新模型自报）。
4. **相关分歧文档**：本文档与 `doc/plans/2026-10-17-runtime-identity-broker-follow-up.md`（需求 8/验收标准 9-10）互为依据；运维层排错口径见 Hermes skill `paperclip-fork-development/references/acpx-session-continuity.md`。

## 后续候选（未实施）

- `requestedThinkingEffort` / `fastMode` 仍在指纹中（同为 per-session 状态，同类合同）；若实测换 effort 场景也有从头重跑痛点，按同一模式移除。
- claude/codex/gemini/kimi lane 的实机双 run 验证（bridge 二进制不在 dev 宿主，需先安装）。
