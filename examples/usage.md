# Usage examples (what to ask Claude Code)

- "Ask Antigravity for a second opinion on the caching approach in `src/cache` before I implement it."
  -> `agy_second_opinion`
- "Have Antigravity review my current changes against main and tell me which findings are verified."
  -> `agy_review_diff { base: "main" }`
- "This test fails intermittently and I'm stuck. Delegate debugging to Antigravity, read-only."
  -> `agy_debug`
- "Let Antigravity implement the REST endpoints while I do the UI. Keep it in its own worktree."
  -> `agy_implement { worktreeMode: "isolated", async: true }`, then `agy_worktree_diff` / `agy_conflict_check` / `agy_worktree_merge`
- "Implement this feature with Antigravity, run the tests, and have another Antigravity session review it until clean (max 3 rounds)."
  -> `agy_review_loop`
- "How much Antigravity usage have we consumed?" -> `agy_usage`

Start the HTTP transport instead of stdio:

```bash
AGY_HELPER_TRANSPORT=http AGY_HELPER_HTTP_PORT=39218 \
AGY_HELPER_HTTP_TOKEN="$(openssl rand -hex 24)" node dist/index.js
```
