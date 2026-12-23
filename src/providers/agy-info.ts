import { execFileSafe } from '../utils/exec.js';
import type { AgyBinary } from './agy-binary.js';

export interface ModelInfo {
  id: string;
  displayName: string;
  reasoningEfforts: string[];
}
export function parseModels(text: string): ModelInfo[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const [id, label] = line.split('\t');
    return id && label ? [{ id, displayName: label, reasoningEfforts: [] }] : [];
  });
}
export async function listModels(bin: AgyBinary): Promise<ModelInfo[]> {
  const r = await execFileSafe(bin.command, [...bin.prefixArgs, 'models'], { timeoutMs: 30000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `agy models exited with ${r.code}`);
  return parseModels(r.stdout);
}
export async function authStatus(
  bin: AgyBinary,
): Promise<{ loggedIn: boolean; method: 'unknown'; message: string; hint?: string }> {
  try {
    const r = await execFileSafe(bin.command, [...bin.prefixArgs, 'models'], { timeoutMs: 30000 });
    return {
      loggedIn: r.code === 0,
      method: 'unknown',
      message: r.code === 0 ? 'Model catalog available' : 'Authentication may be required',
      hint: r.code === 0 ? undefined : 'Run agy in a terminal and sign in.',
    };
  } catch {
    return {
      loggedIn: false,
      method: 'unknown',
      message: 'agy unavailable',
      hint: 'Install agy and log in.',
    };
  }
}
