# Product features

Generated from the feature recipes. Edit the affected recipe, not this index.

## Getting started and access

- [Onboarding and first work](../feature-map/onboarding.md): An operator can start an instance, create a company, configure its first agent, and start in chat. Execution work begins after an accepted task proposal or an explicit task-creation request. Instance setup and company onboarding are separate steps.
- [Login, invitations, and access](../feature-map/access.md): People and agents enter the correct instance and company with the permissions granted to their identity. Login, membership, resource access, and CLI authorization have separate controls.
- [Companies and portability](../feature-map/companies.md): An operator can switch between companies, change their identity and settings, archive them, and preview an import or export. Each company remains a separate scope for work and agents.

## Tasks and conversations

- [Task creation and lifecycle](../feature-map/tasks.md): People create, assign, organize, discuss, and finish tasks. A task retains its owner, project, priority, history, and outputs as it moves through the work lifecycle.
- [Delegation, dependencies, and signoff](../feature-map/task-coordination.md): A larger task can coordinate child work, dependencies, reviewers, and execution controls while preserving a clear owner and a traceable completion decision.
- [Inbox, decisions, and search](../feature-map/inbox-search.md): People find work that needs their attention, distinguish unread activity from required decisions, archive handled items, and search across the company.
- [Agent conversations and project handoff](../feature-map/agent-chat.md): A person can hold a persistent conversation with an agent, return to its history, and hand useful work into a project or task. The gated conference-room chat is a separate conversation surface.
- [Questions and approvals](../feature-map/questions-and-approvals.md): People answer an agent's questions and decide requests without losing the task's history. A question, plan confirmation, governance approval, and app-tool review can look similar but have different authority and continuation rules. Each decision must stay attached to its original request and survive reload.
- [Steering and queued messages](../feature-map/steering.md): People can send follow-ups while an agent works, manage saved messages that have not been consumed, and choose when to steer or interrupt. Stopping a run and pausing a task are separate controls. The UI must preserve the message, explain why it is waiting, and only claim delivery after an authoritative acknowledgement.
- [Documents, attachments, and work products](../feature-map/documents-artifacts.md): People read and revise task documents, annotate specific content, open attached files, and inspect the outputs an agent hands back. The artifact library provides another route to the same work.

## Agents and reusable capabilities

- [Hiring, configuration, and organization](../feature-map/agents.md): Operators hire agents, configure their identity and instructions, assign reporting relationships, and manage their lifecycle. Built-in agents have their own setup and lifecycle constraints.
- [Runs, harnesses, and model accounts](../feature-map/runs-adapters.md): Operators choose an agent harness and model account, inspect execution history and transcripts, and distinguish a working configuration from a successful task result.
- [Skills and Skill Studio](../feature-map/skills.md): Operators discover or import skills, author and test them in Skill Studio, manage source versions, and decide which agents may use them.
- [Team packages and installation](../feature-map/teams.md): Operators can preview and install a team package with its agents and related resources. Catalog/package installation is available through the CLI/API; the repository also contains catalog UI components that are not a current top-level route.

## Projects and execution

- [Projects and repositories](../feature-map/projects.md): People group tasks into projects, attach goals and repositories, and configure the context and defaults used by project work.
- [Goals and work alignment](../feature-map/goals.md): People define company and lower-level goals and connect projects and tasks to the outcome they serve.
- [Workspaces, services, and files](../feature-map/workspaces.md): A project or task can use a managed workspace with inspectable files, Git state, services, and runtime controls. Operators can follow its lifecycle through provisioning, use, and closure.
- [Execution environments](../feature-map/execution-environments.md): Operators configure where agents execute, probe readiness, select an environment for work, and inspect remote provisioning or custom-image state when the installed provider supports it.
- [Recovery](../feature-map/recovery.md): People can see why a task stopped, who owns the next action, and whether a safe continuation is available. Recovery retains task context and ownership, honors pause and budget gates, and distinguishes confirmed failure from an uncertain external outcome. A retry acknowledgement alone is not proof that work resumed.

