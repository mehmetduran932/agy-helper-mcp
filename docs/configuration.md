# Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `AGY_HELPER_AGY_PATH` | PATH, then Windows local install | agy executable |
| `AGY_HELPER_DATA_DIR` | `~/.agy-helper-mcp` | SQLite, logs, worktrees |
| `AGY_HELPER_ALLOWED_ROOTS` | Any existing directory | Project path ceiling |
| `AGY_HELPER_MAX_SANDBOX` | `workspace-write` | Maximum sandbox mode |
| `AGY_HELPER_ALLOW_NETWORK` | `false` | Allow a task to request network access |
| `AGY_HELPER_ALLOW_COMMANDS` | empty | Comma-separated session command allow rules for write tasks |
| `AGY_HELPER_MAX_CONCURRENCY` | `2` | Maximum concurrent tasks |
| `AGY_HELPER_DEFAULT_TIMEOUT_MS` | `900000` | Default task timeout in milliseconds |
| `AGY_HELPER_MODEL` | agy default | Default model ID |
| `AGY_HELPER_REASONING_EFFORT` | agy default | Explicit CLI effort |
| `AGY_HELPER_HTTP_PORT` | `39218` with HTTP transport | Loopback HTTP port |
| `AGY_HELPER_HTTP_TOKEN` | unset | Required HTTP bearer token, at least 16 characters |
| `AGY_HELPER_TRANSPORT` | `stdio` | `stdio`, `http`, or `both` |

Category model overrides use `AGY_HELPER_ADVISORY_MODEL`, `AGY_HELPER_REVIEW_MODEL`, and `AGY_HELPER_DEV_MODEL` with matching `_REASONING_EFFORT` variables. Explicit `reasoningEffort` is passed as `--effort` even when the model ID contains an effort suffix. Agy resolves the combination; choose a matching catalog ID to avoid ambiguity. See [security](security.md) for permission limits.
