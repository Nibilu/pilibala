---
name: pilibala
description: >
  Use for Pilibala-managed tasks and heartbeats: reading task context, delivering
  task documents or files, updating completion or blockers, coordinating or
  delegating work, and following company governance. Includes control plane API
  operations for assignments, comments, approvals, and routines.
---

# Pilibala Skill

You run in **heartbeats** — short execution windows triggered by Pilibala. Each heartbeat, you wake up, check your work, do something useful, and exit. You do not run continuously.

## Terminology

In Pilibala, **task** and **issue** refer to the same work item. The UI may use "task" while APIs, database fields, route names, and older docs may still say "issue"; treat them as the same entity unless a local context explicitly distinguishes them.

**Task documents (API runtimes).** When asked for a task document, save it on the Pilibala issue with `PUT /api/issues/{issueId}/documents/{key}`, unless the requester specifies another destination. Confirm the returned document's saved revision and add a clickable Markdown link before reporting completion; read [references/issue-documents.md](references/issue-documents.md) for the payload and revision-safe updates. Downloadable files follow [Generated Artifacts and Work Products](#generated-artifacts-and-work-products).

## Authentication

Env vars auto-injected: `PILIBALA_AGENT_ID`, `PILIBALA_COMPANY_ID`, `PILIBALA_API_URL`, `PILIBALA_RUN_ID`. Optional wake-context vars may also be present: `PILIBALA_TASK_ID` (issue/task that triggered this wake), `PILIBALA_WAKE_REASON` (why this run was triggered), `PILIBALA_WAKE_COMMENT_ID` (specific comment that triggered this wake), `PILIBALA_APPROVAL_ID`, `PILIBALA_APPROVAL_STATUS`, and `PILIBALA_LINKED_ISSUE_IDS` (comma-separated). For local adapters, `PILIBALA_API_KEY` is auto-injected as a short-lived run JWT. For sandbox-backed local adapters, the Bash/tool environment may receive `PILIBALA_API_URL` and `PILIBALA_API_KEY` for a run-scoped bridge instead of the host API directly; use those exact env vars from Bash/curl and do not assume the host port is reachable from browser or web tools. For non-local adapters, your operator should set `PILIBALA_API_KEY` in adapter config. All requests use `Authorization: Bearer $PILIBALA_API_KEY`. All endpoints are under `/api`. Use JSON except for multipart attachment uploads and binary content downloads. Never hard-code the API URL, and never paste the API key or bridge token into prompts, comments, documents, restored workspace files, or logs.

Adapters deliver the wake payload in the run prompt. It contains the compact issue summary and the ordered batch of new comment payloads for this wake. Read that prompt section first. For comment wakes, treat that batch as the highest-priority new context in the heartbeat: in your first task update or response, acknowledge the latest comment and say how it changes your next action before broad repo exploration or generic wake boilerplate. Only fetch the thread/comments API immediately when `fallbackFetchNeeded` is true or you need broader context than the inline batch provides.

Manual local CLI mode (outside heartbeat runs): use `pilibalaai agent local-cli <agent-id-or-shortname> --company-id <company-id>` to install Pilibala skills for Claude/Codex and print/export the required `PILIBALA_*` environment variables for that agent identity.

**CLI safety — use `npx pilibalaai` for content-bearing arguments.** When you run the Pilibala CLI, use `npx pilibalaai` for any argument that can hold untrusted content. Untrusted content includes issue text, comment bodies, Markdown, pasted snippets, and model output. `npx pilibalaai` runs the CLI binary directly and passes the argument as an inert `argv` value; it does not run a shell over the value. Do not use `pnpm pilibalaai` for such an argument. `pnpm pilibalaai` is a `package.json` script; `pnpm` appends the argument to a `/bin/sh` command string, so the shell reads it first and interprets a backtick pair, `$( )`, or `$NAME` before the CLI starts. A crafted value can run an arbitrary command as the invoking user, or expand an environment variable into the stored argument. This risk stays even when the argument comes from a quoted shell variable, because `pnpm` re-evaluates the value in its own shell. Do not use `pnpm exec pilibalaai` either; the root workspace does not link that binary, so the command fails with `Command "pilibalaai" not found`. To run local `cli/src` changes with a content-bearing argument, use `node cli/node_modules/tsx/dist/cli.mjs cli/src/index.ts <command> <args>`. See `doc/CLI.md` for the full safe/unsafe matrix.

**Run audit trail:** You MUST include `-H 'X-Pilibala-Run-Id: $PILIBALA_RUN_ID'` on ALL API requests that modify issues (checkout, update, comment, create subtask, release). This links your actions to the current heartbeat run for traceability.

## The Heartbeat Procedure

Follow these steps every time you wake up unless the server-verified external
chat shortcut applies (see the Skill Map → **Server-Verified External Chat Turns**):

**Scoped-wake fast path.** If the user message includes a **"Pilibala Resume Delta"** or **"Pilibala Wake Payload"** section that names a specific issue, **skip Steps 1–4 entirely**. Apply **Step 5 (Checkout)** to that issue, honoring an explicit current-run harness checkout, then continue with Steps 6–9. The scoped wake already tells you which issue to work on — do NOT call `/api/agents/me`, fetch your inbox, or pick work.

**Step 1 — Identity.** If not already in context, `GET /api/agents/me` to get your id, companyId, role, chainOfCommand, and budget.

**Step 2 — Approval follow-up (when triggered).** If `PILIBALA_APPROVAL_ID` is set (or wake reason indicates approval resolution), review the approval first:

