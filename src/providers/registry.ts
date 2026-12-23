import type { Config, ProviderId } from '../config/index.js';
import type { Logger } from '../logger/index.js';
import { HelperError } from '../utils/errors.js';
import { resolveAgyBinary, type AgyBinary } from './agy-binary.js';
import { AgyCLIProvider } from './agy-cli/index.js';
import type { AgentProvider } from './types.js';

export class ProviderRegistry {
  private readonly providers = new Map<ProviderId, AgentProvider>();
  readonly binary: AgyBinary;
  constructor(
    private readonly config: Config,
    private readonly log: Logger,
    extra: AgentProvider[] = [],
  ) {
    this.binary = resolveAgyBinary(config.agyPath);
    this.register(new AgyCLIProvider(this.binary, config.allowCommands));
    for (const p of extra) this.register(p);
  }
  register(p: AgentProvider): void {
    this.providers.set(p.id, p);
  }
  get(id: ProviderId): AgentProvider {
    const p = this.providers.get(id);
    if (!p) throw new HelperError('PROVIDER_UNAVAILABLE', `Provider "${id}" is not enabled.`);
    return p;
  }
  list(): AgentProvider[] {
    return [...this.providers.values()];
  }
  select(requested?: ProviderId): AgentProvider {
    return this.get(requested ?? this.config.provider);
  }
  async disposeAll(): Promise<void> {
    for (const p of this.providers.values())
      await p
        .dispose?.()
        .catch((err) => this.log.warn('provider dispose failed', { id: p.id, err: String(err) }));
  }
}
