# AGENTS.md

Guidance for human and AI contributors working in this repository.

This codebase is yours: what it's for and how it's built are your call, and you'll keep building on it.
The invariants and rules below record what has been decided so far. If you think one of them is wrong, say so and propose the change; do not work around it.

## 1. Purpose

Pilibala is a control plane for AI-agent companies.
The current implementation target is V1 and is defined in `doc/SPEC-implementation.md`.
The code and its tests are the source of truth for current behavior.
The focused docs under `doc/` are background. They can be out of date, so do not treat them as requirements when they disagree with the code or with the task.

## 2. Read This First

Read the doc that matches your change before you start:

| Your change touches | Read |
| --- | --- |
| Product behavior or scope | `doc/GOAL.md`, `doc/PRODUCT.md` |
| Setup, commands, testing, worktrees | `doc/DEVELOPING.md` |
| Schema, migrations, DB clients | `doc/DATABASE.md` |
| An Apps catalog connection | `doc/connections/CONNECTOR-PLAYBOOK.md` (the canonical connection authoring runbook) |
| Anything under `ui/` | `DESIGN.md` |

### Code search tooling

Use `rg` (ripgrep) directly for content searches, with explicit flags and globs,
instead of `grep`/`find` pipelines or wrapper tools that hide the invocation.
For structural questions (where a symbol is defined, who calls it, how modules
relate), query this repo's incremental code graph first when this machine has
one: `codegraph query` / `codegraph explore` (index: `.codegraph/`) and
`graphify` (index: `graphify-out/`, incremental refresh with `graphify update .`).
Fall back to `rg` when the graph has no answer or the CLIs are absent.

### Scoped repository rules

`rules/*.mdc` holds the architecture rules that reviewers apply to a pull
request. Each file starts with a short header: `description` is a one-sentence
summary of the rule, `globs` lists the files it covers, and `alwaysApply: true`
means it covers the whole repository.

For `server/src/services/chat-channels.ts` and everything under
`server/src/services/chat-channels/`, read
[`rules/chat-channel-platform-boundaries.mdc`](rules/chat-channel-platform-boundaries.mdc).
For `server/src/services/heartbeat.ts`, `server/src/services/heartbeat/`,
heartbeat-prefixed sibling services, and heartbeat regression tests, read
[`rules/heartbeat-execution-boundaries.mdc`](rules/heartbeat-execution-boundaries.mdc).
For ACPX provider profiles, their release attestations and pins, the provider-pack
contract registry, and ACPX driver and provider code under
`packages/pilibala-runner/`, read
[`rules/acpx-profile-identity.mdc`](rules/acpx-profile-identity.mdc).
For native runtime, recovery, session preparation, runner, ACPX engine, and
provider-pack or sandbox image code that persists or resumes run state, and for
the native run, checkpoint, and session schema in `packages/db`, read
[`rules/upgrade-safe-run-state.mdc`](rules/upgrade-safe-run-state.mdc).
For `skills/**/SKILL.md` (runtime skills delivered to agents), keep the main
file a lean contract: frontmatter plus the always-needed behavior contract
inline, and each self-contained topic verbatim in `references/<topic>.md` with a
one-line map entry left in its place — topic title, five core subject keywords,
and the full-text path. Keywords are the routing surface: agents grep the
materialized skill copy to find the right file, so choose entity names, file
names, and verbs. Do not keep growing the main file: new material lands in
`references/` and gets a map entry, and cross-references inside moved sections
are repointed for their new depth (`references/x.md` → `x.md`,
`scripts/` → `../scripts/`). Existing example: `skills/pilibala/SKILL.md`.
You do not need to read the rule bodies before every change. List the headers to
see which rules exist and what each one asks for:

```sh
rg '^(description|globs|alwaysApply):' rules/*.mdc
```

Write the change so that it satisfies the descriptions of the rules that cover
your files. Read the full body of a rule only in these cases:

- You are making a design decision in the area the rule covers, such as adding a
  module, a background worker, or persisted state.
- The description does not tell you whether your change complies.
- A reviewer cites the rule.

These rules supplement this file and any applicable nested `AGENTS.md`
instructions. See [`rules/README.md`](rules/README.md) for rule authoring and
Greptile setup.

## 3. Repo Map

