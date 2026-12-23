# AGENTS.md - agy-helper-mcp

This TypeScript MCP server lets Claude Code use Google's Antigravity CLI (`agy`) as an independent agent. Node.js 22.13 or newer is required.

## Commands

- `npm install` installs dependencies.
- `npm run check` runs typecheck, lint, and mock tests; it should pass before finishing.
- `npm run build` compiles to `dist/`.
- `npm run docs` generates tool documentation.
- `npm run test:real` is opt-in and must not run during normal checks.

## Layout

`src/providers/agy-cli` is the sole provider. `src/config` loads environment settings. `src/security` handles policy, paths, and redaction. `src/scheduler` coordinates tasks. `src/orchestration` builds prompts and verifies results. `src/workspace` and `src/git` handle worktrees and diffs. `src/database` stores task state. `src/tools` defines MCP tools; `src/server` wires transports.

## Rules

- Strict TypeScript; no `any` or `console.*`. Stdout carries only MCP frames.
- Spawn child processes without a shell. Resolve and check client paths before use.
- Redact stored and returned content.
- Never run user Git state-destroying commands or silently overwrite uncommitted work.
- Add a test for each behavior change. Report only tests that actually ran.
