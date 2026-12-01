import {
  CONCURRENCY_MAX, CONCURRENCY_MIN, DEFAULT_BUDGET_USD, DEFAULT_CONCURRENCY,
  type SettingsPutBody, type SettingsView,
} from '@agent-office/shared';
import type { EventBus } from '../events/bus.js';
import type { Store } from '../store/types.js';
import { readApiKey, writeApiKey } from './api-key.js';
import type { AppPaths } from './paths.js';

export interface SettingsService {
  view(): SettingsView;
  update(b: SettingsPutBody): SettingsView;
  concurrency(): number;
  defaultBudgetUsd(): number;
  apiKey(): string | null;
  markKeyRejected(): void;
}

const KEY_REJECTED = 'apiKeyRejected';

/**
 * Owner settings: the default budget and concurrency live in the store's settings table, the API key in
 * config.json (0600). The key is write-only: nothing here ever returns or emits it.
 */
export function createSettings(d: {
  store: Store;
  paths: AppPaths;
  events: EventBus;
  /** A new key was saved (the rejection flag is already cleared). */
  onApiKeySaved: () => void;
  /** Concurrency or the default budget changed. */
  onLimitsChanged: () => void;
}): SettingsService {
  const { store, paths, events } = d;

  const num = (key: string, fallback: number, ok: (n: number) => boolean): number => {
    const raw = store.settings.get(key);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) && ok(n) ? n : fallback;
  };

  const s: SettingsService = {
    apiKey: () => readApiKey(paths),
    concurrency: () =>
      num('concurrency', DEFAULT_CONCURRENCY, (n) => Number.isInteger(n) && n >= CONCURRENCY_MIN && n <= CONCURRENCY_MAX),
    defaultBudgetUsd: () => num('defaultBudgetUsd', DEFAULT_BUDGET_USD, (n) => n > 0),
    view: () => ({
      apiKeySet: readApiKey(paths) !== null && store.settings.get(KEY_REJECTED) !== '1',
      defaultBudgetUsd: s.defaultBudgetUsd(),
      concurrency: s.concurrency(),
    }),
    update(b) {
      if (b.defaultBudgetUsd !== undefined) store.settings.set('defaultBudgetUsd', String(b.defaultBudgetUsd));
      if (b.concurrency !== undefined) store.settings.set('concurrency', String(b.concurrency));
      if (b.apiKey !== undefined) {
        writeApiKey(paths, b.apiKey);
        store.settings.set(KEY_REJECTED, '0');
      }
      const view = s.view();
      events.emit({ type: 'settings.updated', settings: view });
      if (b.apiKey !== undefined) d.onApiKeySaved();
      if (b.concurrency !== undefined || b.defaultBudgetUsd !== undefined) d.onLimitsChanged();
      return view;
    },
    markKeyRejected() {
      store.settings.set(KEY_REJECTED, '1');
      events.emit({ type: 'settings.updated', settings: s.view() });
    },
  };
  return s;
}
