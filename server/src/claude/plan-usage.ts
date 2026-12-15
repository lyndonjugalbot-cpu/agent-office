import { PROVIDERS, type PlanUsage, type PlanWindow, type Provider } from '@agent-office/shared';
import type { EventBus } from '../events/bus.js';
import type { RateLimitMessage } from '../runner/engine.js';
import type { Store } from '../store/types.js';

/** Claude keeps the key it had before providers, so a limit saved then still holds. */
const limitKey = (p: Provider): string => (p === 'claude' ? 'limitedUntil' : `limitedUntil:${p}`);

/** Claude reports usage as a fraction of the window (above 1 when it runs past); the office shows 0-100. */
export function toPercent(utilization: number): number {
  if (Number.isNaN(utilization)) return 0;
  return Math.min(100, Math.max(0, Math.round(utilization * 100)));
}

/**
 * Claude's usage windows (from rate-limit events), and each provider's persisted "limited until" time: a limit on one
 * provider holds only that provider's work (spec §5).
 */
export class PlanUsageStore {
  private windows: Record<string, PlanWindow> = {};
  private updatedAt: string | null = null;
  private until = new Map<Provider, Date>();

  constructor(private readonly d: { store: Store; events: EventBus; now?: () => Date }) {
    for (const p of PROVIDERS) {
      const raw = d.store.settings.get(limitKey(p));
      const t = raw ? new Date(raw) : null;
      if (t && !Number.isNaN(t.getTime())) this.until.set(p, t);
    }
  }

  /** The usage pill is Claude's plan. */
  view(): PlanUsage {
    const windows: Record<string, PlanWindow> = {};
    for (const [k, w] of Object.entries(this.windows)) windows[k] = { ...w };
    const until = this.until.get('claude');
    return { windows, limitedUntil: until ? until.toISOString() : null, updatedAt: this.updatedAt };
  }

  record(m: RateLimitMessage): void {
    if (m.rateLimitType !== null) {
      const prev = this.windows[m.rateLimitType];
      const u = m.utilization !== null && Number.isFinite(m.utilization) ? toPercent(m.utilization) : null;
      const reset = m.resetsAt !== null ? new Date(m.resetsAt * 1000) : null;
      const resetIso = reset && !Number.isNaN(reset.getTime()) ? reset.toISOString() : null;
      if (prev || u !== null) {
        this.windows[m.rateLimitType] = { utilization: u ?? prev!.utilization, resetsAt: resetIso ?? prev?.resetsAt ?? null };
      }
    }
    this.updatedAt = (this.d.now ?? (() => new Date()))().toISOString();
    this.announce();
  }

  limitedUntil(p: Provider = 'claude'): Date | null {
    return this.until.get(p) ?? null;
  }

  /** Never shortens an existing limit. Returns the provider's limit now in force. */
  limit(until: Date, p: Provider = 'claude'): Date {
    const was = this.until.get(p) ?? null;
    if (Number.isNaN(until.getTime())) return was ?? until; // an invalid time changes nothing
    if (!was || until.getTime() > was.getTime()) {
      this.until.set(p, until);
      this.d.store.settings.set(limitKey(p), until.toISOString());
      this.announce();
      return until;
    }
    return was;
  }

  clearLimit(p: Provider = 'claude'): void {
    this.until.delete(p);
    this.d.store.settings.set(limitKey(p), '');
    this.announce();
  }

  private announce(): void {
    this.d.events.emit({ type: 'plan.usage', usage: this.view() });
  }
}
