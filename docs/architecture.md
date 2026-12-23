# Architecture

The MCP tool layer validates inputs and resolves server policy. The task service builds prompts, persists tasks and sessions in SQLite, and queues runs through a scheduler. The scheduler enforces concurrency, dependencies, timeouts, and per-directory write locks. `agy-cli` is the only agent provider.

The provider writes temporary session settings and optional JSON schema files, starts agy headlessly, sends the prompt as one stream JSON user event on stdin, and parses `init`, `step_update`, and `result` events. Conversation IDs support resuming sessions. Tool calls, token usage, warnings, and denied actions are recorded through the task service. Git snapshots identify changed files; findings are checked against the current files.

Workspace services create isolated Git worktrees under the helper data directory, with `agy/` branch names. Review tools compute and redact diffs in the helper because read-only agy sessions cannot run commands.
