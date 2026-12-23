import type { Store } from '../database/store.js';
import { execFileSafe } from '../utils/exec.js';
import type { AgyBinary } from './agy-binary.js';

export interface OfficialUsage {
  available: boolean;
  reason?: string;
  source?: string;
  data?: unknown;
}
export type OfficialUsageSource = () => Promise<OfficialUsage>;
export type WorkSize = 'small' | 'medium' | 'large';
export type AvailabilityLevel = 'ok' | 'low' | 'blocked' | 'unknown';
export interface LimitWindow {
  name: string;
  usedPercent: number;
  remainingPercent: number;
  windowMinutes?: number;
  resetsAt?: string;
}
export interface Availability {
  level: AvailabilityLevel;
  canDelegate: boolean;
  workSize: WorkSize;
  windows: LimitWindow[];
  reasons: string[];
  advice: string;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});

export function parseOfficialUsage(text: string): OfficialUsage {
  const root = obj(JSON.parse(text));
  const groups = obj(obj(root.command).data).groups;
  if (!Array.isArray(groups)) return { available: false, reason: 'agy usage did not return quota groups' };
  return { available: true, source: 'agy usage --json', data: groups };
}

export function agyUsageSource(bin: AgyBinary): OfficialUsageSource {
  return async () => {
    const r = await execFileSafe(bin.command, [...bin.prefixArgs, 'usage', '--json'], { timeoutMs: 30000 });
    if (r.code !== 0) return { available: false, reason: 'agy usage unavailable (possibly API-key login)' };
    try {
      return parseOfficialUsage(r.stdout);
    } catch {
      return { available: false, reason: 'Could not parse agy usage' };
    }
  };
}

export class UsageService {
  constructor(
    private readonly store: Store,
    private officialSource?: OfficialUsageSource,
  ) {}
  setOfficialSource(src: OfficialUsageSource): void {
    this.officialSource = src;
  }
  local(): ReturnType<Store['usageTotals']> {
    return this.store.usageTotals();
  }
  async official(): Promise<OfficialUsage> {
    if (!this.officialSource) return { available: false, reason: 'Official agy usage is unavailable' };
    try {
      return await this.officialSource();
    } catch {
      return { available: false, reason: 'Official agy usage is unavailable' };
    }
  }
}

export function assessAvailability(input: {
  official: OfficialUsage;
  cooldownMs: number;
  lowRemainingPercent: number;
  workSize?: WorkSize;
}): Availability {
  const workSize = input.workSize ?? 'medium';
  const windows: LimitWindow[] = [],
    reasons: string[] = [];
  if (input.cooldownMs > 0) reasons.push('A recent rate limit is cooling down.');
  const groups = input.official.data;
  if (input.official.available && Array.isArray(groups)) {
    for (const group of groups) {
      const g = obj(group);
      if (!Array.isArray(g.buckets)) continue;
      for (const bucket of g.buckets) {
        const b = obj(bucket),
          fraction = b.remaining_fraction;
        if (typeof fraction !== 'number' || !Number.isFinite(fraction)) continue;
        const remainingPercent = Math.min(100, Math.max(0, fraction * 100));
        windows.push({
          name: `${String(g.name ?? 'group')}: ${String(b.id ?? b.window ?? 'bucket')}`,
          remainingPercent,
          usedPercent: 100 - remainingPercent,
          ...(typeof b.reset_time === 'string' ? { resetsAt: b.reset_time } : {}),
        });
      }
    }
  }
  const min = windows.length ? Math.min(...windows.map((w) => w.remainingPercent)) : undefined;
  const level: AvailabilityLevel =
    input.cooldownMs > 0 || min === 0
      ? 'blocked'
      : min === undefined
        ? 'unknown'
        : min < input.lowRemainingPercent
          ? 'low'
          : 'ok';
  if (min === undefined) reasons.push(input.official.reason ?? 'Official quota is unavailable.');
  if (level === 'low') reasons.push('At least one model group has low remaining quota.');
  if (level === 'blocked' && min === 0) reasons.push('At least one model group is out of quota.');
  const canDelegate = level === 'blocked' ? false : level === 'low' ? workSize === 'small' : true;
  const advice =
    level === 'blocked'
      ? 'Wait for quota to reset.'
      : level === 'low'
        ? 'Keep work small.'
        : level === 'unknown'
          ? 'Quota is unknown.'
          : 'Quota is available.';
  return { level, canDelegate, workSize, windows, reasons, advice };
}
