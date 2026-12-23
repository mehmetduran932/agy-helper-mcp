import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { publicConfig } from '../../config/index.js';
import {
  describeModelSettings,
  MODEL_SCOPES,
  setModelSetting,
  validateModelValue,
  withModelOverrides,
} from '../../config/models.js';
import { authStatus, listModels } from '../../providers/agy-info.js';
import { agyVersion } from '../../providers/agy-binary.js';
import { assessAvailability } from '../../providers/usage.js';
import { KINDS } from '../../orchestration/kinds.js';
import { HelperError, toErrorMessage } from '../../utils/errors.js';
import { defineTool, emptyResponse, type ToolContext, type ToolDef } from '../define.js';

const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
  version: string;
  dependencies: Record<string, string>;
};
export const SERVER_VERSION = pkg.version;

export function systemTools(): ToolDef[] {
  return [
    defineTool({
      name: 'agy_health',
      title: 'Antigravity helper health',
      description:
        'Check that the helper, its database and the Antigravity providers are usable, and show scheduler load. Call this first if anything misbehaves.',
      input: {},
      readOnly: true,
      handler: async (_a, ctx) => {
        const providers = await Promise.all(
          ctx.providers
            .list()
            .map(async (p) => ({ id: p.id, experimental: p.experimental, ...(await p.probe()) })),
        );
        let db = 'ok';
        try {
          ctx.store.getConfig('health');
        } catch (err) {
          db = `error: ${toErrorMessage(err)}`;
        }
        const queued = ctx.store.tasksByStatus(['queued', 'blocked']).length;
        const healthy = db === 'ok' && providers.some((p) => p.available && p.id === ctx.config.provider);
        return emptyResponse(healthy ? 'Healthy' : 'Degraded: see data', {
          success: healthy,
          status: healthy ? 'ok' : 'degraded',
          data: {
            server: {
              version: SERVER_VERSION,
              node: process.version,
              pid: process.pid,
              uptimeSec: Math.round((Date.now() - ctx.startedAt) / 1000),
            },
            database: db,
            providers,
            defaultProvider: ctx.config.provider,
            scheduler: {
              running: ctx.tasks.scheduler.runningCount,
              queued,
              concurrency: ctx.config.maxConcurrency,
              rateLimitCooldownMs: ctx.tasks.scheduler.cooldownRemainingMs,
            },
          },
          errors: healthy
            ? []
            : [{ code: 'DEGRADED', message: 'Default provider unavailable or database error' }],
        });
      },
    }),
    defineTool({
      name: 'agy_version',
      title: 'Versions',
      description: 'Versions of this MCP server, Node.js, and the agy CLI in use.',
      input: {},
      readOnly: true,
      handler: async (_a, ctx) => {
        let cli: string | { error: string };
        try {
          cli = await agyVersion(ctx.providers.binary);
        } catch (err) {
          cli = { error: toErrorMessage(err) };
        }
        return emptyResponse('Versions', {
          data: {
            server: SERVER_VERSION,
            node: process.version,
            agyCli: cli,
            agyBinarySource: ctx.providers.binary.source,
          },
        });
      },
    }),
    defineTool({
      name: 'agy_auth_status',
      title: 'agy catalog access',
      description:
        'Check whether agy can access its model catalog. This is an indirect authentication probe.',
      input: {},
      readOnly: true,
      handler: async (_a, ctx) => {
        const s = await authStatus(ctx.providers.binary);
        return emptyResponse(s.loggedIn ? `Logged in (${s.method})` : 'Not logged in', {
          success: s.loggedIn,
          status: s.loggedIn ? 'ok' : 'auth_required',
          data: s,
          errors: s.loggedIn ? [] : [{ code: 'AUTH_REQUIRED', message: s.hint ?? 'Not logged in' }],
        });
      },
    }),
    defineTool({
      name: 'agy_capabilities',
      title: 'Capabilities',
      description:
        'What this helper can do: provider capabilities, task kinds, sandbox limits, and concurrency. With discover=true it probes the installed agy and model catalog.',
      input: {
        discover: z
          .boolean()
          .optional()
          .describe('Probe the installed Antigravity and the live model catalog (slower, spawns agy).'),
      },
      readOnly: true,
      handler: async (a, ctx) => {
        const discovery = a.discover ? await discover(ctx) : undefined;
        return emptyResponse('Capabilities', {
          data: {
            ...(discovery ? { discovery } : {}),
            providers: ctx.providers.list().map((p) => p.capabilities()),
            defaultProvider: ctx.config.provider,
            taskKinds: Object.values(KINDS).map((k) => ({
              kind: k.name,
              category: k.category,
              defaultSandbox: k.defaultSandbox,
              output: k.output,
            })),
            executionModes: {
              advisor: 'Claude develops, Antigravity advises (read-only)',
              reviewer: "Antigravity reviews Claude's code (read-only)",
              developer: 'Antigravity writes code in an allowed workspace',
              collaborative: 'Parallel work on separate modules in isolated worktrees',
              debate: 'Independent solutions compared on explicit criteria (read-only)',
              debug: 'Antigravity acts as second developer on a hard bug',
              auto: 'Claude picks (see agy_recommend_mode)',
            },
            limits: {
              maxSandbox: ctx.config.maxSandbox,
              networkAllowed: ctx.config.allowNetwork,
              maxConcurrency: ctx.config.maxConcurrency,
              maxReviewIterations: ctx.config.maxReviewIterations,
              allowedRoots: ctx.config.allowedRoots,
            },
            transports: ctx.config.http ? ['stdio', 'streamable-http'] : ['stdio'],
          },
        });
      },
    }),
    defineTool({
      name: 'agy_list_models',
      title: 'List Antigravity models',
      description:
        'Live model catalog from agy models. Model IDs may include an effort suffix; an explicit reasoningEffort is passed with --effort.',
      input: {},
      readOnly: true,
      handler: async (_a, ctx) => {
        try {
          const models = await listModels(ctx.providers.binary);
          return emptyResponse(`${models.length} model(s)`, { data: { models } });
        } catch (err) {
          return emptyResponse('Could not read the model catalog', {
            success: false,
            status: 'error',
            errors: [{ code: 'PROVIDER_UNAVAILABLE', message: toErrorMessage(err) }],
          });
        }
      },
    }),
    defineTool({
      name: 'agy_model_settings_get',
      title: 'Model settings',
      description:
        'Which Antigravity model and reasoning effort are used by default, for advisor tools, review/audit tools and development tools, and whether each value comes from a runtime setting, the environment, or Antigravity itself. A model/reasoningEffort passed to a tool call always wins over these.',
      input: {},
      readOnly: true,
      handler: (_a, ctx) =>
        emptyResponse('Model settings', {
          data: {
            settings: describeModelSettings(withModelOverrides(ctx.config, ctx.store), ctx.store),
            precedence:
              'call parameter > session > category setting (advisory/review/development) > default setting > Antigravity default',
          },
        }),
    }),
    defineTool({
      name: 'agy_model_settings_set',
      title: 'Set model settings',
      description:
        'Choose the Antigravity model and reasoning effort used by default. scope "advisory" covers advisor tools (ask, second opinion, architecture, debug, ...), "review" covers review/audit tools, "development" covers implement/fix/refactor/etc., "default" covers everything else and is the fallback for the other three. Takes effect on the next task, no restart. Pass null to clear a value. Discover valid values with agy_list_models.',
      input: {
        scope: z.enum(MODEL_SCOPES).describe('advisory | review | development | default'),
        model: z.string().max(100).nullable().optional().describe('Model id, or null to clear.'),
        reasoningEffort: z
          .string()
          .max(32)
          .nullable()
          .optional()
          .describe('Reasoning effort, or null to clear.'),
      },
      readOnly: false,
      idempotent: true,
      handler: async (a, ctx) => {
        if (a.model === undefined && a.reasoningEffort === undefined) {
          throw new HelperError('INVALID_INPUT', 'Pass model and/or reasoningEffort (null clears a value).');
        }
        const warnings: string[] = [];
        // Validate first so nothing is stored when one of the two values is invalid.
        const model =
          a.model === undefined || a.model === null ? a.model : validateModelValue('model', a.model);
        const effort =
          a.reasoningEffort === undefined || a.reasoningEffort === null
            ? a.reasoningEffort
            : validateModelValue('reasoningEffort', a.reasoningEffort);
        try {
          const catalog = await listModels(ctx.providers.binary);
          const chosen = model
            ? catalog.find((m) => m.id === model)
            : catalog.find(
                (m) =>
                  m.id ===
                  describeModelSettings(withModelOverrides(ctx.config, ctx.store), ctx.store)[a.scope].model
                    .value,
              );
          if (model && !chosen)
            warnings.push(`Model "${model}" is not in the Antigravity catalog (agy_list_models).`);
          if (
            effort &&
            chosen &&
            chosen.reasoningEfforts.length > 0 &&
            !chosen.reasoningEfforts.includes(effort)
          ) {
            warnings.push(
              `Reasoning effort "${effort}" is not listed for ${chosen.id} (supported: ${chosen.reasoningEfforts.join(', ')}).`,
            );
          }
        } catch {
          warnings.push(
            'Could not read the Antigravity model catalog, so the values were not checked against it.',
          );
        }
        if (model !== undefined) setModelSetting(ctx.store, a.scope, 'model', model);
        if (effort !== undefined) setModelSetting(ctx.store, a.scope, 'reasoningEffort', effort);
        return emptyResponse(`Updated ${a.scope} model settings`, {
          warnings,
          data: { settings: describeModelSettings(withModelOverrides(ctx.config, ctx.store), ctx.store) },
        });
      },
    }),
    defineTool({
      name: 'agy_config_get',
      title: 'Helper configuration',
      description:
        'Effective helper configuration (secrets redacted) and persisted overrides. Does not read Antigravity credential files.',
      input: { key: z.string().max(100).optional().describe('Return only this top-level key.') },
      readOnly: true,
      handler: (a, ctx) => {
        const cfg = publicConfig(ctx.config);
        const data = a.key ? { [a.key]: (cfg as Record<string, unknown>)[a.key] } : cfg;
        return emptyResponse('Configuration', { data });
      },
    }),
    defineTool({
      name: 'agy_usage',
      title: 'Antigravity usage',
      description:
        'Token usage measured by this helper and official quota buckets from agy usage --json. Unavailable quota is reported as unknown, never estimated.',
      input: {
        workSize: z
          .enum(['small', 'medium', 'large'])
          .optional()
          .describe(
            'How big the work you plan to delegate is: small (one-file fix), medium (default), large (feature, review loop, parallel tasks).',
          ),
      },
      readOnly: true,
      handler: async (a, ctx) => {
        const official = await ctx.usage.official();
        const cooldownMs = ctx.tasks.scheduler.cooldownRemainingMs;
        const availability = assessAvailability({
          official,
          cooldownMs,
          lowRemainingPercent: ctx.config.lowLimitPercent,
          workSize: a.workSize,
        });
        return emptyResponse(`Usage: ${availability.level}. ${availability.advice}`, {
          data: {
            availability,
            measuredByHelper: ctx.usage.local(),
            official,
            rateLimitCooldownMs: cooldownMs,
          },
        });
      },
    }),
  ];
}

async function discover(ctx: ToolContext): Promise<Record<string, unknown>> {
  const probes = await Promise.all(
    ctx.providers.list().map(async (p) => ({ id: p.id, experimental: p.experimental, ...(await p.probe()) })),
  );
  let models: Array<{ id: string; reasoningEfforts: string[] }> | { unavailable: string };
  try {
    models = (await listModels(ctx.providers.binary)).map((m) => ({
      id: m.id,
      reasoningEfforts: m.reasoningEfforts,
    }));
  } catch (err) {
    models = { unavailable: toErrorMessage(err) };
  }
  return {
    binary: { source: ctx.providers.binary.source },
    providers: probes,
    models,
    note: 'Parameters not offered by a provider (see capabilities.providers) are rejected, never silently ignored.',
  };
}