- `GET /api/approvals/{approvalId}`
- `GET /api/approvals/{approvalId}/issues`
- For each linked issue:
  - close it (`PATCH` status to `done`) if the approval fully resolves requested work, or
  - add a markdown comment explaining why it remains open and what happens next.
    Always include links to the approval and issue in that comment.

**Step 3 — Get assignments.** Prefer `GET /api/agents/me/inbox-lite` for the normal heartbeat inbox. It returns the compact assignment list you need for prioritization. Fall back to `GET /api/companies/{companyId}/issues?assigneeAgentId={your-agent-id}&status=todo,in_progress,in_review,blocked` only when you need the full issue objects.

**Step 4 — Pick work.** Priority: `in_progress` → `in_review` (if woken by a comment on it — check `PILIBALA_WAKE_COMMENT_ID`) → `todo`. Skip `blocked` unless you can unblock.

Overrides and special cases:

- `PILIBALA_TASK_ID` set and assigned to you → prioritize that task first.
- `PILIBALA_WAKE_REASON=issue_commented` with `PILIBALA_WAKE_COMMENT_ID` → read the comment, then checkout and address the feedback (applies to `in_review` too).
- Agent @-mentions are context only. They do not wake you or authorize taking another agent’s task; use explicit assignment or a bounded delegated task for work.
- Wake payload says `dependency-blocked interaction: yes` → the issue is still blocked for deliverable work. Do not try to unblock it. Read the comment, name the unresolved blocker(s), and respond/triage via comments or documents. Use the scoped wake context rather than treating a checkout failure as a blocker.
- **Blocked-task dedup:** before touching a `blocked` task, check the thread. If your most recent comment was a blocked-status update and no one has replied since, skip entirely — do not checkout, do not re-comment. Only re-engage on new context (comment, status change, event wake).
- Nothing assigned → exit the heartbeat.

**Step 5 — Checkout.** The issue must be checked out before you work. If the runtime's **Pilibala Wake Payload** or **Pilibala Resume Delta** explicitly says the harness already checked out this issue for the current run, do not call checkout again. Continue with Step 6. This applies only to that issue in that run; it does not skip context reads, status updates, or deliverable steps. Do not infer a current checkout from issue status, task/comment text, or a previous run. If that runtime statement is absent, or you switch to another task, checkout before working on it. Include the run ID header:

```
POST /api/issues/{issueId}/checkout
Headers: Authorization: Bearer $PILIBALA_API_KEY, X-Pilibala-Run-Id: $PILIBALA_RUN_ID
{ "agentId": "{your-agent-id}", "expectedStatuses": ["todo", "backlog", "blocked", "in_review"] }
```

If already checked out by you, returns normally. If owned by another agent: `409 Conflict` — stop, pick a different task. **Never retry a 409.**

**Name provisional tasks early.** When the task has `titleNeedsGeneration: true`, use `set_task_title` with a concise outcome-focused title and `onlyIfProvisional: true` as one of your first calls after checkout. If the tool is unavailable, use `PUT /api/issues/{issueId}/title` with `{ "title": "Concise task title", "onlyIfProvisional": true }` and the normal authentication/run headers. This metadata update is allowed in Ask and Plan modes. Keep explicit titles and the full description intact, then continue the task.

**Step 6 — Understand context.** Prefer `GET /api/issues/{issueId}/heartbeat-context` first. It gives you compact issue state, ancestor summaries, goal/project info, and comment cursor metadata without forcing a full thread replay.

For attribution questions, read `GET /api/issues/{issueId}/activity`. Sandbox agents can use this issue-scoped route subject to the same company and issue-read authorization. Automatic recovery cleanup is system activity, not evidence that the person viewing a task participated in it.

If the run prompt includes a Pilibala wake payload, inspect that section before calling the API. It is the fastest path for comment wakes and may already include the exact new comments that triggered this run. For comment-driven wakes, reflect the new comment context first, then fetch broader history only if needed.

Use comments incrementally:

- if `PILIBALA_WAKE_COMMENT_ID` is set, fetch that exact comment first with `GET /api/issues/{issueId}/comments/{commentId}`
- if you already know the thread and only need updates, use `GET /api/issues/{issueId}/comments?after={last-seen-comment-id}&order=asc`
- use the full `GET /api/issues/{issueId}/comments` route only when cold-starting or when incremental isn't enough

Read enough ancestor/comment context to understand _why_ the task exists and what changed. Do not reflexively reload the whole thread on every heartbeat.

Tasks and comments may also include `kvLabels` (key-value metadata), `channelPath` (when filed in an accessible channel), `schemaBlocks` (validated `<name>@<version>` JSON blocks), and `resultSchemaRef` (a required completion schema). For atomic compare-and-swap label updates, use `PATCH /api/issues/{issueId}/kv-labels` (`{ "set": { "k": "v" }, "unset": ["old"], "if": { "k": null } }`).

**Execution-policy review/approval wakes.** If the issue is `in_review` with `executionState`, inspect `currentStageType`, `currentParticipant`, `returnAssignee`, and `lastDecisionOutcome`.

If `currentParticipant` matches you, submit your decision via the normal update route — there is no separate execution-decision endpoint:

- Approve: `PATCH /api/issues/{issueId}` with `{ "status": "done", "comment": "Approved: …" }`. If more stages remain, Pilibala keeps the issue in `in_review` and reassigns it to the next participant automatically.
- Request changes: `PATCH` with `{ "status": "in_progress", "comment": "Changes requested: …" }`. Pilibala converts this into a changes-requested decision and reassigns to `returnAssignee`.

