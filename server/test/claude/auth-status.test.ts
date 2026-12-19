import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ClaudeAuth,
  binaryProbe,
  fakeProbe,
  parseAuthStatus,
  requireSignedIn,
  type AuthProbe,
  type AuthReading,
} from '../../src/claude/auth-status.js';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const sample = (f: string) => readFileSync(join(FIX, 'auth-status', f), 'utf8');
const reading = (state: AuthReading['state']): AuthReading => ({ state, email: null, plan: null, expiresAt: null });

describe('parseAuthStatus', () => {
  it.each([
    ['signed-out.json', { state: 'signed_out', email: null, plan: null, expiresAt: null }],
    ['claude-ai.json', { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null }],
    ['api-key.json', { state: 'wrong_method', email: null, plan: null, expiresAt: null }],
  ])('%s', (f, want) => expect(parseAuthStatus(sample(f))).toEqual(want));
  it.each(['not json', '[]', '{"loggedIn":"yes"}', ''])('%j is unavailable', (s) => expect(parseAuthStatus(s).state).toBe('unavailable'));
  it('keeps only the five fields', () =>
    expect(JSON.stringify(parseAuthStatus(sample('claude-ai.json')))).not.toMatch(/Example Org|example-tier|0000-4000/));
  it('a subscription sign-in without email or plan is still signed in', () =>
    expect(parseAuthStatus('{"loggedIn":true,"authMethod":"claude.ai"}')).toEqual({
      state: 'signed_in', email: null, plan: null, expiresAt: null,
    }));
  it.each([
    ['2026-12-31T00:00:00Z', '2026-12-31T00:00:00.000Z'],
    [1798675200000, '2026-12-31T00:00:00.000Z'],
    [1798675200, '2026-12-31T00:00:00.000Z'],
    ['soon', null],
    [1e20, null],
    [-1e20, null],
  ])('loginExpiresAt %j', (v, want) =>
    expect(parseAuthStatus(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: v })).expiresAt).toBe(want));
});

describe('ClaudeAuth', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const NOW = new Date('2026-12-09T10:00:00.000Z');

  it('starts as unavailable and unchecked', () => {
    const a = new ClaudeAuth({ probe: async () => reading('signed_in') });
    expect(a.status()).toEqual({ state: 'unavailable', email: null, plan: null, expiresAt: null, checkedAt: null });
    expect(a.signedIn()).toBe(false);
  });

  it('runs one check at a time, stamps checkedAt and reports each result', async () => {
    let resolve!: (r: AuthReading) => void;
    const probe = vi.fn<AuthProbe>(() => new Promise((r) => (resolve = r)));
    const onChange = vi.fn();
    const a = new ClaudeAuth({ probe, onChange, now: () => NOW });
    const p1 = a.check();
    const p2 = a.check();
    resolve(reading('signed_in'));
    const [s1, s2] = await Promise.all([p1, p2]);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(s1).toBe(s2);
    expect(s1.checkedAt).toBe(NOW.toISOString());
    expect(a.signedIn()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(s1);
  });

  it('a hanging probe gives unavailable after the timeout, and the next check probes again', async () => {
    const probe = vi.fn<AuthProbe>(() => new Promise(() => {}));
    const a = new ClaudeAuth({ probe });
    const p = a.check();
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await p).state).toBe('unavailable');
    const p2 = a.check();
    expect(probe).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(15_000);
    await p2;
  });

  it('check() without start() arms no recheck timer', async () => {
    const probe = vi.fn<AuthProbe>(async () => reading('signed_out'));
    const a = new ClaudeAuth({ probe });
    await a.check();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('a throwing probe gives unavailable', async () => {
    const a = new ClaudeAuth({ probe: async () => { throw new Error('boom'); } });
    expect((await a.check()).state).toBe('unavailable');
  });

  it('start() checks at once, rechecks every 10 minutes until signed in, and stop() clears the timer', async () => {
    const states: AuthReading['state'][] = ['signed_out', 'signed_out', 'signed_in'];
    const probe = vi.fn<AuthProbe>(async () => reading(states.shift() ?? 'signed_in'));
    const a = new ClaudeAuth({ probe });
    a.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(a.status().state).toBe('signed_out');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(probe).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(probe).toHaveBeenCalledTimes(3);
    expect(a.signedIn()).toBe(true);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(probe).toHaveBeenCalledTimes(3);
    a.stop();
  });

  it('M6: an unavailable result is checked again after 30 s once, then every 10 minutes', async () => {
    const states: AuthReading['state'][] = ['unavailable', 'unavailable', 'unavailable', 'signed_in'];
    const probe = vi.fn<AuthProbe>(async () => reading(states.shift() ?? 'signed_in'));
    const a = new ClaudeAuth({ probe });
    a.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(probe).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(599_999);
    expect(probe).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(probe).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(probe).toHaveBeenCalledTimes(4);
    expect(a.signedIn()).toBe(true);
    a.stop();
  });

  it('M6: after another result, a later unavailable gets its quick retry again', async () => {
    const states: AuthReading['state'][] = ['unavailable', 'signed_out', 'unavailable', 'signed_in'];
    const probe = vi.fn<AuthProbe>(async () => reading(states.shift() ?? 'signed_in'));
    const a = new ClaudeAuth({ probe });
    a.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(probe).toHaveBeenCalledTimes(2); // unavailable, then 30 s later signed_out
    await vi.advanceTimersByTimeAsync(600_000);
    expect(probe).toHaveBeenCalledTimes(3); // unavailable again
    await vi.advanceTimersByTimeAsync(30_000);
    expect(probe).toHaveBeenCalledTimes(4);
    expect(a.signedIn()).toBe(true);
    a.stop();
  });

  it('stop() prevents further timed checks', async () => {
    const probe = vi.fn<AuthProbe>(async () => reading('signed_out'));
    const a = new ClaudeAuth({ probe });
    a.start();
    await vi.advanceTimersByTimeAsync(0);
    a.stop();
    await vi.advanceTimersByTimeAsync(1_200_000);
    expect(probe).toHaveBeenCalledTimes(1);
  });
});

