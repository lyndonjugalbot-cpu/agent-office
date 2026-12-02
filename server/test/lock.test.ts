import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { acquireLock, alreadyRunningMessage, pidAlive } from '../src/lock.js';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lock-'));
  file = join(dir, 'server.lock');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('acquireLock', () => {
  it('takes a fresh lock and writes the pid', () => {
    const l = acquireLock(file, { pid: 4242 });
    expect(l.ok).toBe(true);
    expect(readFileSync(file, 'utf8').trim()).toBe('4242');
  });

  it('refuses while a live process holds it, without changing the file', () => {
    writeFileSync(file, '777\n');
    const l = acquireLock(file, { pid: 4242, isAlive: (p) => p === 777 });
    expect(l).toEqual({ ok: false, pid: 777 });
    expect(readFileSync(file, 'utf8').trim()).toBe('777');
  });

  it('takes over a stale lock (dead pid) and an unparseable one', () => {
    writeFileSync(file, '777\n');
    expect(acquireLock(file, { pid: 4242, isAlive: () => false }).ok).toBe(true);
    expect(readFileSync(file, 'utf8').trim()).toBe('4242');
    writeFileSync(file, 'garbage');
    expect(acquireLock(file, { pid: 4343, isAlive: () => true }).ok).toBe(true);
    expect(readFileSync(file, 'utf8').trim()).toBe('4343');
  });

  it('release removes our lock, is idempotent, and never removes a lock someone else took over', () => {
    const l = acquireLock(file, { pid: 4242 });
    if (!l.ok) throw new Error('expected the lock');
    l.release();
    expect(existsSync(file)).toBe(false);
    l.release();
    const again = acquireLock(file, { pid: 4242 });
    if (!again.ok) throw new Error('expected the lock');
    writeFileSync(file, '9999\n'); // taken over by another process
    again.release();
    expect(readFileSync(file, 'utf8').trim()).toBe('9999');
  });
});

describe('acquireLock races (N1)', () => {
  it('leaves no temp file behind, whether it wins or not', () => {
    expect(acquireLock(file, { pid: 4242 }).ok).toBe(true);
    expect(acquireLock(file, { pid: 4343, isAlive: () => true }).ok).toBe(false);
    expect(readdirSync(dir)).toEqual(['server.lock']);
  });

  it('a fresh empty lock is being written: held, not stale', () => {
    writeFileSync(file, '');
    expect(acquireLock(file, { pid: 4242, isAlive: () => false })).toEqual({ ok: false, pid: null });
    expect(readFileSync(file, 'utf8')).toBe('');
  });

  it('an empty lock older than the grace period is stale and taken over', () => {
    writeFileSync(file, '');
    const old = new Date(Date.now() - 60_000);
    utimesSync(file, old, old);
    expect(acquireLock(file, { pid: 4242, isAlive: () => false }).ok).toBe(true);
    expect(readFileSync(file, 'utf8').trim()).toBe('4242');
  });

  it('two takers of the same stale pid: exactly one wins', () => {
    writeFileSync(file, '777\n');
    const alive = (p: number) => p === 1111 || p === 2222; // the two takers are alive, 777 is dead
    let a: ReturnType<typeof acquireLock> | undefined;
    // B judges 777 dead; before it deletes, A runs its whole takeover and wins.
    const b = acquireLock(file, {
      pid: 2222,
      isAlive: alive,
      beforeTakeover: () => {
        if (!a) a = acquireLock(file, { pid: 1111, isAlive: alive });
      },
    });
    expect(a?.ok).toBe(true);
    expect(b).toEqual({ ok: false, pid: 1111 });
    expect(readFileSync(file, 'utf8').trim()).toBe('1111');
  });
});

describe('alreadyRunningMessage (N2)', () => {
  it('names the pid and says how to clear a stuck lock', () => {
    expect(alreadyRunningMessage(77, '/x/server.lock')).toBe(
      "Agent Office is already running (pid 77). If it isn't, delete /x/server.lock and start again.");
    expect(alreadyRunningMessage(null, '/x/server.lock')).toBe(
      "Agent Office is already running. If it isn't, delete /x/server.lock and start again.");
  });
});

describe('pidAlive', () => {
  it('is true for this process and false for a pid that cannot exist', () => {
    expect(pidAlive(process.pid)).toBe(true);
    expect(pidAlive(2 ** 22 + 12345)).toBe(false);
    expect(pidAlive(0)).toBe(false);
    expect(pidAlive(-1)).toBe(false);
  });
});
