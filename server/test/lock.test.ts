import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { acquireLock, pidAlive } from '../src/lock.js';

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

describe('pidAlive', () => {
  it('is true for this process and false for a pid that cannot exist', () => {
    expect(pidAlive(process.pid)).toBe(true);
    expect(pidAlive(2 ** 22 + 12345)).toBe(false);
    expect(pidAlive(0)).toBe(false);
    expect(pidAlive(-1)).toBe(false);
  });
});
