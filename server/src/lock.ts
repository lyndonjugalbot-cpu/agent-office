import { linkSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';

export type LockResult = { ok: true; release: () => void } | { ok: false; pid: number | null };

/** An empty lock file younger than this is taken to be mid-write by another starting server. */
export const EMPTY_LOCK_GRACE_MS = 5000;
const ATTEMPTS = 5;

/** Whether a process with this pid exists (EPERM means it exists but belongs to someone else). */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function alreadyRunningMessage(pid: number | null, file: string): string {
  return `Agent Office is already running${pid !== null ? ` (pid ${pid})` : ''}. If it isn't, delete ${file} and start again.`;
}

/** The lock's raw text and age, or null when it is gone. */
const readLock = (file: string, now: number): { text: string; ageMs: number } | null => {
  try {
    const text = readFileSync(file, 'utf8');
    return { text, ageMs: now - statSync(file).mtimeMs };
  } catch {
    return null;
  }
};

const parsePid = (text: string): number | null => {
  const s = text.trim();
  return /^\d{1,10}$/.test(s) ? Number(s) : null;
};

const unlinkQuiet = (p: string): void => {
  try {
    unlinkSync(p);
  } catch {
    /* already gone */
  }
};

/**
 * A single-instance lock (R39). The pid is written to `<file>.<pid>.tmp` and hard-linked to `file`, which fails with
 * EEXIST atomically, so the lock never appears half-written. A lock held by a live process is refused. A stale one
 * (dead or unreadable pid, our own pid left by an earlier process, or an empty file older than the grace period) is
 * re-read just before deleting and deleted only if it still holds what was judged stale, so two servers taking over
 * the same stale lock cannot both win. A young empty file counts as held (being written).
 * `beforeTakeover` is a test seam that runs between judging a lock stale and deleting it.
 */
export function acquireLock(
  file: string,
  o: { pid?: number; isAlive?: (pid: number) => boolean; now?: () => number; beforeTakeover?: () => void } = {},
): LockResult {
  const pid = o.pid ?? process.pid;
  const isAlive = o.isAlive ?? pidAlive;
  const now = o.now ?? Date.now;
  const tmp = `${file}.${pid}.tmp`;
  let holder: number | null = null;

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let linked = false;
    try {
      writeFileSync(tmp, `${pid}\n`, { mode: 0o600 });
      linkSync(tmp, file);
      linked = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    } finally {
      unlinkQuiet(tmp);
    }
    if (linked) {
      let released = false;
      return {
        ok: true,
        release: () => {
          if (released) return;
          released = true;
          // Only remove the lock if it is still ours.
          const cur = readLock(file, now());
          if (cur && parsePid(cur.text) === pid) unlinkQuiet(file);
        },
      };
    }

    const seen = readLock(file, now());
    if (!seen) continue; // removed meanwhile: try again
    holder = parsePid(seen.text);
    if (seen.text.trim() === '' && seen.ageMs < EMPTY_LOCK_GRACE_MS) return { ok: false, pid: null };
    if (holder !== null && holder !== pid && isAlive(holder)) return { ok: false, pid: holder };

    // Stale. Delete it only if it still holds exactly what was judged stale.
    o.beforeTakeover?.();
    const again = readLock(file, now());
    if (again && again.text === seen.text) unlinkQuiet(file);
  }
  // Lost the race to other starting servers every time.
  const last = readLock(file, now());
  return { ok: false, pid: last ? parsePid(last.text) : holder };
}
