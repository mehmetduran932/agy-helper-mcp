import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { z } from 'zod';

export const SANDBOX_MODES = ['read-only', 'workspace-write', 'danger-full-access'] as const;
export type SandboxMode = (typeof SANDBOX_MODES)[number];
export const PROVIDER_IDS = ['agy-cli'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

const bool = z
  .string()
  .optional()
  .transform((v) =>
    v === undefined || v === '' ? undefined : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()),
  );

const int = (min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? undefined : Number(v)))
    .pipe(z.number().int().min(min).max(max).optional());

const envSchema = z.object({
  AGY_HELPER_DATA_DIR: z.string().optional(),
  AGY_HELPER_AGY_PATH: z.string().optional(),
  AGY_HELPER_ALLOW_COMMANDS: z.string().optional(),
  AGY_HELPER_ALLOWED_ROOTS: z.string().optional(),
  AGY_HELPER_MAX_SANDBOX: z.enum(SANDBOX_MODES).optional(),
  AGY_HELPER_ALLOW_NETWORK: bool,
  AGY_HELPER_PROVIDER: z.enum(PROVIDER_IDS).optional(),
  AGY_HELPER_MODEL: z.string().optional(),
  AGY_HELPER_REASONING_EFFORT: z.string().optional(),
  AGY_HELPER_ADVISORY_MODEL: z.string().optional(),
  AGY_HELPER_ADVISORY_REASONING_EFFORT: z.string().optional(),
  AGY_HELPER_REVIEW_MODEL: z.string().optional(),
  AGY_HELPER_REVIEW_REASONING_EFFORT: z.string().optional(),
  AGY_HELPER_DEV_MODEL: z.string().optional(),
  AGY_HELPER_DEV_REASONING_EFFORT: z.string().optional(),
  AGY_HELPER_LOW_LIMIT_PERCENT: int(1, 99),
  AGY_HELPER_MAX_CONCURRENCY: int(1, 16),
  AGY_HELPER_MAX_REVIEW_ITERATIONS: int(1, 10),
  AGY_HELPER_DEFAULT_TIMEOUT_MS: int(1000, 24 * 3600 * 1000),
  AGY_HELPER_SYNC_WAIT_MS: int(0, 600_000),
  AGY_HELPER_STORE_PROMPTS: bool,
  AGY_HELPER_RETENTION_DAYS: int(0, 3650),
  AGY_HELPER_HTTP_PORT: int(1, 65535),
  AGY_HELPER_HTTP_TOKEN: z.string().optional(),
  AGY_HELPER_TRANSPORT: z.enum(['stdio', 'http', 'both']).optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).optional(),
});

