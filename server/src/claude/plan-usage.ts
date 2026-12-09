import type { PlanUsage, PlanWindow } from '@agent-office/shared';
import type { EventBus } from '../events/bus.js';
import type { RateLimitMessage } from '../runner/engine.js';
import type { Store } from '../store/types.js';

const LIMIT_KEY = 'limitedUntil';

/** Claude reports usage as a fraction of the window (above 1 when it runs past); the office shows 0-100. */
export function toPercent(utilization: number): number {
  if (Number.isNaN(utilization)) return 0;
  return Math.min(100, Math.max(0, Math.round(utilization * 100)));
}

/** The plan's usage windows (from rate-limit events) and the persisted "limited until" time. */
export class PlanUsageStore {
  private windows: Record<string, PlanWindow> = {};
  private updatedAt: string | null = null;
  private until: Date | null;

  constructor(private readonly d: { store: Store; events: EventBus; now?: () => Date }) {
    const raw = d.store.settings.get(LIMIT_KEY);
    const t = raw ? new Date(raw) : null;
    this.until = t && !Number.isNaN(t.getTime()) ? t : null;
  }

  view(): PlanUsage {
    const windows: Record<string, PlanWindow> = {};
    for (const [k, w] of Object.entries(this.windows)) windows[k] = { ...w };
    return { windows, limitedUntil: this.until ? this.until.toISOString() : null, updatedAt: this.updatedAt };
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

  limitedUntil(): Date | null {
    return this.until;
  }

  /** Never shortens an existing limit. Returns the limit now in force. */
  limit(until: Date): Date {
    if (Number.isNaN(until.getTime())) return this.until ?? until; // an invalid time changes nothing
    if (!this.until || until.getTime() > this.until.getTime()) {
      this.until = until;
      this.d.store.settings.set(LIMIT_KEY, until.toISOString());
      this.announce();
    }
    return this.until;
  }

  clearLimit(): void {
    this.until = null;
    this.d.store.settings.set(LIMIT_KEY, '');
    this.announce();
  }

  private announce(): void {
    this.d.events.emit({ type: 'plan.usage', usage: this.view() });
  }
}
