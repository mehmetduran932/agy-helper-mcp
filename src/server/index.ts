import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SERVER_VERSION, systemTools } from '../tools/system/index.js';
import { registerTools, type ToolContext, type ToolDef } from '../tools/define.js';
import { buildKindTools } from '../tools/kind-tools.js';
import { gitTools } from '../tools/git/index.js';
import { sessionTools } from '../tools/sessions/index.js';
import { taskTools } from '../tools/tasks/index.js';

export const INSTRUCTIONS = `Antigravity helper: delegate work to Google's agy CLI as an independent agent.
- Roles: advisor (agy_ask, agy_plan, agy_architecture, agy_debug, agy_second_opinion, ...), reviewer (agy_review, agy_review_diff, agy_security_audit, agy_review_loop, ...), developer (agy_implement, agy_fix, agy_refactor, agy_generate_tests, agy_run_tests, ...).
- Advisory/review tools are read-only. Development tools need a Git repo and write only inside the project.
- Long work: pass async=true, then poll agy_task_status / agy_task_wait; large outputs are paged via agy_task_result. Manage tasks with agy_task_list / _logs / _cancel / _retry; run many with agy_batch / agy_parallel (agy_task_dependencies for ordering).
- Isolate risky or parallel edits in a Git worktree: agy_worktree_create, then agy_worktree_diff / _review / _status, then agy_worktree_merge or _cleanup (agy_conflict_check before merging). agy_changed_files shows what a task touched.
- Keep context across calls with agy_session_create / _resume / _info / _history / _close.
- Server state: agy_health, agy_auth_status, agy_capabilities, agy_config_get; models per category via agy_model_settings_get / _set (agy_list_models for valid values).
- Prefer Antigravity for routine, well-specified work (small fixes, boilerplate, tests, docs) so Claude's own usage goes to decisions, orchestration and verification; do work yourself only when it needs private conversation context.
- Before delegating sizeable work call agy_usage (workSize small|medium|large) and follow its availability; if Antigravity is blocked or low on quota, do the work yourself, and if a task ends RATE_LIMITED or unfinished, keep its partial changes and finish the rest yourself.
- Always verify Antigravity results (changedFiles, testResults, findings) before accepting them.
- Nothing is committed, merged or pushed automatically.`;

export function allTools(): ToolDef[] {
  return [...systemTools(), ...buildKindTools(), ...taskTools(), ...sessionTools(), ...gitTools()];
}

export function createMcpServer(ctx: ToolContext, extra: ToolDef[] = []): McpServer {
  const server = new McpServer(
    { name: 'agy-helper-mcp', version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );
  registerTools(server, ctx, [...allTools(), ...extra]);
  return server;
}
