import { describe, expect, it } from 'vitest';
import { assessAvailability, type OfficialUsage } from '../../src/providers/usage.js';

const quota = (fraction: number): OfficialUsage => ({
  available: true,
  data: [
    {
      name: 'Gemini Models',
      buckets: [{ id: 'weekly', remaining_fraction: fraction, reset_time: '2026-12-28T13:52:27Z' }],
    },
  ],
});
const assess = (official: OfficialUsage, workSize: 'small' | 'medium' | 'large' = 'medium', cooldownMs = 0) =>
  assessAvailability({ official, workSize, cooldownMs, lowRemainingPercent: 20 });

describe('agy availability', () => {
  it('uses official remaining fractions', () => {
    const a = assess(quota(0.77));
    expect(a.level).toBe('ok');
    expect(a.windows[0]?.remainingPercent).toBeCloseTo(77);
  });
  it('marks low and blocked groups', () => {
    expect(assess(quota(0.1), 'small').canDelegate).toBe(true);
    expect(assess(quota(0.1), 'large').level).toBe('low');
    expect(assess(quota(0)).level).toBe('blocked');
  });
  it('uses the tightest bucket and scheduler cooldown', () => {
    const o: OfficialUsage = {
      available: true,
      data: [
        { name: 'A', buckets: [{ id: 'weekly', remaining_fraction: 0.8 }] },
        { name: 'B', buckets: [{ id: 'daily', remaining_fraction: 0.1 }] },
      ],
    };
    expect(assess(o).level).toBe('low');
    expect(assess(o, 'small', 1000).level).toBe('blocked');
  });
  it('reports unavailable official usage as unknown', () => {
    expect(assess({ available: false, reason: 'API-key login' }).level).toBe('unknown');
  });
});
