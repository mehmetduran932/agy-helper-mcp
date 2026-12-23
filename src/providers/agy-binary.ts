import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSafe } from '../utils/exec.js';

export interface AgyBinary {
  command: string;
  prefixArgs: string[];
  source: 'config' | 'path' | 'local';
}

export function resolveAgyBinary(configPath?: string): AgyBinary {
  if (configPath) return { command: configPath, prefixArgs: [], source: 'config' };
  const path = process.env.PATH ?? '';
  const names = process.platform === 'win32' ? ['agy.exe', 'agy.cmd'] : ['agy'];
  for (const dir of path.split(process.platform === 'win32' ? ';' : ':')) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (dir && existsSync(candidate)) return { command: candidate, prefixArgs: [], source: 'path' };
    }
  }
  const local = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe');
  if (local && existsSync(local)) return { command: local, prefixArgs: [], source: 'local' };
  return { command: process.platform === 'win32' ? 'agy.exe' : 'agy', prefixArgs: [], source: 'path' };
}

export async function agyVersion(bin: AgyBinary): Promise<string> {
  const r = await execFileSafe(bin.command, [...bin.prefixArgs, '--version'], { timeoutMs: 15000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `agy --version exited with ${r.code}`);
  return r.stdout.trim();
}