export interface Config {
  dataDir: string;
  agyPath?: string;
  allowCommands: string[];
  /** Empty array means "any existing directory". */
  allowedRoots: string[];
  /** Highest sandbox any call may request; tool inputs can never exceed this. */
  maxSandbox: SandboxMode;
  allowNetwork: boolean;
  provider: ProviderId;
  /** Default model / reasoning effort when neither the call nor the session names one. Unset = Antigravity's own default. */
  defaultModel?: string;
  defaultReasoningEffort?: string;
  /** Per-category overrides of the defaults above: advisory, review and development tools. */
  advisoryModel?: string;
  advisoryReasoningEffort?: string;
  reviewModel?: string;
  reviewReasoningEffort?: string;
  developmentModel?: string;
  developmentReasoningEffort?: string;
  /** agy_usage reports availability as "low" when less than this percent of a limit window is left. */
  lowLimitPercent: number;
  maxConcurrency: number;
  maxReviewIterations: number;
  defaultTimeoutMs: number;
  /** How long a non-async tool call blocks before returning a running taskId instead. */
  syncWaitMs: number;
  storePrompts: boolean;
  retentionDays: number;
  /** Streamable HTTP listens on 127.0.0.1 only and always requires the bearer token. Port 0 picks a free port. */
  http?: { port: number; token: string };
  transport: 'stdio' | 'http' | 'both';
  logLevel: 'debug' | 'info' | 'warn' | 'error' | 'silent';
  /** Base delay for retry backoff; overridable for tests. */
  retryBaseDelayMs: number;
  /** Cool-down applied to the scheduler after a usage/rate limit. */
  rateLimitCooldownMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<Config> = {}): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  }
  const e = parsed.data;
  const transport = e.AGY_HELPER_TRANSPORT ?? 'stdio';
  const port = e.AGY_HELPER_HTTP_PORT ?? (transport === 'stdio' ? undefined : 39218);
  if (port && !e.AGY_HELPER_HTTP_TOKEN) {
    throw new Error(
      'AGY_HELPER_HTTP_PORT requires AGY_HELPER_HTTP_TOKEN (HTTP transport must be authenticated).',
    );
  }
  if (e.AGY_HELPER_HTTP_TOKEN !== undefined && e.AGY_HELPER_HTTP_TOKEN.length < 16) {
    throw new Error('AGY_HELPER_HTTP_TOKEN must be at least 16 characters.');
  }
  if (transport !== 'stdio' && !port) {
    throw new Error(
      `AGY_HELPER_TRANSPORT=${transport} requires AGY_HELPER_HTTP_PORT and AGY_HELPER_HTTP_TOKEN.`,
    );
  }
  const cfg: Config = {
    dataDir: resolve(e.AGY_HELPER_DATA_DIR || join(homedir(), '.agy-helper-mcp')),
    agyPath: e.AGY_HELPER_AGY_PATH || undefined,
    allowCommands: (e.AGY_HELPER_ALLOW_COMMANDS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    allowedRoots: (e.AGY_HELPER_ALLOWED_ROOTS ?? '')
      .split(delimiter)
      .flatMap((s) => s.split(','))
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => resolve(s)),
    maxSandbox: e.AGY_HELPER_MAX_SANDBOX ?? 'workspace-write',
    allowNetwork: e.AGY_HELPER_ALLOW_NETWORK ?? false,
    provider: e.AGY_HELPER_PROVIDER ?? 'agy-cli',
    defaultModel: e.AGY_HELPER_MODEL?.trim() || undefined,
    defaultReasoningEffort: e.AGY_HELPER_REASONING_EFFORT?.trim() || undefined,
    advisoryModel: e.AGY_HELPER_ADVISORY_MODEL?.trim() || undefined,
    advisoryReasoningEffort: e.AGY_HELPER_ADVISORY_REASONING_EFFORT?.trim() || undefined,
    reviewModel: e.AGY_HELPER_REVIEW_MODEL?.trim() || undefined,
    reviewReasoningEffort: e.AGY_HELPER_REVIEW_REASONING_EFFORT?.trim() || undefined,
    developmentModel: e.AGY_HELPER_DEV_MODEL?.trim() || undefined,
    developmentReasoningEffort: e.AGY_HELPER_DEV_REASONING_EFFORT?.trim() || undefined,
    lowLimitPercent: e.AGY_HELPER_LOW_LIMIT_PERCENT ?? 20,
    maxConcurrency: e.AGY_HELPER_MAX_CONCURRENCY ?? 2,
    maxReviewIterations: e.AGY_HELPER_MAX_REVIEW_ITERATIONS ?? 3,
    defaultTimeoutMs: e.AGY_HELPER_DEFAULT_TIMEOUT_MS ?? 15 * 60 * 1000,
    syncWaitMs: e.AGY_HELPER_SYNC_WAIT_MS ?? 100_000,
    storePrompts: e.AGY_HELPER_STORE_PROMPTS ?? true,
    retentionDays: e.AGY_HELPER_RETENTION_DAYS ?? 30,
    http: port && e.AGY_HELPER_HTTP_TOKEN ? { port, token: e.AGY_HELPER_HTTP_TOKEN } : undefined,
    transport,
    logLevel: e.LOG_LEVEL ?? 'info',
    retryBaseDelayMs: 2000,
    rateLimitCooldownMs: 15 * 60 * 1000,
  };
  return { ...cfg, ...overrides };
}

/** Server-side model/effort default for a tool category: the category's own setting, else the general default. */
export function categoryModelDefaults(
  cfg: Pick<
    Config,
    | 'defaultModel'
    | 'defaultReasoningEffort'
    | 'advisoryModel'
    | 'advisoryReasoningEffort'
    | 'reviewModel'
    | 'reviewReasoningEffort'
    | 'developmentModel'
    | 'developmentReasoningEffort'
  >,
  category: string,
): { model?: string; reasoningEffort?: string } {
  const own =
    category === 'advisory'
      ? { model: cfg.advisoryModel, reasoningEffort: cfg.advisoryReasoningEffort }
      : category === 'review'
        ? { model: cfg.reviewModel, reasoningEffort: cfg.reviewReasoningEffort }
        : category === 'development'
          ? { model: cfg.developmentModel, reasoningEffort: cfg.developmentReasoningEffort }
          : {};
  return {
    model: own.model ?? cfg.defaultModel,
    reasoningEffort: own.reasoningEffort ?? cfg.defaultReasoningEffort,
  };
}

/** Config safe to show to a client (no secrets). */
export function publicConfig(cfg: Config): Record<string, unknown> {
  return {
    ...cfg,
    http: cfg.http ? { port: cfg.http.port, token: '[REDACTED]' } : undefined,
  };
}