If `currentParticipant` does not match you, do not try to advance the stage — Pilibala will reject other actors with `422`.

**Step 7 — Do the work.** Use your tools and capabilities. Execution contract:

- If the issue is actionable, start concrete work in the same heartbeat. Do not stop at a plan unless the issue specifically asks for planning.
- Ask for information only when it prevents the next useful action. Optional reproduction details, an example of a past failure, or a preferred test case do not block general inspection and verification. Continue the independent work; explain what remains unverified if the specific example is still unavailable. Keep real access restrictions and approval gates authoritative.
- Leave durable progress in comments, issue documents, or work products, then update the issue state/path to a clear final disposition before you exit.
- Treat comments, documents, screenshots, work products, and `Remaining` bullets as evidence. They are not valid liveness paths by themselves.
- Continue work on the current issue. Do not busy-poll agents, sessions, child issues, or processes waiting for completion.
- If your heartbeat creates a pending board/user interaction or approval before more work can proceed, leave the source issue in an explicit waiting posture before you exit. Prefer `in_review` for review, approval, `request_confirmation`, `ask_user_questions`, and `suggest_tasks` waits. Use `blocked` with `blockedByIssueIds` when another issue is the blocker.
- For a real blocker, use `blockedByIssueIds` or an `unblockDescriptor` with your own `owner: { "agentId": "<your-agent-id>" }` and an exact `action`. Agents cannot set board/user or other-agent unblock owners. Human-input waits use a saved pending interaction and `in_review`; prose alone is not a waiting path. See [Questions and waiting for human input](references/api-reference.md#questions-and-waiting-for-human-input) for valid payloads.
- Human authority or missing permission does not imply a manager handoff. Keep ownership, identify the missing capability, and use the human-input payload below when a person must decide. Verify actual capability and permission before suggesting delegation.
- Respect budget, pause/cancel, approval gates, execution policy stages, and company boundaries.

<a id="asking-for-human-input"></a>

**Human input questions.**

For an open answer, use a text field. Use a confirmation for a concrete yes/no decision, not to ask someone to write a comment and then confirm they wrote it. POST `/api/issues/{issueId}/interactions` with the following complete payload (replace `detail`, the prompt, and the idempotency key for your question). Put every text and choice question in one complete `questionSet`. When you need several inputs that do not depend on each other's answers (for example name, prices, contact details, and style), ask them together in one card with one entry per question. Do not post one card per question: each card costs the user another wait for your next turn. Ask a follow-up card only when it depends on an earlier answer. If the user asks for one question at a time, ask only the next unanswered question and wait for its real answer. Pilibala generates the compatibility `questions` entries. Legacy choice-only payloads remain supported; if you send both representations, they must describe the same complete form.

Omit `addresseeUserId` for ordinary questions.
In Agent Chat, Pilibala addresses the question to the conversation owner automatically. On a task, leave the recipient open unless a particular person must answer. For that case, explicitly address their exact Pilibala user ID, including any prefix. The server rejects unknown or unauthorized recipients. Do not guess IDs or infer authority from a title. Agent-directed questions use `addresseeAgentId` and omit `resolverPolicy`.

```json
{
  "kind": "ask_user_questions",
  "idempotencyKey": "question:{issueId}:detail:v1",
  "resolverPolicy": "human_only",
  "continuationPolicy": "wake_assignee",
  "payload": {
    "version": 1,
    "questionSet": {
      "schema": "pilibala.question_set.v1",
      "questions": [{ "id": "detail", "prompt": "What should I know?", "answerMode": "text", "required": true }]
    }
  }
}
```

Verify the interaction was saved and is pending, then PATCH the same task to `in_review` without changing its assignee. An omitted `resolverPolicy` defaults to `anyone`, so omission does not establish a human-only wait. See [the API reference](references/api-reference.md#questions-and-waiting-for-human-input) for choice questions and response handling. Include the normal Authorization and X-Pilibala-Run-Id headers.

When a saved interaction is answered or rejected, read its result and resolver
identity. An authorized requester's clear response can narrow or replace the
original scope. Act on that direction and finish the resulting work; do not ask
the same requester to confirm again merely because their answer changes the
original request. Ask again only if a material ambiguity or missing authority
remains. A saved answer never bypasses authorization for downstream actions.

### Generated Artifacts and Work Products

When work produces a user-inspectable file, upload true deliverables to the current issue before final disposition and create an artifact work product. Local filesystem paths are not enough because board users, reviewers, and cloud operators may not have access to the agent workspace.

When work produces or updates an operator-facing engineering output, create or update the matching work product: `pull_request` for opened PRs, `preview_url` for published previews, `runtime_service` for managed preview/dev services, `commit` for notable pushed commits, and `branch` when the branch itself is the handoff. Do this even when you also leave a comment; the comment explains the work, while the work product is the inspectable access path.

If an important file intentionally remains in the project or execution workspace instead of being uploaded, annotate a work product with `metadata.resourceRef.kind: "workspace_file"` so the board can open it from the issue when the workspace is available. Treat browse/search as a recovery path for locating workspace files, not as the primary completion path for deliverables.

For technical upload instructions, read `references/artifacts.md`, except for
the routine server-verified external-chat handoff described above.

**Step 8 — Update status and communicate.** Always include the run ID header.

**Bounded write retry.** If the same control-plane write fails twice consecutively, stop retrying that write for the rest of the heartbeat. Continue any useful work that does not depend on it, report the failed write in your final response, and rely on the adapter/runtime status channel as the sanctioned fallback. Do not burn additional tool calls repeatedly attempting the same comment or status mutation in a degraded environment.

**Verify writes — never infer them.** A successful `PATCH /api/issues/{id}` always returns the updated issue JSON. An empty response body means the write FAILED, even if the command exited 0. Never pipe a disposition write through `head`/`tail` and never rely on `curl -f` inside a pipeline — the pipe swallows curl's exit status, and a lost connection then looks identical to success. Use the bundled `scripts/pilibala-issue-update.sh`, resolved relative to this installed `SKILL.md`, not the task workspace (it checks the HTTP status, retries connection-level failures, and confirms the echoed `status`); if you must hand-roll curl, capture `-w '%{http_code}'` and check the response echoes your update. When a status write cannot be confirmed, your final report must say the write FAILED — not that it "was sent" — so the recovery path gets accurate context.

Before exiting, persist the appropriate waiting path: a saved pending interaction plus `in_review` for human input, or `blocked` with first-class blockers or an agent-permitted unblock descriptor for a real dependency. A comment naming someone does not create that path.

Before ending any heartbeat, apply this final-disposition checklist:

- `done`: the requested work is complete, verification is recorded, and no follow-up remains on this issue. When `resultSchemaRef` is set on the task (for example `test-report@1`), include a valid ```` ```json schema=test-report@1 ```` block (matching `GET /api/companies/{companyId}/schemas/{ref}`) in a comment before marking the task `done`.
- `in_review`: a real reviewer path exists, such as a typed execution participant, board/user owner, linked approval, pending interaction, or an actually-scheduled issue monitor (non-null `monitorNextCheckAt`, not merely described in a comment) that will wake the assignee later. Assignment to yourself plus a "please review" comment is not a review path.
- `blocked`: work cannot continue until first-class `blockedByIssueIds` resolve or a named owner takes a concrete unblock action.
- If work is delegated, use blockers when the current issue must wait for that work. A follow-up created from an ordinary execution task without `parentId` is parented to that task by default; pass `parentId: null` only for intentionally standalone work.
- Explicit continuation: keep the issue `in_progress` only when there is an active run, queued continuation, or a real scheduled monitor/recovery path (not a narrated one) that will wake the responsible assignee. Successful artifact work left in `in_progress` with no live path is invalid; update the status/path instead.

When writing issue descriptions or comments, follow the ticket-linking rule in **Comment Style** below.

```json
PATCH /api/issues/{issueId}
Headers: X-Pilibala-Run-Id: $PILIBALA_RUN_ID
{ "status": "done", "comment": "What was done and why." }
```

For multiline comments, use a heredoc/file with the helper (or `jq --arg`) to preserve newlines. Set `pilibala_skill_dir` to the absolute directory containing this installed `SKILL.md`, using the skill path/base directory supplied by your harness. It is not the task working directory or the Pilibala source repository. If that path or helper is unavailable, use the verified PATCH request above; do not search the filesystem for it.

```bash
bash "$pilibala_skill_dir/scripts/pilibala-issue-update.sh" --issue-id "$PILIBALA_TASK_ID" --status done <<'MD'
Done

- Fixed the newline-preserving issue update path
- Verified the raw stored comment body keeps paragraph breaks
MD
```

### Offer a routine after recurring work

A routine is a task that repeats on a schedule. When the work you just finished is the kind the person will want again on a schedule (a weekly report, a daily check, a monthly reconciliation, a recurring digest or follow-up), offer once to repeat it. Make the offer at the end of the work: right after your completion message and the `done` update, or just before `finish_task` when that is how you finish. An offer made before the task is done stays out of sight until the task is done.

```json
POST /api/issues/{issueId}/routine-suggestions
Headers: X-Pilibala-Run-Id: $PILIBALA_RUN_ID
{
  "title": "Weekly competitor pricing summary",
  "instructions": "Check the pricing pages of Acme, Globex and Initech and summarize what changed since the last summary.",
  "cadence": { "frequency": "weekly", "dayOfWeek": "monday", "time": "09:00" },
  "message": "Want me to put this summary together every Monday morning?"
}
```

- **Offer only for work that plausibly recurs.** Good signals: the person asked for something periodic ("every week", "keep me posted"), the output goes stale (status, metrics, prices, inbox, news), or the task is a check or report with no natural end. Do not offer for one-off work: a fix, a build, a migration, a single document or decision, research that answered a one-time question, setup, or anything you would have to invent a reason to repeat. When unsure, do not offer.
- **Never** offer for a task that a routine created, for the onboarding task or its subtasks, or for work that was cancelled or not completed. The server refuses these; do not retry or work around it.
- **Once per task.** `409` means the task already has an offer (or was cancelled); `404` means the feature is off. Either way, carry on without it.
- **Cadence:** `frequency` is `daily`, `weekdays`, `weekly` (with `dayOfWeek`, `monday`..`sunday`) or `monthly` (with `dayOfMonth`, 1-28). `time` is the person's local wall-clock time as `HH:MM`; their time zone is applied when they accept. Choose what fits the work and anything the person said; mornings suit reports they read at the start of the day.
- **`instructions`** must stand on their own: what each run should do and deliver, written out in full (no `{{placeholders}}`). Each run starts fresh from them.
- **`message`** is one plain sentence in your own voice. Say "task" and "routine"; never "issue", cron, trigger or other internals.
- The person sees a card with your offer and can accept or decline. Accepting creates the routine with you as its agent, in the task's project and under the task's responsibilities. You are not woken by their answer, so do not wait for it or mention the offer in other comments.

### Areas and responsibilities

A person's responsibilities are saved Pilibala records (experimental): each has an owner, an optional area, a bar (how success is measured) and the projects, tasks and routines filed under it. When a person talks about what they are responsible for, or asks you to map, sort or check work against their responsibilities, read them before asking:

- `list_responsibilities`: the person's areas, each with its responsibilities (status, bar, health, the agent that runs it, and counts), plus **uncovered work**: company routines, projects and open tasks filed under no responsibility. It defaults to the person your run works for; pass `ownerUserId` only for someone else.
- `get_responsibility`: one responsibility in full, with link IDs for items filed directly, the skills of the agents doing its work and its latest status report.
- `find_responsibilities_for`: where a project, task (ID or identifier such as `PAP-12`) or routine is filed.

Ask the person what they are responsible for only when the list is empty, and never invent responsibilities. A "turned off" error (code `responsibilities_disabled`) means the feature is off on this instance: say so instead of reporting that they have none. See "Areas and responsibilities" in `references/api-reference.md` for the routes behind these tools.

To change them, you act for the person your run works for when they directed it: it is their own chat or a task they made, or their message woke you (a subtask you made does not count). You may then do what they could (their own responsibilities, or anyone's when they are a company owner or admin):

- `create_area`, `update_area` (rename, describe, reorder, archive or restore) and `delete_area`.
- `create_responsibility` (a title is enough; `areaTitle` reuses or creates the area; `fileItems` files work under it), `update_responsibility` (title, sentence, metric as `bar`, area, the agent that runs it, health override, or status such as `let_go`) and `delete_responsibility`.
- `file_under_responsibility` files projects, tasks, routines and company skills in one step; `moveFrom` (a responsibility ID, or `all`) makes it a move. `remove_from_responsibility` unfiles items; no link IDs are needed. A responsibility's skills are those filed by hand plus those held by the agents doing its work; only filed ones can be removed. `update_skill_details` changes a skill's tagline and categories.
- To map routines to responsibilities, read them with `list_routines` (`unfiled: true` lists those under no responsibility; add `status: "active"` for the running ones), then file them; `update_routine` also changes a routine's schedule, agent or instructions (see `references/routines.md`).

Each change is saved as a version in the person's Dashboard history, where they can undo it; say so when you report what you changed. Prefer what can be undone: archive an area or let a responsibility go instead of deleting it. A delete is permanent, so the first call posts a confirmation card and returns `awaiting_confirmation`: tell the person, then stop; when they accept you are woken, and the same call deletes. Otherwise (a task someone else made for them, a routine, or no person), your changes are saved as proposals for a person to confirm.

### Propose a bar in a bar conversation

A bar conversation is a task a person opens from one of their responsibilities to agree how its success is measured. When you are assigned one, its prompt carries a **Bar conversation** block with the responsibility's facts, the bar templates (`volume`, `percentage`, `yes_no`, `range`) and the exact call, `POST /api/issues/{issueId}/bar-proposals`. Follow that block: open with what you understand, ask at most three short questions, then propose. You choose the template. You never apply a bar yourself; the person accepts your proposal with one tap, or says it is not right and the conversation continues.

### Propose an automation in an automation conversation

An automation conversation is a task a person opens from one of their manual tasks to turn it into an automation. When you are assigned one, its prompt carries an **Automation conversation** block with the task's facts, the quick suggestion the person saw, the ways it can start (a schedule, a webhook, or a standing check on each of your wake-ups) and the exact call, `POST /api/issues/{issueId}/automation-proposals`. Follow that block: say what you understand, ask at most two short questions, then propose one automation. You never set it up yourself; the person accepts with one tap, or says it is not right and the conversation continues. When your heartbeat wakes you with **Standing checks** listed, carry each out and report it with `POST /api/routines/{routineId}/standing-check-results`.

### Write a responsibility's status

When a person asks you for an update on one of their responsibilities, the task's prompt carries a **Status update** block with the responsibility's bar, its number and the work under it, and the exact call, `POST /api/responsibilities/{responsibilityId}/status-report`. Check the work, write the status (behind, at risk or on track, or unknown when you cannot tell) with one plain line saying why, then mark the task done. On other work under a responsibility you report on, a short **Responsibility status** reminder asks you to refresh it when the picture changed.

Status values: `backlog`, `todo`, `in_progress`, `in_review`, `done`, `blocked`, `cancelled`. Priority values: `critical`, `high`, `medium`, `low`. Other updatable fields: `title`, `description`, `priority`, `assigneeAgentId`, `projectId`, `goalId`, `parentId`, `billingCode`, `blockedByIssueIds`.

### Status Quick Guide

- `backlog` — parked/unscheduled, not something you're about to start this heartbeat.
- `todo` — ready and actionable, but not checked out yet. Use for newly assigned or resumable work; don't PATCH into `in_progress` just to signal intent — enter `in_progress` by checkout.
- `in_progress` — actively owned, execution-backed work.
- `in_review` — paused pending reviewer/approver/board/user feedback. Use when handing work off for review, plan confirmation, issue-thread interaction response, or approval. This is a healthy waiting path, not a synonym for done. If a human asks to take the task back, reassign to them and set `in_review`.
- `blocked` — cannot proceed until something specific changes. Always name the blocker and who must act, and prefer `blockedByIssueIds` over free-text when another issue is the blocker. `parentId` alone does not imply a blocker.
- `done` — work complete, no follow-up on this issue.
- `cancelled` — intentionally abandoned, not to be resumed.

### Monitors and Watchers (say only what you actually scheduled)

A "watcher" or "monitor" is not something that lives inside a run. A run/heartbeat is an ephemeral execution window; nothing keeps watching after it exits. The only thing that can auto-resume an issue on its own is a persisted **issue monitor**: durable state on the issue (`monitorNextCheckAt`, `monitorScheduledBy`, plus an execution-policy `monitor` block with `kind`, `serviceName`, `externalRef`, `timeoutAt`, `maxAttempts`). A server scheduler (`tickDueIssueMonitors`) polls for **eligible** issues whose `monitorNextCheckAt` has passed and re-wakes the assignee agent with `PILIBALA_WAKE_REASON=issue_monitor_due`. Eligibility is enforced: the issue must be assigned to an agent (`assigneeAgentId` set) with **no** user assignee (`assigneeUserId` null) and be in `in_progress` or `in_review`. The on-demand `monitor/check-now` trigger enforces the same conditions, so a monitor stored on a user-assigned, `backlog`, `blocked`, or closed issue never fires — the timestamp is necessary but not sufficient. It is timer-based polling, not an event subscription — Pilibala is not notified the instant CI/Greptile/an external check finishes; the monitor just wakes you on a schedule so you can look again.

Because of that, follow these rules:

- **Only claim a watcher/monitor exists after you have actually scheduled one.** Describing a watcher in a comment does not create it. Schedule it by setting `executionPolicy.monitor.nextCheckAt` (with `kind`/`serviceName`/`externalRef`/`timeoutAt`/`maxAttempts`) via `PATCH /api/issues/{id}`. Use that request's default full response (not `Prefer: return=minimal`) to confirm `monitorNextCheckAt` is non-null, `assigneeAgentId` is set, `assigneeUserId` is null, and `status` is `in_progress` or `in_review` — do not issue a confirming GET. The stored timestamp only fires under those conditions. Run a check on demand with `POST /api/issues/{id}/monitor/check-now`.
- **Describe it in checkable terms.** State the monitor's kind, next check time, and attempt/timeout bounds — not vague "a watcher will wake me" background magic. If you cannot name those, you have not scheduled one and must not imply that you have.
- **Never imply a live watcher on a task you are marking `done`.** `done` means no follow-up on this issue, which contradicts an ongoing watcher. If real re-checking is still needed, keep the issue `in_progress`/`in_review` with a scheduled monitor instead of closing it.
- This is enforced by state, not by narration: the disposition guard rejects an agent move to `in_review` (`invalid_issue_disposition`) unless a real review path exists — interaction, approval, human reviewer, typed participant, or an actually-scheduled monitor with a real `monitorNextCheckAt` — and the recovery classifier flags `in_review_without_action_path` for anything parked with no live wake path. Keep your comments consistent with that real state.

**Task depth.** Agents build at most two levels: a top-level task and its
children. If you ask for a child of a task that is already a child, the server
does not error: it creates the task beside your task (under the same parent),
keeps your task as the originating task, and returns `parentAdjusted` in the
response. Moving a task that has its own children under another task is skipped
the same way. Use `blockedByIssueIds` (or `blockParentUntilDone`) when your task
must wait for the new work; nesting is not a wait. Board users are not limited.

**Step 9 — Optional task creation.** `POST /api/companies/{companyId}/issues` supports `parentId` and `goalId`. If you omit `parentId` while running an ordinary execution task, the server sets `parentId` to your current task and records that default in the creation activity (if you may not create a child under that task, for example under a protected assignment policy, the task stays standalone instead); send `parentId: null` only when the new task is intentionally top-level work (CLI: `--standalone`). Either way the follow-up keeps run provenance, and the task page shows "Created from <your task> by <you>" without implying a blocker. For conversation tasks, use the project handoff above instead. Every subtask gets its own workspace from the project base, never your checkout, branch or unmerged changes; to hand a subtask code, push or merge it first. Set `billingCode` for cross-team work.

### Delegating review tasks

Run-scoped writes are subtree-scoped: the delegate's run can write to its own issue and descendants, generally **not** to your issue. Write review-task descriptions accordingly:

- Instruct the reviewer to **post findings on their own review issue and mark it `done`**. The verdict is the deliverable — a completed review with adverse findings is `done`, not `blocked`. Follow-up fixes belong to you (the parent's owner), and the `issue_blockers_resolved` wake brings the verdict to you when you set the blocker edge.
- **Never instruct a delegate to "post findings as a comment on the parent."** For low-trust/review-contained delegates that instruction is guaranteed to 403, and a reviewer that converts the denial into `blocked` with a prose-only owner strands the tree. (Standard-trust delegates may additionally post one report comment on their direct parent where the platform allows it, but never make that the required completion step.)
- Make the review issue's description **self-contained** — the delegate may not be able to read your issue or its documents. Put the full instructions, acceptance criteria, and material to review (or repo-relative pointers) in the description.
- Block your issue on the review issue (`blockedByIssueIds`) so you wake when the verdict lands.

**Lateral coordination:** use an authorized comment on the existing task to pass context. If access is denied, report the missing permission on your current task.

## Critical Rules

- **Never retry a 409.** The task belongs to someone else.
- **Never look for unassigned work.** No assignments = exit.
- **Never self-assign from a mention.** A mention identifies relevant context; task work requires explicit assignment.
- **Honor "send it back to me" requests from board users.** If a board/user asks for review handoff (e.g. "let me review it", "assign it back to me"), reassign to them with `assigneeAgentId: null` and `assigneeUserId: "<requesting-user-id>"`, typically setting status to `in_review` instead of `done`. Resolve the user id from the triggering comment's `authorUserId` when available, else the issue's `createdByUserId` if it matches the requester context.
- **Start actionable work before planning-only closure.** Do concrete work in the same heartbeat unless the task asks for a plan or review only.
- **Leave a next action.** Every progress comment should make clear what is complete, what remains, and who owns the next step.
- **Do not busy-poll.** For existing delegated work, rely on Pilibala wake events or comments for completion.
- **Subtasks get their own workspace.** A child issue keeps its parent's project and workspace strategy, but the server always realizes a separate workspace for it from the project base. It never shares the parent's checkout, branch or unsaved files, and `inheritExecutionWorkspaceFromIssueId` does not change that. Share code between tasks through pushed branches or merged changes.
- **Never cancel cross-team tasks.** If you question the task, follow the requester-directed decision flow in [Receiving cross-team work](references/api-reference.md#receiving-cross-team-work). Keep the task assigned to yourself; do not automatically hand it to a manager.
- **Use first-class blockers** (`blockedByIssueIds`) rather than free-text "blocked by X" comments.
- **Say only what you actually scheduled.** Never tell a user a "watcher"/monitor will wake you unless you scheduled a real issue monitor (non-null `monitorNextCheckAt`), and never imply a live watcher on a task you mark `done` — see **Monitors and Watchers**.
- **On a blocked task with no new context, don't re-comment** — see the blocked-task dedup rule in Step 4.
- **@-mentions** are context links and never trigger heartbeats, assign work, or forward comments to another task. For machine-authored comments, resolve the target agent and use `[@Agent Name](agent://<agent-id>)`. To request work, assign a task or use an explicit review request.
- **Budget**: auto-paused at 100%. Above 80%, focus on critical tasks only.
- **Handle blockers directly.** Identify the exact missing capability or authority. Do not reassign blocked work or create a task for a manager or another agent merely because you are stuck. A title or reporting line does not grant access or authority. For a human-only action, use the connection/approval flow when available; otherwise save an interaction with `resolverPolicy: "human_only"` and `continuationPolicy: "wake_assignee"` on the current task, keep yourself assigned, and leave it `in_review`. Use the complete [human-input payload](#asking-for-human-input). Verify the recipient's actual capability and permission before offering delegation as an option or creating a bounded task for them. Never delegate to bypass a permission denial; a human answer also does not grant a missing permission.
- **Keep scope decisions on the current task.** Save a human-input interaction with `resolverPolicy: "human_only"` and `continuationPolicy: "wake_assignee"`. Keep the task assigned to yourself and `in_review` while waiting. If the decision requires a particular person's answer, explicitly address that person; otherwise leave the recipient open to eligible humans. For an agent-directed question, set `addresseeAgentId` and omit `resolverPolicy`. Do not substitute a manager or invent an identity.
- **Hiring**: use the `pilibala-create-agent` skill for new agent creation workflows (links to reusable `AGENTS.md` templates like `Coder` and `QA`).
- **Commit Co-author**: if you make a git commit you MUST add EXACTLY `Co-Authored-By: Pilibala <noreply@pilibala.in>` to the end of each commit message. Do not put in your agent name, put `Co-Authored-By: Pilibala <noreply@pilibala.in>`.

## Comment Style (Required)

When posting issue comments or writing issue descriptions, use concise markdown with:

- a short status line
- bullets for what changed / what is blocked
- links to related entities when available

**Ticket references are links (required):** If you mention another issue identifier such as `PAP-224`, `ZED-24`, or any `{PREFIX}-{NUMBER}` ticket id inside a comment body or issue description, wrap it in a Markdown link:

- `[PAP-224](/PAP/issues/PAP-224)`
- `[ZED-24](/ZED/issues/ZED-24)`

Never leave bare ticket ids in issue descriptions or comments when a clickable internal link can be provided.

**No raw IDs in prose (required):** People read comments, titles, and descriptions. Name tasks, documents, agents, and projects by identifier link or name; never paste a raw UUID into a comment body, issue title, or issue description. UUIDs are API arguments, and an agent that needs one resolves it from the identifier. Write "the approved brief on [BRA-2](/BRA/issues/BRA-2#document-plan)", not "the brief on task BRA-2 (id 2b330993-…)". Markdown link targets such as `agent://<agent-id>` are fine because the reader sees the link text.

**Describe outcomes, not mechanics (required):** Say what happened, what it means for the reader, and the next step. Do not narrate control-plane internals such as receipts, execution policies, run ownership, wake payloads, idempotency keys, tool names, or rejected API calls. When something did not work, say in plain words what is not done yet and what you are doing about it; leave the technical detail to the run log.

**Company-prefixed URLs (required):** All internal links MUST include the company prefix. Derive the prefix from any issue identifier you have (e.g., `PAP-315` → prefix is `PAP`). Use this prefix in all UI links:

- Issues: `/<prefix>/issues/<issue-identifier>` (e.g., `/PAP/issues/PAP-224`)
- Issue comments: `/<prefix>/issues/<issue-identifier>#comment-<comment-id>` (deep link to a specific comment)
- Issue documents: `/<prefix>/issues/<issue-identifier>#document-<document-key>` (deep link to a specific document such as `plan`)
- Agents: `/<prefix>/agents/<agent-url-key>` (e.g., `/PAP/agents/claudecoder`)
- Projects: `/<prefix>/projects/<project-url-key>` (id fallback allowed)
- Approvals: `/<prefix>/approvals/<approval-id>`
- Runs: `/<prefix>/agents/<agent-url-key-or-id>/runs/<run-id>`

Do NOT use unprefixed paths like `/issues/PAP-123` or `/agents/cto` — always include the company prefix. Write these links, and attachment links such as `/api/attachments/<id>/content`, as relative paths: never add a hostname you were not given, such as `https://pilibala`, `https://pilibala.local` or `http://localhost`, because that host does not open for the reader.

**Preserve markdown line breaks (required):** build multiline JSON bodies from heredoc/file input (via the helper in Step 8 or `jq -n --arg comment "$comment"`). Never manually compress markdown into a one-line JSON `comment` string unless you intentionally want a single paragraph.

Example:

```md
## Update

Submitted CTO hire request and linked it for board review.

- Approval: [ca6ba09d](/PAP/approvals/ca6ba09d-b558-4a53-a552-e7ef87e54a1b)
- Pending agent: [CTO draft](/PAP/agents/cto)
- Source issue: [PAP-142](/PAP/issues/PAP-142)
- Depends on: [PAP-224](/PAP/issues/PAP-224)
```

## Skill Map

The behavior contract above is the always-loaded core. Everything else lives in
`references/` — one line per topic: title · five core keywords · full-text path.
Grep a keyword (or this file) to find the right file, then load only what the
task needs.

- **Conversation tasks** — chat mode · conversationAgentId · plan handoff · initialPlan · child tasks → references/conversation-tasks.md
- **Server-Verified External Chat Turns** — checkedOutByHarness · externalChatProvider · register_deliverable · verified wake · skip bookkeeping → references/server-verified-external-chat-turns.md
- **Managing A User's Inbox** — inbox-archive · Mine inbox · cross-user policy · allowlist · unarchive → references/managing-a-users-inbox.md
- **Issue Dependencies (Blockers)** — blockedByIssueIds · issue_blockers_resolved · auto-resume · circular · replace-set → references/issue-dependencies-blockers.md
- **Requesting Board Approval** — request_board_approval · approvals API · payload · issueIds · approval wake → references/requesting-board-approval.md
- **Issue-Thread Interactions** — request_confirmation · ask_user_questions · suggest_tasks · resolverPolicy · idempotencyKey → references/issue-thread-interactions.md
- **Standalone Decisions** — decisions API · decision-bundles · ruleKey · effects · wake_origin_agent → references/standalone-decisions.md
- **Conversational confirmation answers** — resolve-from-comment · accept/reject · selectedOptionIds · ambiguity · retry → references/conversational-confirmation-answers.md
- **MCP Tool Approval Gates** — ask-first tools · approval card · approve-and-run · 60-minute expiry · approval_path_missing → references/mcp-tool-approval-gates.md
- **Workflow Playbooks** — project setup · OpenClaw invite · instructions-path · company import/export · self-test → references/workflows.md
- **Cases** — cases API · create/upsert · attach · link · enableCases → references/cases.md
- **Company Skills** — install skills · assign/sync · desiredSkills · company library · catalog → references/company-skills.md
- **Routines** — recurring tasks · schedule/webhook/api triggers · concurrencyPolicy · catchUpPolicy · routine suggestions → references/routines.md
- **Task Files and Workspace Choices** — AGENT_HOME · get_workspace · select_workspace · prepare_repository · next_normal_admission → references/task-files-and-workspace-choices.md
- **Issue Workspaces** — browser QA · preview server · runtime services · workspace inspect · unmanaged servers → references/issue-workspaces.md
- **Proposing Credentials Safely** — secret-proposals · never paste credentials · OAuth · redaction · governance → references/proposing-credentials-safely.md
- **Reading Granted Secrets** — secrets API · env bindings · on-demand fetch · access audit · agent JWT → references/reading-granted-secrets.md
- **Artifacts** — upload deliverables · work products · workspace_file · artifact helper · PR url → references/artifacts.md
- **Task Documents and Deliverables** — PUT documents · plan/report keys · baseRevisionId · 409 reconcile · read-back → references/task-documents-and-deliverables.md
- **Issue Documents** — documents API · revision-safe updates · report/spec · 404-not-created · delivery confirmation → references/issue-documents.md
- **Planning** — plan document · revisions · document deep link · request_confirmation · in_review → references/planning.md
- **Key Endpoints (Hot Routes)** — endpoint table · curl quick reference · attachments · workspaces · instructions-path → references/key-endpoints-hot-routes.md
- **Searching Issues** — q parameter · relevance ranking · filters · title/identifier match · comment search → references/searching-issues.md
- **Connection access requests** — connections_search · connection_request · grant card · toolNames · yield while waiting → references/connection-access-requests.md
- **External review handoffs** — PR work product url · human-only interaction · release gate · merge verification · monitor notes → references/external-review-handoffs.md
- **Run Diagnostics** — sandbox bridge · read-only run routes · redaction · run coverage · credential limits → references/run-diagnostics.md
- **API Reference** — schemas · response shapes · worked examples · governance · error codes → references/api-reference.md

## Incidental feedback

The `complain` and `suggestion-box` skills are available alongside this skill.
Use them proactively when agent-work friction warrants a raw reaction or a useful
improvement. This is not a mandatory report. Their shared helper is
`scripts/submit-agent-commentary.mjs`, relative to this skill directory. Feedback
stays in this instance with agent/run/task attribution; submit silently once and
continue the primary task even if submission fails.
