import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { redactString } from '../security/redact.js';
import { git, isGitRepo, status } from './index.js';

const MAX_DIFF = 100_000;
const MAX_UNTRACKED_FILE = 10_000;

export function redactWorktreePatch(patch: string): string {
  return redactString(patch.slice(0, MAX_DIFF));
}

/**
 * Read-only agy runs cannot execute commands, so the helper collects the diff for them:
 * committed changes since `base` (if given), uncommitted changes and untracked files.
 */
export async function collectDiff(cwd: string, base?: string): Promise<string> {
  if (!(await isGitRepo(cwd))) return '';
  const committed = base ? await git(cwd, ['diff', '--no-color', `${base}...HEAD`]) : '';
  // A repository without commits has no HEAD; its files then show up as staged or untracked.
  const dirty = await git(cwd, ['diff', '--no-color', 'HEAD'], { allowFail: true });
  const untracked: string[] = [];
  for (const entry of await status(cwd)) {
    if (entry.index !== '?' || entry.worktree !== '?') continue;
    try {
      const path = join(cwd, entry.path);
      // Symlinks are skipped: an untracked link could point outside the project.
      if (!lstatSync(path).isFile()) continue;
      untracked.push(
        `--- untracked ${entry.path}\n${readFileSync(path, 'utf8').slice(0, MAX_UNTRACKED_FILE)}`,
      );
    } catch {
      /* unreadable file */
    }
  }
  const all = [committed, dirty, ...untracked].join('\n');
  const text = redactString(all.slice(0, MAX_DIFF));
  return all.length > MAX_DIFF ? `${text}\n[diff truncated by helper]` : text;
}
