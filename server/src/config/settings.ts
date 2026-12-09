import {
  CONCURRENCY_MAX, CONCURRENCY_MIN, DEFAULT_BUDGET_USD, DEFAULT_CONCURRENCY,
  type ClaudeView, type SettingsPutBody, type SettingsView,
} from '@agent-office/shared';
import type { EventBus } from '../events/bus.js';
import type { Store } from '../store/types.js';

export interface SettingsService {
  view(): SettingsView;
  update(b: SettingsPutBody): SettingsView;
  concurrency(): number;
  defaultBudgetUsd(): number;
  /** Tells clients the settings view changed (the Claude sign-in status or its hold did). */
  announce(): void;
}

/** Owner settings: the default budget and concurrency live in the store's settings table; the sign-in status comes from ClaudeAuth and the sign-in hold. */
export function createSettings(d: {
  store: Store;
  events: EventBus;
  /** The sign-in status, with the hold that keeps the queue closed (R22). */
  claude: () => ClaudeView;
  /** Concurrency or the default budget changed. */
  onLimitsChanged: () => void;
}): SettingsService {
  const { store, events } = d;

  const num = (key: string, fallback: number, ok: (n: number) => boolean): number => {
    const raw = store.settings.get(key);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) && ok(n) ? n : fallback;
  };

  const s: SettingsService = {
    concurrency: () =>
      num('concurrency', DEFAULT_CONCURRENCY, (n) => Number.isInteger(n) && n >= CONCURRENCY_MIN && n <= CONCURRENCY_MAX),
    defaultBudgetUsd: () => num('defaultBudgetUsd', DEFAULT_BUDGET_USD, (n) => n > 0),
    view: () => ({
      defaultBudgetUsd: s.defaultBudgetUsd(),
      concurrency: s.concurrency(),
      claude: d.claude(),
    }),
    update(b) {
      if (b.defaultBudgetUsd !== undefined) store.settings.set('defaultBudgetUsd', String(b.defaultBudgetUsd));
      if (b.concurrency !== undefined) store.settings.set('concurrency', String(b.concurrency));
      const view = s.view();
      events.emit({ type: 'settings.updated', settings: view });
      if (b.concurrency !== undefined || b.defaultBudgetUsd !== undefined) d.onLimitsChanged();
      return view;
    },
    announce() {
      events.emit({ type: 'settings.updated', settings: s.view() });
    },
  };
  return s;
}
