import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HelperError } from '../../utils/errors.js';
import { agyVersion, type AgyBinary } from '../agy-binary.js';
import {
  classifyFailure,
  ProviderError,
  type AgentProvider,
  type ProviderCapabilities,
  type ProviderProbe,
  type ProviderRunRequest,
  type ProviderRunResult,
  type ProviderUsage,
} from '../types.js';

type Obj = Record<string, unknown>;
const DENIAL = /permission check failed|permission denied for|denied permission|auto-denied/i;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

interface RunState {
  started: boolean;
  threadId: string | undefined;
  response: string;
  failure: string;
  denied: boolean;
  usage: ProviderUsage | undefined;
  commands: ProviderRunResult['commands'];
  reportedChanges: ProviderRunResult['reportedChanges'];
}

function handleStepUpdate(event: Obj, req: ProviderRunRequest, state: RunState): void {
  const update = obj(event.step_update);
  const info = obj(update.tool_info);
  const params = obj(info.parameters);
  if (update.step_type === 'agent_response' && update.text_delta)
    req.onEvent({ type: 'message', text: str(update.text_delta) });
  if (update.step_type === 'tool' && update.state === 'DONE') {
    if (update.tool_name === 'run_command') {
      const output = str(info.output);
      const match = /Command exited with code (\d+)/.exec(output);
      const exitCode = match ? Number(match[1]) : undefined;
      state.commands.push({ command: str(params.CommandLine), exitCode, status: 'completed' });
      req.onEvent({
        type: 'command',
        command: str(params.CommandLine),
        status: 'completed',
        exitCode,
        output,
      });
    }
    if (update.tool_name === 'write_file') {
      state.reportedChanges.push({ path: str(params.Path), kind: 'write' });
      req.onEvent({
        type: 'file_change',
        changes: [{ path: str(params.Path), kind: 'write' }],
        status: 'completed',
      });
    }
  }
  if (update.state === 'ERROR') {
    const error = str(obj(info.error).message);
    if (DENIAL.test(error)) {
      state.denied = true;
      req.onEvent({ type: 'warning', message: 'agy action denied: ' + error.slice(0, 300) });
    }
  }
}

function handleResult(event: Obj, req: ProviderRunRequest, state: RunState): void {
  const result = obj(event.result);
  state.threadId = str(result.conversation_id) || state.threadId;
  state.response = str(result.response);
  if (result.structured_output !== undefined) state.response = JSON.stringify(result.structured_output);
  const usage = obj(result.usage);
  state.usage = {
    input_tokens: Number(usage.input_tokens) || 0,
    cached_input_tokens: Number(usage.cache_read_tokens) || 0,
    output_tokens: Number(usage.output_tokens) || 0,
    reasoning_output_tokens: Number(usage.thinking_tokens) || 0,
  };
  req.onEvent({ type: 'usage', usage: state.usage });
  if (Array.isArray(result.denied_actions) && result.denied_actions.length) {
    state.denied = true;
    req.onEvent({ type: 'warning', message: `${result.denied_actions.length} agy action(s) denied` });
  }
  if (result.status !== 'SUCCESS')
    state.failure = str(result.error) || str(result.finished_reason) || 'agy run failed';
  if (result.finished_reason === 'print_timeout') state.failure = 'print_timeout';
}

function handleLine(line: string, req: ProviderRunRequest, state: RunState): void {
  if (!line.trim()) return;
  let event: Obj;
  try {
    event = obj(JSON.parse(line));
  } catch {
    req.onEvent({ type: 'warning', message: 'Unparseable agy output line' });
    return;
  }
  state.started = true;
  if (event.event === 'init') {
    state.threadId = str(event.conversation_id);
    if (state.threadId) req.onEvent({ type: 'thread.started', threadId: state.threadId });
  }
  if (event.event === 'step_update') handleStepUpdate(event, req, state);
  if (event.event === 'result') handleResult(event, req, state);
}

export function settingsFor(req: ProviderRunRequest, allowCommands: string[]): Obj {
  const deny = req.sandbox === 'read-only' ? ['write_file(*)', 'command(*)', 'mcp(*)'] : [];
  // execute_url drives the browser, which can change things: never available to read-only work.
  if (!req.networkAccess) deny.push('read_url(*)', 'execute_url(*)');
  else if (req.sandbox === 'read-only') deny.push('execute_url(*)');
  return {
    allowNonWorkspaceAccess: false,
    permissions: { deny, allow: req.sandbox === 'read-only' ? [] : allowCommands },
  };
}