- `server/`: Express REST API and orchestration services
- `ui/`: React + Vite board UI
- `packages/db/`: Drizzle schema, migrations, DB clients
- `packages/shared/`: shared types, constants, validators, API path constants
- `packages/adapters/`: agent adapter implementations (Claude, Codex, Cursor, etc.)
- `packages/adapter-utils/`: shared adapter utilities
- `packages/plugins/`: plugin system packages
- `packages/skills-catalog/`: app-shipped skills catalog (`@pilibalaai/skills-catalog`)
- `packages/teams-catalog/`: app-shipped teams catalog (`@pilibalaai/teams-catalog`)
- `cli/`: `pilibalaai` CLI package (published bin, agent-facing commands)
- `skills/`: Pilibala runtime/operational skills (not part of the app catalog)
- `doc/`: operational and product docs
- `doc/plans/`: dated repo plan docs, named `YYYY-MM-DD-slug.md`. A plan for a Pilibala issue goes in the issue's `plan` document instead.
- `rules/`: scoped repository rules (see section 2)

## 4. Dev Setup

```sh
node scripts/agent-preflight.mjs   # prepare a new or updated worktree
pnpm dev                           # API and UI at http://localhost:3100
```

Leave `DATABASE_URL` unset to use the embedded database. See "Agent worktree
preflight", "Start Dev", "Quick Health Checks", and "Database in Dev" in
`doc/DEVELOPING.md`.

### Agent runtimes are deployment-owned

