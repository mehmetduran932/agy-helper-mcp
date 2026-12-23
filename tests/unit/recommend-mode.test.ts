import { describe, expect, it } from 'vitest';
import { recommendMode } from '../../src/tools/tasks/index.js';

describe('recommendMode prefers Antigravity to save Claude usage', () => {
  it('delegates trivial and unspecific work', () => {
    expect(recommendMode({ trivial: true }).useAntigravity).toBe(true);
    expect(recommendMode({}).useAntigravity).toBe(true);
    expect(recommendMode({ delegable: true }).mode).toBe('developer');
  });

  it('keeps work with Claude only when it needs private conversation context', () => {
    const r = recommendMode({ trivial: true, needsPrivateContext: true });
    expect(r.useAntigravity).toBe(false);
  });

  it('still routes hard bugs, design decisions and reviews to the matching mode', () => {
    expect(recommendMode({ hardBug: true }).mode).toBe('debug');
    expect(recommendMode({ designDecision: true }).mode).toBe('advisor');
    expect(recommendMode({ codeToReview: true }).mode).toBe('reviewer');
  });
});
