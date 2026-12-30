# Connection access requests

Use the run-scoped `connections_search` and `connection_request` tools for app
setup. If a saved connection is not enabled for this agent or its tools are Off,
call `connection_request` with its service identifier, saved `connectionId`, and
exact indexed `toolNames`. This creates an embedded human **Grant access** card;
do not substitute an `ask_user_questions` permission checklist or ask the human
to edit settings manually. Yield while waiting. Acceptance resumes the task with
agent-scoped access; writes still require approval. A declined card is not consent
and a connected gateway does not prove the underlying app is authorized.
