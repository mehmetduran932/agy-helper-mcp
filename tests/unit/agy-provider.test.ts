import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AgyCLIProvider, buildAgyArgs, settingsFor } from '../../src/providers/agy-cli/index.js';
import { parseModels } from '../../src/providers/agy-info.js';
import { assessAvailability, parseOfficialUsage } from '../../src/providers/usage.js';
import type { ProviderRunRequest } from '../../src/providers/types.js';

const fixture = (name: string) => resolve('tests/fixtures/agy', name);
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function request(): ProviderRunRequest {
  return {
    cwd: process.cwd(),
    prompt: 'hello',
    sandbox: 'workspace-write',
    approval: 'never',
    networkAccess: false,
    signal: new AbortController().signal,
    onEvent: () => undefined,
  };
}
describe('agy provider', () => {
  it('builds the measured headless invocation and stdin frame', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agy-test-'));
    dirs.push(dir);
    const capture = join(dir, 'capture.json');
    const oldCapture = process.env.AGY_FAKE_CAPTURE,
      oldReplay = process.env.AGY_FAKE_REPLAY;
    process.env.AGY_FAKE_CAPTURE = capture;
    process.env.AGY_FAKE_REPLAY = fixture('write-success.ndjson');
    try {
      const provider = new AgyCLIProvider({
        command: process.execPath,
        prefixArgs: [fixture('fake-agy.mjs')],
        source: 'config',
      });
      const result = await provider.run(request());
      const captured = JSON.parse(readFileSync(capture, 'utf8')) as {
        args: string[];
        input: string;
        settings: { allowNonWorkspaceAccess: boolean };
      };
      expect(captured.args).toContain('-p=');
      expect(captured.args).toContain('accept-edits');
      const frame = JSON.parse(captured.input) as { event: string; message: { content: string } };
      expect(frame.event).toBe('user');
      expect(frame.message.content).toMatch(/Do not run any shell command[\s\S]*hello$/);
      expect(captured.settings.allowNonWorkspaceAccess).toBe(false);
      expect(result.threadId).toBeTruthy();
      expect(result.reportedChanges.length).toBeGreaterThan(0);
    } finally {
      process.env.AGY_FAKE_CAPTURE = oldCapture;
      process.env.AGY_FAKE_REPLAY = oldReplay;
    }
  });
  it('applies read-only denials and guards dangerous mode', () => {
    const req = request();
    req.sandbox = 'read-only';
    expect(settingsFor(req, ['command(git*)'])).toEqual({
      allowNonWorkspaceAccess: false,
      permissions: {
        deny: ['write_file(*)', 'command(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)'],
        allow: [],
      },
    });
    expect(buildAgyArgs(req, 'settings.json')).not.toContain('--dangerously-skip-permissions');
    req.sandbox = 'danger-full-access';
    expect(buildAgyArgs(req, 'settings.json')).toContain('--dangerously-skip-permissions');
    req.threadId = 'conversation-1';
    expect(buildAgyArgs(req, 'settings.json')).toContain('conversation-1');
  });
  it('classifies denied actions and print timeouts from fake agy streams', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agy-test-'));
    dirs.push(dir);
    const oldCapture = process.env.AGY_FAKE_CAPTURE,
      oldReplay = process.env.AGY_FAKE_REPLAY;
    process.env.AGY_FAKE_CAPTURE = join(dir, 'capture.json');
    const provider = new AgyCLIProvider({
      command: process.execPath,
      prefixArgs: [fixture('fake-agy.mjs')],
      source: 'config',
    });
    try {
      process.env.AGY_FAKE_REPLAY = fixture('headless-denied.ndjson');
      await expect(provider.run(request())).rejects.toMatchObject({ code: 'POLICY_VIOLATION' });
      process.env.AGY_FAKE_REPLAY = fixture('print-timeout.ndjson');
      await expect(provider.run(request())).rejects.toMatchObject({ code: 'TIMEOUT' });
    } finally {
      process.env.AGY_FAKE_CAPTURE = oldCapture;
      process.env.AGY_FAKE_REPLAY = oldReplay;
    }
  });
  it('keeps the answer of a run with denied actions and reports them as warnings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agy-test-'));
    dirs.push(dir);
    const oldCapture = process.env.AGY_FAKE_CAPTURE,
      oldReplay = process.env.AGY_FAKE_REPLAY;
    process.env.AGY_FAKE_CAPTURE = join(dir, 'capture.json');
    process.env.AGY_FAKE_REPLAY = fixture('readonly-denied.ndjson');
    try {
      const provider = new AgyCLIProvider({
        command: process.execPath,
        prefixArgs: [fixture('fake-agy.mjs')],
        source: 'config',
      });
      const result = await provider.run(request());
      expect(result.finalResponse).toContain('denied');
      expect(result.warnings?.[0]).toMatch(/denied/);
    } finally {
      process.env.AGY_FAKE_CAPTURE = oldCapture;
      process.env.AGY_FAKE_REPLAY = oldReplay;
    }
  });
  it('parses models and official quota', () => {
    expect(parseModels('Fetching available models...\ngemini-helium-high\tGemini Helium\n')[0]?.id).toBe(
      'gemini-helium-high',
    );
    const usage = parseOfficialUsage(readFileSync(fixture('usage.json'), 'utf8'));
    expect(assessAvailability({ official: usage, cooldownMs: 0, lowRemainingPercent: 20 }).level).toBe('ok');
  });
});