## Apps, channels, and extensions

- [Connection setup](../feature-map/connection-setup.md): People connect an app or account, choose who may use it, and recover incomplete setup from either Apps or a task that needs access. A saved draft, a completed provider login, a usable connection, and a resumed task are separate checkpoints. Chat channels additionally require an endpoint and linked sender identity.
- [Assistant connections (MCP)](../feature-map/assistant-connections.md): A person connects an external assistant to one Pilibala company, approves its requested access, uses company-scoped tools, and can revoke the personal connection. Browser consent, device login, and client execution have separate evidence requirements.
- [App access and action permissions](../feature-map/app-permissions.md): After connecting an app, an operator or authorized agent decides which agents may use it and whether each action is off, requires approval, or is allowed. Activity and action tests help verify the resulting access.
- [External chat and email](../feature-map/chat-channels.md): People can talk to an assigned agent through configured external channels, bind their identity, exchange files, and inspect delivery state. Each provider has a different identity, threading, and attachment contract.
- [Tool gateways and access profiles](../feature-map/gateways-profiles.md): Administrators expose selected tools through gateways and reusable access profiles, connect clients, manage tokens, and inspect gateway activity.
- [Secrets and proposals](../feature-map/secrets.md): Operators manage company secret references, users supply their own credentials where required, and reviewers decide proposed secret changes without exposing secret values in ordinary UI evidence.
- [Plugins](../feature-map/plugins.md): Operators install and configure plugins, inspect their status and errors, and use their contributed pages, tools, and managed resources within the plugin’s granted capabilities.

## Automation and structured work

- [Routines, schedules, and triggers](../feature-map/routines.md): Operators define repeatable work, configure its inputs and triggers, run it on demand or automatically, and inspect the execution history and resulting tasks.
- [Cases](../feature-map/cases.md): First-task kickoff may supply `initialDocuments`; these are ordinary task documents, saved before the assignee wakes. The read-only case page surfaces authorized primary/linked task documents and their revisions with their task origin. Historical case-owned documents remain readable; no document copies or editing controls are introduced. Native `create_case` requires kickoff and creates the first task before dispatch; missing kickoff creates nothing. Either `workflowId` or `workflow_document_text` becomes the task's ordinary Markdown `workflow` document. Agents read it on demand; its reference is prioritized in bounded context. Authoring guidance recommends both a Mermaid `stateDiagram-v2` map and prose explaining each transition's conditions, evidence, agent and wait/retry rules, without server transition parsing.
- [Status cards](../feature-map/status-cards.md): The status-card experiment turns a saved prompt/query into an inspectable summary of watched work, with refresh history, configuration, and archive/restore controls.

## Oversight and operation

- [Costs and budgets](../feature-map/budgets-costs.md): Operators inspect recorded spend and configure budget controls for the company, projects, and agents. Hard stops pause or prevent eligible work until the governing incident is resolved.
- [Dashboards and audit trails](../feature-map/activity.md): People inspect company health, recent activity, run history, and routine activity, then follow evidence back to the task or agent responsible.
- [Navigation, profile, and announcements](../feature-map/navigation-preferences.md): People organize their sidebar, move between company resources, maintain their profile, and dismiss product announcements with the correct persistence and identity scope.
- [Instance operations](../feature-map/instance-operations.md): An operator can install and run Pilibala, diagnose the instance, configure supported deployment settings, manage its service, and produce a recoverable database backup.
- [CLI/API and local worktrees](../feature-map/cli-operations.md): Operators and agents can work through explicit CLI/API context, manage domain resources, inspect runs, and create isolated local worktree instances for development.

## Contributor surfaces

- [Developer previews and diagnostic labs](../feature-map/developer-labs.md): Contributors can inspect design examples, interaction labs, and performance fixtures. These are development surfaces and do not count as production feature verification.
