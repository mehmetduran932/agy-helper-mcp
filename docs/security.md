# Security and permission behavior

The helper runs the installed `agy` executable in headless mode. It sends prompts on stdin and writes a temporary session settings file. It does not read or modify the user's login settings.

Advisory and review tasks pass `permissions.deny` rules for `write_file(*)`, `command(*)`, and `mcp(*)`. When network is disabled, they also deny `read_url(*)` and `execute_url(*)`. The helper does not use `--mode plan`; that mode may write plan artifacts and ask for confirmation.

Write tasks use `--mode accept-edits` and `allowNonWorkspaceAccess: false`. This was verified to allow edits in the working directory and deny writes outside it, **except the OS temporary directory, where agy can still write**. This is not a hard filesystem sandbox. Per-file allowed and excluded paths are checked after a task using Git snapshots.

Shell commands are denied in headless mode unless a matching permission rule allows them. `AGY_HELPER_ALLOW_COMMANDS` supplies comma-separated session `permissions.allow` rules for write tasks only. The user's global `~/.gemini/antigravity-cli/settings.json` allow rules also apply and may grant commands independently; the helper never edits that file. Review the user's global rules before relying on command restrictions.

Only a `danger-full-access` task permitted by the operator's `AGY_HELPER_MAX_SANDBOX` ceiling passes `--dangerously-skip-permissions`. Read-only tasks cannot request that mode. The CLI has a `--sandbox` option for terminal restrictions, but this project does not claim guarantees for it.

agy exits 0 with a `SUCCESS` result even when actions were denied. The helper detects this: if there is an answer the task completes with a warning, otherwise it fails with `POLICY_VIOLATION`. Check `warnings` before trusting a result. All provider output stored or returned by the helper is redacted. Review and diff tools compute Git diffs in the helper and include up to 100,000 characters in the prompt, subject to redaction; the read-only agent cannot execute `git diff` itself.

Hooks, plugins and MCP servers from the user's own agy configuration are still loaded by headless runs (`mcp(*)` is denied only for read-only tasks). Whether read-only tasks can read files outside the workspace has not been verified. Prompts, diffs and files agy reads are sent to Google under the Antigravity terms.

**Network is not fully controllable.** agy's built-in `search_web` tool still works when network is disabled, including in read-only tasks: a `search_web(*)` deny rule had no effect (agy 1.6.3). Search queries can therefore carry prompt or repository content off the machine. Read-only denial was verified against `write_file`, `edit_file`, shell commands and a file write by a subagent; browser and notebook tools were not exercised.
