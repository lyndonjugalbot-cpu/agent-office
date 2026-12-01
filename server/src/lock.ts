import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';

export type LockResult = { ok: true; release: () => void } | { ok: false; pid: number };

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

const readPid = (file: string): number | null => {
  try {
    const s = readFileSync(file, 'utf8').trim();
    return /^\d{1,10}$/.test(s) ? Number(s) : null;
  } catch {
    return null;
  }
};

/**
 * A single-instance lock (R39): creates `file` exclusively and writes our pid. A lock held by a live process is
 * refused; a stale one (dead or unreadable pid, or our own pid left by an earlier process) is taken over.
 */
export function acquireLock(
  file: string,
  o: { pid?: number; isAlive?: (pid: number) => boolean } = {},
): LockResult {
  const pid = o.pid ?? process.pid;
  const isAlive = o.isAlive ?? pidAlive;
  let holder: number | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(file, 'wx', 0o600);
      try {
        writeSync(fd, `${pid}\n`);
      } finally {
        closeSync(fd);
      }
      let released = false;
      return {
        ok: true,
        release: () => {
          if (released) return;
          released = true;
          // Only remove the lock if it is still ours.
          if (readPid(file) !== pid) return;
          try {
            unlinkSync(file);
          } catch {
            /* already gone */
          }
        },
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    holder = readPid(file);
    if (holder !== null && holder !== pid && isAlive(holder)) return { ok: false, pid: holder };
    try {
      unlinkSync(file); // stale: take it over
    } catch {
      /* someone else removed it first */
    }
  }
  // Lost the race to another starting process every time.
  return { ok: false, pid: readPid(file) ?? holder ?? 0 };
}
