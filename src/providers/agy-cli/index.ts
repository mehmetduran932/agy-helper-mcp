import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HelperError } from '../../utils/errors.js';
import { agyVersion, type AgyBinary } from '../agy-binary.js';
import { classifyFailure, ProviderError, type AgentProvider, type ProviderCapabilities, type ProviderProbe, type ProviderRunRequest, type ProviderRunResult, type ProviderUsage } from '../types.js';

type Obj = Record<string, unknown>;
const DENIAL = /permission check failed|permission denied for|denied permission|auto-denied/i;
const obj = (v: unknown): Obj => typeof v === 'object' && v !== null ? v as Obj : {};
const str = (v: unknown): string => typeof v === 'string' ? v : '';

export function settingsFor(req: ProviderRunRequest, allowCommands: string[]): Obj {
  const deny = req.sandbox === 'read-only' ? ['write_file(*)', 'command(*)', 'mcp(*)'] : [];
  // execute_url drives the browser, which can change things: never available to read-only work.
  if (!req.networkAccess) deny.push('read_url(*)', 'execute_url(*)');
  else if (req.sandbox === 'read-only') deny.push('execute_url(*)');
  return { allowNonWorkspaceAccess: false, permissions: { deny, allow: req.sandbox === 'read-only' ? [] : allowCommands } };
}

export function buildAgyArgs(req: ProviderRunRequest, settingsFile: string, schemaFile?: string): string[] {
  const args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--mode', 'accept-edits', '--settings', settingsFile, '--disable-slash-commands', '--print-timeout', `${Math.max(1, Math.ceil((req.timeoutMs ?? 900000) / 1000))}s`];
  if (req.sandbox === 'danger-full-access') args.push('--dangerously-skip-permissions');
  if (req.threadId) args.push('--conversation', req.threadId);
  if (req.model) args.push('--model', req.model);
  if (req.reasoningEffort) args.push('--effort', req.reasoningEffort);
  if (schemaFile) args.push('--json-schema', schemaFile);
  args.push('-p=');
  return args;
}

/**
 * In headless mode one denied tool call can end the whole turn with no answer, so the model is told
 * up front what it may run.
 */
export function commandNotice(req: ProviderRunRequest, allowCommands: string[]): string {
  if (req.sandbox === 'danger-full-access') return '';
  const allowed = req.sandbox === 'read-only' ? [] : allowCommands;
  const rule = allowed.length
    ? `The only permitted shell commands are those matching these rules, run exactly as written, without pipes or extra arguments: ${allowed.join(', ')}.`
    : 'Do not run any shell command.';
  return `[Execution limits] ${rule} Any other command is denied and can end your run with no answer. Explore with the file listing, search and read tools instead.\n\n`;
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-pid, 'SIGKILL');
  } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* process already exited */ } }
}