Provider runtimes (Hermes, pi, OpenCode, Codex, Claude, and the other local
adapters) belong to the deployed environment, not to a task workspace. Native
runs in isolated workspaces and git worktrees reuse it through inherited
`PATH` plus the runner's vendored CLI dependencies — for example
`resolveCodexCommand` (`packages/pilibala-runner/src/drivers/codex/codex-command.ts`)
prefers the vendored `@openai/codex` package, then the host binary, and never
installs anything. `doc/INSTALLING.md` ("Node runtime used by background
services") owns the service-side runtime contract.

- Do not install a Node runtime, pnpm, or a provider CLI package into a task
  workspace to repair a missing tool. Report the gap instead; runtime
  provisioning belongs to the deployment.
- Only remote sandbox runs provision their own runtime: when the sandbox image
  lacks Node ≥ 24.11, `packages/adapter-utils/src/sandbox-install-command.ts`
  downloads a portable Node into the VM home and installs the adapter CLI
  there. That bootstrap stays inside the sandbox; it is not a pattern for
  native runs.
- Soft/hard-linking deployed runtimes into a workspace is neither required nor
  implemented: `PATH` inheritance and vendored dependencies are the reuse
  mechanism.

## 5. Core Engineering Rules

1. **Keep changes company-scoped.**
   Every domain entity should be scoped to a company and company boundaries must be enforced in routes/services. The few instance-wide exceptions are listed in [`rules/company-scope-exceptions.mdc`](rules/company-scope-exceptions.mdc). Do not add another without adding it to that list.

2. **Keep contracts synchronized.**
   If you change schema/API behavior, update all impacted layers:
   - `packages/db` schema and exports
   - `packages/shared` types/constants/validators
   - `server` routes/services
   - `ui` API clients and pages

3. **Preserve control-plane invariants.**
   - Single-assignee task model
   - Atomic issue checkout semantics
   - Approval gates for governed actions
   - Budget hard-stop auto-pause behavior
   - Activity logging for mutating actions

4. **Keep behavior with its owning module.**
   Provider protocols, payload parsing, and feature-specific sequencing belong to the module that owns them. Shared code uses narrow, normalized contracts. Explain any substantive change outside the owning module. See [`rules/module-boundaries.mdc`](rules/module-boundaries.mdc).

5. **Keep deployment policy out of Core.**
   Do not hardcode Cloud allowlists, provider choices, or deployment-specific
   defaults here. Core provides generic, documented configuration mechanisms;
   the deployment repository supplies and owns its policy. Changing a Cloud
   policy must not require a Core code change. See
   [harness availability](doc/harness-availability.md) for an example contract.

6. **Keep repo plan docs dated and centralized.**
   When you are creating a plan file in the repository itself, new plan documents belong in `doc/plans/` and should use `YYYY-MM-DD-slug.md` filenames. This does not replace Pilibala issue planning: if a Pilibala issue asks for a plan, update the issue `plan` document per the `pilibala` skill instead of creating a repo markdown file.

7. **Attach inspectable generated artifacts.**
   When your task produces a user-inspectable deliverable file, follow the Pilibala skill's "Generated Artifacts and Work Products" workflow before final disposition. In this repo, prefer the self-contained skill helper at `skills/pilibala/scripts/pilibala-upload-artifact.sh` so the file is available through the Pilibala API, create/update an artifact work product when the file is the deliverable, link the uploaded artifact in the final issue comment, and then set status. Do not rely on local filesystem paths as the only access path. If an important file intentionally remains workspace-only, create/update a work product with `metadata.resourceRef.kind: "workspace_file"` and a workspace-relative path, then name that work product and path in the final comment. Treat browse/search as a fallback for recovering workspace files, not the preferred deliverable path. See `doc/AGENT-ARTIFACTS.md` for details and `.mp4`/`.webm` examples.

8. **Name the three data paths correctly.**
   This repo has three separate data paths. Do not confuse them. Match a change to a path by its file path, not by the word "observability" or "telemetry" alone.

- **Telemetry** is the Pilibala first-party event system. It is opt-out and it sends data to a Pilibala endpoint by default. Its paths are:
  - `packages/shared/src/telemetry/`
  - the generated contract `packages/shared/src/telemetry/generated/pilibala-telemetry.ts`
  - each caller of `packages/shared/src/telemetry/events.ts` or `packages/shared/src/telemetry/client.ts`
- **Observability** is the OpenTelemetry trace path. An operator must set an OTLP endpoint. Until an operator sets the endpoint, the tracer is a no-operation. Its paths are:
  - `server/src/instrumentation.ts`
  - `doc/observability.md`
  - `packages/adapter-utils/src/duplex-observability.ts`
  - `server/src/services/duplex-observability-recorder.ts`
  - the span attributes in `packages/adapter-utils/src/acpx-engine/startup-timing.ts`
- **The run log** holds rows in the local `heartbeat_run_events` table. The data stays in the instance database. Its paths are:
  - `doc/run-log-events.md`
  - `packages/db/src/schema/heartbeat_run_events.ts`
  - the append path `appendRunEvent` in `server/src/services/heartbeat.ts`

Apply a review level that matches the path:

- **Telemetry change (strict review).** The author updates the generated contract first. The author updates `packages/shared/src/telemetry/README.md` in the same pull request. The author requests a privacy review. Reason: a Telemetry event goes to a Pilibala endpoint by default, so a mistake sends data immediately.
- **Observability change (lighter review).** The operator endpoint gate stays in place. The no-operation behaviour stays when no endpoint is set. A privacy review is not necessary while the change stays inside the closed span-attribute allowlist.
- **Run-log change (no extra review).** A run-log change needs neither review level above, because the data stays in the instance database.

**Exclusion.** The word "observability" in a file such as `server/src/services/recovery-observability.ts` names a different concept. Apply this rule by path, not by word match.

## 6. Database Changes

Follow "Schema change workflow" in `doc/DATABASE.md`: edit
`packages/db/src/schema/*.ts`, export new tables from
`packages/db/src/schema/index.ts`, run `pnpm db:generate` (it compiles
`packages/db` first, because `drizzle.config.ts` reads `dist/schema/*.js`), then
typecheck.

## 7. Verification Before Hand-off

### Execution rules (read before running any command)

These rules exist because breaking them has cost whole runs 10–40 minutes
(AMB-577). They apply to every agent, local or remote.

- **Prepare a worktree only with `node scripts/agent-preflight.mjs`.** Never run
  `pnpm install` (and never `pnpm install --force`), the Runner build, or
  `build:rust` by hand in a task worktree. Preflight skips unchanged steps and
  reuses Runner builds, debug binaries and crates from
  `~/.cache/pilibala/agent-build`. Do not share `CARGO_TARGET_DIR` between
  worktrees. See "Agent worktree preflight" in `doc/DEVELOPING.md`.
- **Pass explicit test files to Vitest.** Vitest treats each positional argument
  as a substring filter, so a directory or prefix such as
  `src/__tests__/heartbeat` matches hundreds of files. List the exact
  `*.test.ts` files, or use `pnpm verify`.
- **Run Vitest through `node scripts/agent-test.mjs <file.test.ts> ...`.** It rejects directories and prefixes, switches to Node 24, logs to `/tmp/agent-test-<ts>.log`, stops after 540 s (`--timeout` up to 570) and prints the exit code and last 50 lines.
- **Keep command output inspectable.** For any command that may print more than a
  screen or run longer than a minute, redirect to a log file
  (`> /tmp/<task>-<step>.log 2>&1; echo exit=$?`) and then read its tail. Do not
  pipe test, build or typecheck output through `grep`/`head` in a way that can
  hide the failure summary.
- **Never rerun a timed-out command unchanged.** Read its log, then narrow the
  scope (fewer files, one package) or raise the timeout once with a reason.
- **Do not `sleep` to wait for a restart or deploy.** Poll a readiness check
  (for example `/api/health`) with a bounded loop.
- **Remote (SSH) runs copy the workspace.** The remote run directory is a copy
  that is uploaded before and downloaded after every run. Do not create large
  generated trees (`node_modules`, `target/`, `dist/`, caches) inside it, and run
  heavy tests and builds where the host instructions say to run them.

### Default verification path

Run the smallest check that proves the change. The default local and agent path is:

```sh
pnpm verify
```

This selects affected Vitest files with the same conservative dependency policy
as CI. It includes committed, staged, unstaged, and untracked changes against the
merge base with local `origin/master` (or `master`), and it reuses passing checks
whose inputs are unchanged. Use `--base <ref>` for another base, `--explain` to
inspect the selection, and `--no-cache` for fresh execution. See "Incremental
local verification" in `doc/DEVELOPING.md` for how reuse and invalidation work.

Follow these rules:

- **Exit 2 means the change needs broader verification.** Run focused checks and
  let required CI supply that coverage, or explicitly use `pnpm verify --full`
  for the full local Vitest suite. Do not automatically follow exit 2 with a full
  local run.
- **Do not default to repo-wide checks.** Do not run repo-wide typecheck, build,
  or test on every heartbeat when a narrower check is enough to prove the change.
  Use the broad checks below only when they resolve an actual remaining gap, such
  as a local platform fault or explicit full-suite qualification.
- **Browser suites stay opt-in.** Run `pnpm test:e2e` and
  `pnpm test:release-smoke` only when your change touches them or when you are
  explicitly verifying CI/release flows.
- **CI covers the final revision.** For a PR-ready handoff, run the relevant local
  checks and require the applicable CI typecheck, build, and test checks to pass
  for the final tested revision. Record their scope, revision, environment, and
  result links. Fresh CI can supply broad coverage; do not duplicate a full local
  run merely to prepare a PR, resume a chat, or repeat unchanged passing
  verification. A selected local pass does not replace required CI, release
  qualification, browser acceptance, or a local/platform-specific regression.
- **Evidence expires.** After edits or a rebase, rerun affected checks and
  invalidate evidence whose inputs or required coverage changed. Failed or
  interrupted attempts are never passes.
- **Report gaps.** If anything cannot be run, explicitly report what was not run
  and why.
- **Attach deliverables.** When you work a Pilibala issue and produce a file for
  the user to inspect, attach it as the `pilibala` skill and
  `doc/AGENT-ARTIFACTS.md` describe. A local filesystem path is not enough.

Broad local checks:

```sh
pnpm -r typecheck
pnpm test:run
pnpm build
```

`pnpm test` and `pnpm test:run` run the full suite. If memory is limited, use
`node scripts/typecheck-low-memory.mjs` instead of `pnpm -r typecheck`. See
"Typecheck memory" in `doc/test-infrastructure.md`.

### Maps and Storybook

The [feature map](maps/feature-map/README.md) and the sibling
[agent access map](maps/agent-access-map/README.md) are optional references for
user entry points, agent entry points, permission boundaries, verification
recipes, and coverage gaps. They record coverage scope, not proof that a live
journey passed. Routine fixes, polish, refactors, and test changes do not require
map updates. When you do edit a map, follow
[the feature-map scope rule](rules/feature-map-scope.mdc) and
[the map contract](maps/README.md), then run `node scripts/check-maps.mjs`.

After story or recipe changes, update the affected source annotations or recipe
and run `node scripts/storybook-catalog.mjs`. Indexes are generated and ignored;
never commit them. See the [Storybook feature catalog](maps/storybook-map/README.md)
for the full workflow. Use `maintain-storybook` for story/fixture drift and
`review-storybook` for browser evidence; keep the feature-map skills independent
of this catalog. Never commit aggregate catalogs, refresh review fingerprints, or
append a shared review journal; keep review evidence in the PR or issue.
Structural checks are not production acceptance.

## 8. API and Auth

Every route under `server/src/routes/` that reads or writes company data checks
company access and actor permissions, logs mutations to the activity log, and
returns consistent HTTP errors. See [`rules/api-route-expectations.mdc`](rules/api-route-expectations.mdc).

## 9. UI Expectations

- Keep routes and nav aligned with available API surface
- Use company selection context for company-scoped pages
- Surface failures clearly; do not silently ignore API errors
- Follow `DESIGN.md` for every UI design decision, including the token-only rule and form footers.

## 10. Fixing a Bug

When you are asked to fix a bug, attempt to use test-driven development and prove the fix red-green:

1. Reproduce the error yourself.
2. Write a test that fails because of the bug.
3. Write the fix.
4. Run the test and confirm that it passes.
5. Verify that the fix worked: repeat the reproduction from step 1 and confirm that the error is gone.

## 11. Pull Requests

Fill in every section of [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md), however you create the pull request. Do not write an ad-hoc body. See "PR Requirements" in `CONTRIBUTING.md` for the details and thinking-path examples.

## 12. Definition of Done

A change is done when all are true:

1. Behavior matches what the task asked for and preserves the invariants in section 5
2. Relevant local verification and required CI typecheck, test, and build checks pass for the final revision, with any acceptance or platform-specific gaps resolved (section 7)
3. Contracts are synced across db/shared/server/ui
4. Docs updated when behavior or commands change. `doc/DEVELOPING.md` holds setup, commands, and everyday workflow only, and `doc/DATABASE.md` holds database setup and the rules for every schema change. Put a note about how a subsystem behaves in that subsystem's doc (see "More documentation" in `doc/DEVELOPING.md`), or leave it in the PR description when the code and tests already say it.
5. PR description follows the [PR template](.github/PULL_REQUEST_TEMPLATE.md) with all sections filled in (including Model Used)

## Design system

`DESIGN.md` at the repo root is the source of truth for UI design decisions. The token-only rule applies to all `ui/` changes: every color, spacing, radius, type, shadow, and motion value in `ui/src/components/**` and `ui/src/pages/**` comes from the token layer in `ui/src/index.css` — no hex, raw px, arbitrary Tailwind bracket values, or raw `font-size`/`fontSize` declarations in components, outside the documented allowlist in `ui/src/index.css`. Run `pnpm check:token-gates` (`scripts/check-token-gates.mjs`) before committing UI changes — it fails on any violation not covered by that allowlist.

## Git Branch & Deployment Policy (this fork)

This repository is the Nibilu fork of Pilibala. The patch mainline is the
`clip_fork` branch (pushed to `origin/clip_fork`). These rules are binding for
every human and agent working in any checkout or worktree of this repository.

- **Mainline**: all verified work lands on `clip_fork`. A task is not done
  while its commits live only on a side branch.
- **`master` is read-only**: it mirrors `upstream/master`. Never commit to it.
- **Task/feature work** happens on a branch cut from `clip_fork` — one branch
  per task, named after the task (`AMB-<n>-<slug>`) or topic
  (`feature/<topic>`), preferably in a dedicated `git worktree` (Pilibala
  manages task worktrees under `.pilibala/worktrees/`). Never switch the
  branch of a checkout that hosts someone else's in-flight work; use your own
  worktree instead.
- **Definition of done for a branch**: targeted tests/build green → merge back
  into `clip_fork` (themed commit or merge) → `git push origin clip_fork`.
  Then remove the task branch and its worktree if fully merged (verify with
  `git branch --merged clip_fork`; never remove a worktree with uncommitted
  changes).
- **`/home/amber/pilibala-production` is a deploy-only checkout** (detached
  HEAD). Never commit in it. Deployment to dev or production is a separate,
  explicitly authorized step performed from `clip_fork` (build first, then
  restart services).
- **Emergency deploy lines** (a branch pushed to an ad-hoc remote to ship a
  fix fast) are exceptional. Once their content is merged back into
  `clip_fork` and accepted, delete the branch and any leftover
  remote-tracking ref (`git branch -rd <name>`) — do not keep parallel
  long-lived lines.
- **Task authoring**: when writing Pilibala issue descriptions or prompts
  that involve repo changes, state this policy (or link to it) so the
  executing agent inherits the contract.