export function buildAgyArgs(req: ProviderRunRequest, settingsFile: string, schemaFile?: string): string[] {
  const args = [
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--mode',
    'accept-edits',
    '--settings',
    settingsFile,
    '--disable-slash-commands',
    '--print-timeout',
    `${Math.max(1, Math.ceil((req.timeoutMs ?? 900000) / 1000))}s`,
  ];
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
    if (process.platform === 'win32')
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* process already exited */
    }
  }
}

export class AgyCLIProvider implements AgentProvider {
  readonly id = 'agy-cli' as const;
  readonly experimental = false;
  constructor(
    private readonly bin: AgyBinary,
    private readonly allowCommands: string[] = [],
  ) {}
  capabilities(): ProviderCapabilities {
    return {
      id: this.id,
      experimental: false,
      streaming: true,
      resume: true,
      outputSchema: true,
      approvalPolicies: ['never'],
      networkControl: false,
      additionalDirs: false,
      cancellation: true,
    };
  }
  async probe(): Promise<ProviderProbe> {
    try {
      return { available: true, version: await agyVersion(this.bin), binary: this.bin.command };
    } catch (err) {
      return { available: false, reason: String(err) };
    }
  }
  validate(
    req: Pick<
      ProviderRunRequest,
      'approval' | 'networkAccess' | 'additionalDirs' | 'outputSchema' | 'threadId'
    >,
  ): void {
    if (req.approval !== 'never')
      throw new HelperError(
        'UNSUPPORTED_PARAMETER',
        'agy headless mode supports only approvalPolicy "never".',
      );
    if (req.additionalDirs?.length)
      throw new HelperError('UNSUPPORTED_PARAMETER', 'agy cannot grant additional writable directories.');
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
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  private spawnRun(req: ProviderRunRequest, args: string[]): Promise<ProviderRunResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin.command, [...this.bin.prefixArgs, ...args], {
        cwd: req.cwd,
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const state: RunState = {
        started: false,
        threadId: req.threadId,
        response: '',
        failure: '',
        denied: false,
        usage: undefined,
        commands: [],
        reportedChanges: [],
      };
      let stderr = '';
      let buf = '';
      const onAbort = (): void => killTree(child.pid);
      if (req.signal.aborted) onAbort();
      else req.signal.addEventListener('abort', onAbort, { once: true });
      const line = (text: string): void => handleLine(text, req, state);
      // Decode as a stream: a multi-byte character may be split across chunks.
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (c: string) => {
        buf += c;
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) {
          line(buf.slice(0, i));
          buf = buf.slice(i + 1);
        }
      });
      child.stderr.on('data', (c: string) => {
        stderr = (stderr + c).slice(-65536);
      });
      child.on('error', (err) =>
        reject(
          new ProviderError('PROVIDER_UNAVAILABLE', `Cannot spawn agy: ${err.message}`, { started: false }),
        ),
      );
      child.on('close', (code) => {
        req.signal.removeEventListener('abort', onAbort);
        if (buf.trim()) line(buf);
        if (req.signal.aborted)
          return reject(
            new ProviderError('CANCELLED', 'Run aborted', {
              started: state.started,
              threadId: state.threadId,
            }),
          );
        if (DENIAL.test(stderr)) state.denied = true;
        // A denial alone does not throw away an answer (a reviewer trying one shell command is normal);
        // with nothing to show for the run it is a failure.
        const warnings = state.denied
          ? ['agy denied one or more actions; the result may be incomplete. See task events.']
          : [];
        if (state.denied && !state.response.trim() && !state.failure)
          return reject(
            new ProviderError('POLICY_VIOLATION', 'agy denied actions and returned no response', {
              started: state.started,
              threadId: state.threadId,
            }),
          );
        const problem =
          state.failure || (code !== 0 ? stderr.trim().slice(-2000) || `agy exited with code ${code}` : '');
        if (problem) {
          const c = classifyFailure(problem);
          return reject(
            new ProviderError(problem === 'print_timeout' ? 'TIMEOUT' : c.code, problem, {
              started: state.started,
              threadId: state.threadId,
              retryable: c.retryable,
            }),
          );
        }
        resolve({
          threadId: state.threadId,
          finalResponse: state.response,
          usage: state.usage,
          commands: state.commands,
          reportedChanges: state.reportedChanges,
          warnings,
        });
      });
      child.stdin.on('error', () => undefined);
      child.stdin.end(
        JSON.stringify({
          event: 'user',
          message: { content: commandNotice(req, this.allowCommands) + req.prompt },
        }) + '\n',
      );
    });
  }
}
