# agy-helper-mcp

An MCP server that lets Claude Code delegate development, review, and advisory work to Google's Antigravity CLI (`agy`) as an independent agent. It uses the installed CLI and its existing login.

## Install

Requires Node.js 22.13 or newer, Git, and `agy` 1.6.3 or newer. The helper also checks `%LOCALAPPDATA%\agy\bin\agy.exe` on Windows. Set `AGY_HELPER_AGY_PATH` to select a different executable.

Full guide: [docs/installation.md](docs/installation.md).

```sh
git clone https://github.com/mehmetduran932/agy-helper-mcp.git
cd agy-helper-mcp
npm install
npm run check
npm run build
claude mcp add --transport stdio --scope user agy-agent -- node /absolute/path/to/agy-helper-mcp/dist/index.js
```

The server registers as `agy-agent`; all tools use the `agy_` prefix. It stores task history in `~/.agy-helper-mcp` by default. Worktrees and branches have an `agy/` prefix.

## Operation

The only provider is `agy-cli`. Prompts are delivered as stream JSON on stdin, and the helper parses streamed results, tool calls, usage, denied actions, and conversation IDs. Sessions resume with `--conversation`. Structured review output uses a temporary JSON schema file.

**Note:** headless agy denies shell commands, so `agy_run_tests`, `testCommands` in the review loop and any build step only work after you allow them, e.g. `AGY_HELPER_ALLOW_COMMANDS="command(npm test),command(npm run build)"`. The helper tells the model which commands are allowed, because one denied call can end a run with no answer.

Advisory and review tasks use read-only session deny rules. Write tasks use `accept-edits` with workspace access limited by agy settings. See [security](docs/security.md) for the verified behavior and its limits. The helper computes diffs before asking agy to review them.

`agy_usage` reads official buckets from `agy usage --json`; if unavailable, including with API-key login, availability is `unknown`. `agy_list_models` reads `agy models`. Model IDs may already contain an effort suffix. The helper passes the selected ID unchanged with `--model` and an explicit `reasoningEffort`, if supplied, with `--effort`. Agy determines the effective combination; use a catalog ID matching the intended effort to avoid ambiguity.

## Configuration

See [configuration](docs/configuration.md) and [.env.example](.env.example). `AGY_HELPER_ALLOW_COMMANDS` accepts comma-separated agy permission rules for write tasks only. `AGY_HELPER_MAX_SANDBOX=danger-full-access` permits callers to request `--dangerously-skip-permissions`; the default ceiling is `workspace-write`. Optional HTTP uses loopback, requires a bearer token, and defaults to port 39218.

The project originated from codex-helper-mcp.

## Contributing and license

Fork and open a pull request; see [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in
[SECURITY.md](SECURITY.md). Released under the [MIT License](LICENSE).

This is an independent project. It is not affiliated with or endorsed by Google or Anthropic.