describe('fakeProbe', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ao-fake-')); });
  const file = () => join(dir, 'fake-auth');

  it('is signed in as you@example.com on max when unset', async () =>
    expect(await fakeProbe({ envValue: undefined, overrideFile: file() })()).toEqual({
      state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null,
    }));
  it('signed_out gives nulls', async () =>
    expect(await fakeProbe({ envValue: 'signed_out', overrideFile: file() })()).toEqual(reading('signed_out')));
  it('an override file beats the env value', async () => {
    writeFileSync(file(), 'wrong_method\n');
    expect((await fakeProbe({ envValue: 'signed_out', overrideFile: file() })()).state).toBe('wrong_method');
  });
  it('an override file holding nonsense is ignored', async () => {
    writeFileSync(file(), 'nonsense');
    expect((await fakeProbe({ envValue: 'signed_out', overrideFile: file() })()).state).toBe('signed_out');
  });
  it('rejects a bad env value at construction', () =>
    expect(() => fakeProbe({ envValue: 'maybe', overrideFile: file() })).toThrow(
      'AGENT_OFFICE_FAKE_AUTH must be one of signed_in, signed_out, wrong_method, unavailable.',
    ));
});

describe('binaryProbe', () => {
  it('is unavailable without a binary', async () =>
    expect((await binaryProbe('/x', null)()).state).toBe('unavailable'));
  it('parses stdout even when the process exits non-zero', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ao-bin-'));
    const script = join(dir, 'fake-claude.sh');
    writeFileSync(script, '#!/bin/sh\necho \'{"loggedIn":false,"authMethod":"none"}\'\nexit 1\n');
    chmodSync(script, 0o755);
    expect((await binaryProbe(dir, script)()).state).toBe('signed_out');
  });
  it('an out-of-range expiry does not throw', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ao-bin-'));
    const script = join(dir, 'fake-claude.sh');
    writeFileSync(script, '#!/bin/sh\necho \'{"loggedIn":true,"authMethod":"claude.ai","loginExpiresAt":1e20}\'\n');
    chmodSync(script, 0o755);
    expect(await binaryProbe(dir, script)()).toEqual({ state: 'signed_in', email: null, plan: null, expiresAt: null });
  });
  it('is unavailable when the binary cannot be spawned', async () =>
    expect((await binaryProbe('/x', '/nonexistent/claude')()).state).toBe('unavailable'));
});

describe('requireSignedIn', () => {
  it('resolves the reading when signed in', async () =>
    expect(await requireSignedIn(async () => reading('signed_in'))).toEqual(reading('signed_in')));
  it('signed_out is refused', async () =>
    await expect(requireSignedIn(async () => reading('signed_out'))).rejects.toThrow(/^Sign in to Claude first: run pnpm claude-login\./));
  it('wrong_method is refused', async () =>
    await expect(requireSignedIn(async () => reading('wrong_method'))).rejects.toThrow(
      'This sign-in bills the API. Sign out, then sign in with your Claude subscription: pnpm claude-logout, then pnpm claude-login.',
    ));
  it('unavailable is refused', async () =>
    await expect(requireSignedIn(async () => reading('unavailable'))).rejects.toThrow(
      "Couldn't check the Claude sign-in. Run pnpm claude-login, or try again.",
    ));
});
