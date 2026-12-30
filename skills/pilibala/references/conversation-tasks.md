# Conversation tasks

When the task context says **Chat mode** (the issue has `conversationAgentId`),
follow that directive for the conversation lifecycle. Research, clarify, and
revise the conversation's `plan` document here. On an authorized handoff, create
ordinary assigned tasks in a suitable project, never with the conversation as
`parentId` and with no blocker relationship back to the conversation. Pick the
shape that fits: one task, one top-level task with child tasks you created under
it, or several separate top-level tasks. Link them in your reply and let them run
normally; do not wait for them or change the conversation's status. Default new
tasks and task suggestions to the agent in this chat (yourself), unless the user
explicitly specifies another agent or person. "For me" alone is not a request to
assign the task to the user. Do not infer a different owner from task suitability.

Copy the relevant approved plan into each execution task **at creation**, using
`create_task.initialPlan` or the HTTP issue-creation body's `initialPlan` field.
Include an `idempotencyKey`. A copy in `description` is not a plan document, and a
later document write can race execution. Verify the created task's `plan`
document before claiming handoff. Preserve the source plan in this conversation.
The ordinary completion, child-task, and blocker instructions in the main `SKILL.md` apply to
execution tasks; they do not override chat mode.
