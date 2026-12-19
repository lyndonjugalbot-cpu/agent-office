/** Task id → the task's finishedAt when the owner last opened it while it showed a red marker. */
export type SeenAlerts = Record<number, string>;

const KEY = 'agent-office.seen-alerts';

/** localStorage when the browser allows it (a private window or blocked site data may throw), else null. */
function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The red markers the owner has already opened. Empty when there is no storage or its data is unreadable. */
export function loadSeen(storage: Storage | null = browserStorage()): SeenAlerts {
  try {
    const raw = storage?.getItem(KEY);
    const data: unknown = raw ? JSON.parse(raw) : null;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const out: SeenAlerts = {};
    for (const [k, v] of Object.entries(data)) if (typeof v === 'string' && Number.isInteger(Number(k))) out[Number(k)] = v;
    return out;
  } catch {
    return {};
  }
}

/** Best effort: the markers still work for this session without storage. */
export function saveSeen(seen: SeenAlerts, storage: Storage | null = browserStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(seen));
  } catch {
    // Storage full or blocked: nothing to do.
  }
}