export class AgyCLIProvider implements AgentProvider {
  readonly id = 'agy-cli' as const;
  readonly experimental = false;
  constructor(private readonly bin: AgyBinary, private readonly allowCommands: string[] = []) {}
  capabilities(): ProviderCapabilities { return { id: this.id, experimental: false, streaming: true, resume: true, outputSchema: true, approvalPolicies: ['never'], networkControl: false, additionalDirs: false, cancellation: true }; }
  async probe(): Promise<ProviderProbe> {
    try { return { available: true, version: await agyVersion(this.bin), binary: this.bin.command }; }
    catch (err) { return { available: false, reason: String(err) }; }
  }
  validate(req: Pick<ProviderRunRequest, 'approval' | 'networkAccess' | 'additionalDirs' | 'outputSchema' | 'threadId'>): void {
    if (req.approval !== 'never') throw new HelperError('UNSUPPORTED_PARAMETER', 'agy headless mode supports only approvalPolicy "never".');
    if (req.additionalDirs?.length) throw new HelperError('UNSUPPORTED_PARAMETER', 'agy cannot grant additional writable directories.');
  }
  async run(req: ProviderRunRequest): Promise<ProviderRunResult> {
    this.validate(req);
    if (req.reasoningEffort && !['low', 'medium', 'high', 'xhigh', 'max'].includes(req.reasoningEffort))
      throw new HelperError('UNSUPPORTED_PARAMETER', `Unsupported agy effort: ${req.reasoningEffort}`);
    const dir = mkdtempSync(join(tmpdir(), 'agy-helper-'));
    try {
      const settingsFile = join(dir, 'settings.json');
      writeFileSync(settingsFile, JSON.stringify(settingsFor(req, this.allowCommands)));
      const schemaFile = req.outputSchema ? join(dir, 'schema.json') : undefined;
      if (schemaFile) writeFileSync(schemaFile, JSON.stringify(req.outputSchema));
      return await this.spawnRun(req, buildAgyArgs(req, settingsFile, schemaFile));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  private spawnRun(req: ProviderRunRequest, args: string[]): Promise<ProviderRunResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin.command, [...this.bin.prefixArgs, ...args], { cwd: req.cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
      let started = false, threadId = req.threadId, response = '', failure = '', stderr = '', buf = '', denied = false;
      let usage: ProviderUsage | undefined;
      const commands: ProviderRunResult['commands'] = [], reportedChanges: ProviderRunResult['reportedChanges'] = [];
      const onAbort = (): void => killTree(child.pid);
      if (req.signal.aborted) onAbort(); else req.signal.addEventListener('abort', onAbort, { once: true });
      const line = (s: string): void => {
        if (!s.trim()) return;
        let e: Obj;
        try { e = obj(JSON.parse(s)); } catch { req.onEvent({ type: 'warning', message: 'Unparseable agy output line' }); return; }
        started = true;
        if (e.event === 'init') { threadId = str(e.conversation_id); if (threadId) req.onEvent({ type: 'thread.started', threadId }); }
        if (e.event === 'step_update') {
          const u = obj(e.step_update), info = obj(u.tool_info), params = obj(info.parameters);
          if (u.step_type === 'agent_response' && u.text_delta) req.onEvent({ type: 'message', text: str(u.text_delta) });
          if (u.step_type === 'tool' && u.state === 'DONE') {
            if (u.tool_name === 'run_command') {
              const output = str(info.output), match = /Command exited with code (\d+)/.exec(output), exitCode = match ? Number(match[1]) : undefined;
              commands.push({ command: str(params.CommandLine), exitCode, status: 'completed' });
              req.onEvent({ type: 'command', command: str(params.CommandLine), status: 'completed', exitCode, output });
            }
            if (u.tool_name === 'write_file') { reportedChanges.push({ path: str(params.Path), kind: 'write' }); req.onEvent({ type: 'file_change', changes: [{ path: str(params.Path), kind: 'write' }], status: 'completed' }); }
          }
          if (u.state === 'ERROR') { const error = str(obj(info.error).message); if (DENIAL.test(error)) { denied = true; req.onEvent({ type: 'warning', message: 'agy action denied: ' + error.slice(0, 300) }); } }
        }
        if (e.event === 'result') {
          const r = obj(e.result);
          threadId = str(r.conversation_id) || threadId;
          response = str(r.response);
          if (r.structured_output !== undefined) response = JSON.stringify(r.structured_output);
          const v = obj(r.usage);
          usage = { input_tokens: Number(v.input_tokens) || 0, cached_input_tokens: Number(v.cache_read_tokens) || 0, output_tokens: Number(v.output_tokens) || 0, reasoning_output_tokens: Number(v.thinking_tokens) || 0 };
          req.onEvent({ type: 'usage', usage });
          if (Array.isArray(r.denied_actions) && r.denied_actions.length) { denied = true; req.onEvent({ type: 'warning', message: `${r.denied_actions.length} agy action(s) denied` }); }
          if (r.status !== 'SUCCESS') failure = str(r.error) || str(r.finished_reason) || 'agy run failed';
          if (r.finished_reason === 'print_timeout') failure = 'print_timeout';
        }
      };
      // Decode as a stream: a multi-byte character may be split across chunks.
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (c: string) => { buf += c; let i: number; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } });
      child.stderr.on('data', (c: string) => { stderr = (stderr + c).slice(-65536); });
      child.on('error', (err) => reject(new ProviderError('PROVIDER_UNAVAILABLE', `Cannot spawn agy: ${err.message}`, { started: false })));
      child.on('close', (code) => {
        req.signal.removeEventListener('abort', onAbort);
        if (buf.trim()) line(buf);
        if (req.signal.aborted) return reject(new ProviderError('CANCELLED', 'Run aborted', { started, threadId }));
        if (DENIAL.test(stderr)) denied = true;
        // A denial alone does not throw away an answer (a reviewer trying one shell command is normal);
        // with nothing to show for the run it is a failure.
        const warnings = denied ? ['agy denied one or more actions; the result may be incomplete. See task events.'] : [];
        if (denied && !response.trim() && !failure)
          return reject(new ProviderError('POLICY_VIOLATION', 'agy denied actions and returned no response', { started, threadId }));
        const problem = failure || (code !== 0 ? stderr.trim().slice(-2000) || `agy exited with code ${code}` : '');
        if (problem) { const c = classifyFailure(problem); return reject(new ProviderError(problem === 'print_timeout' ? 'TIMEOUT' : c.code, problem, { started, threadId, retryable: c.retryable })); }
        resolve({ threadId, finalResponse: response, usage, commands, reportedChanges, warnings });
      });
      child.stdin.on('error', () => undefined);
      child.stdin.end(JSON.stringify({ event: 'user', message: { content: commandNotice(req, this.allowCommands) + req.prompt } }) + '\n');
    });
  }
}
