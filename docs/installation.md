# Installation

## Requirements

| Requirement | Version | Check |
| --- | --- | --- |
| Node.js | >= 22.13 | `node -v` |
| Git | >= 2.38 | `git --version` |
| Antigravity CLI | >= 1.6.3 | `agy --version` |
| Claude Code | current | `claude --version` |

Sign in once by running `agy` in a terminal. The helper uses that session; no API key is needed.

## Automatic install

```bash
git clone https://github.com/mehmetduran932/agy-helper-mcp.git
cd agy-helper-mcp
./scripts/install.sh        # Linux / macOS
./scripts/setup.ps1         # Windows PowerShell
```

Both install dependencies, build, and register the server as `agy-agent` (user scope). Use `--force` / `-Force` to
replace an existing registration.

## Manual install

```bash
npm install
npm run build
claude mcp add --transport stdio --scope user agy-agent -- node /absolute/path/to/agy-helper-mcp/dist/index.js
```

## Verify

```bash
./scripts/doctor.sh              # Linux / macOS / Git Bash
./scripts/setup.ps1 -Doctor      # Windows
claude mcp list
```

Then run `/mcp` inside Claude Code.

## Allow test and build commands

Headless `agy` denies shell commands unless a rule allows them:

```bash
claude mcp add --scope user --env "AGY_HELPER_ALLOW_COMMANDS=command(npm test),command(npm run build)" \
  --transport stdio agy-agent -- node /absolute/path/to/agy-helper-mcp/dist/index.js
```

Your global rules in `~/.gemini/antigravity-cli/settings.json` also apply. Read [security.md](security.md) first.

## Enable the skill (recommended)

Copy `skills/agy-collaboration` into `~/.claude/skills/` (`%USERPROFILE%\.claude\skills\` on Windows).

## Settings

Set `AGY_HELPER_AGY_PATH` if `agy` is neither on PATH nor in the default Windows location. All options:
[configuration.md](configuration.md). Optional HTTP transport needs `AGY_HELPER_HTTP_TOKEN` and listens on loopback,
port 39218.

## Update and uninstall

```bash
git pull && npm install && npm run build     # then restart Claude Code
./scripts/uninstall.sh                       # or ./scripts/setup.ps1 -Uninstall
```

Task history stays in `~/.agy-helper-mcp` unless you pass `--purge-data --yes` to `uninstall.sh`.

Problems: [troubleshooting.md](troubleshooting.md).
