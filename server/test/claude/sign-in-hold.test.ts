import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaudeAuth, type AuthProbe, type AuthReading } from '../../src/claude/auth-status.js';
import { SignInHold } from '../../src/claude/sign-in-hold.js';
import { SIGN_IN_EXPIRED_MESSAGE, SUBSCRIPTION_ONLY_MESSAGE } from '../../src/runner/explain-error.js';

const reading = (state: AuthReading['state']): AuthReading =>
  state === 'signed_in' ? { state, email: 'you@example.com', plan: 'max', expiresAt: null } : { state, email: null, plan: null, expiresAt: null };

let state: AuthReading['state'];
let gate: Promise<void> | null;
let claude: ClaudeAuth;
let hold: SignInHold;
let announce: ReturnType<typeof vi.fn>;
let kick: ReturnType<typeof vi.fn>;
const probe: AuthProbe = () => (gate ?? Promise.resolve()).then(() => reading(state));

beforeEach(async () => {
  state = 'signed_in';
  gate = null;
  announce = vi.fn();
  kick = vi.fn();
  claude = new ClaudeAuth({ probe });
  hold = new SignInHold({ claude, announce: () => announce(), kick: () => kick() });
  await claude.check();
});

describe('SignInHold (R13, R22)', () => {
  it('is open with a good sign-in and nothing held', () => {
    expect(hold.open()).toBe(true);
    expect(hold.held()).toBeNull();
  });

  it('is closed while not signed in', async () => {
    state = 'signed_out';
    await claude.check();
    expect(hold.open()).toBe(false);
    expect(hold.held()).toBeNull();
  });

  it('closes at once on a sign-in failure, and stays closed while the re-check runs', async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    hold.failed(SIGN_IN_EXPIRED_MESSAGE);
    expect(hold.open()).toBe(false);
    release();
    await vi.waitFor(() => expect(hold.held()).toBe(SIGN_IN_EXPIRED_MESSAGE));
    expect(hold.open()).toBe(false);
  });

  it('latches when the re-check still says signed in, says so, and starts nothing', async () => {
    hold.failed(SUBSCRIPTION_ONLY_MESSAGE);
    await vi.waitFor(() => expect(hold.held()).toBe(SUBSCRIPTION_ONLY_MESSAGE));
    expect(hold.open()).toBe(false);
    expect(announce).toHaveBeenCalled();
    expect(kick).not.toHaveBeenCalled();
  });

  it('does not latch when the re-check says signed out: the sign-in itself holds the queue', async () => {
    state = 'signed_out';
    hold.failed(SIGN_IN_EXPIRED_MESSAGE);
    await vi.waitFor(() => expect(claude.status().state).toBe('signed_out'));
    await new Promise((r) => setTimeout(r, 0));
    expect(hold.held()).toBeNull();
    state = 'signed_in';
    await claude.check();
    expect(hold.open()).toBe(true);
  });

  it('a background check that says signed in never clears the latch', async () => {
    hold.failed(SIGN_IN_EXPIRED_MESSAGE);
    await vi.waitFor(() => expect(hold.held()).not.toBeNull());
    await claude.check();
    expect(hold.held()).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(hold.open()).toBe(false);
  });

  it("the owner's check clears the latch when it says signed in, tells clients and starts the queue", async () => {
    hold.failed(SIGN_IN_EXPIRED_MESSAGE);
    await vi.waitFor(() => expect(hold.held()).not.toBeNull());
    announce.mockClear();
    const st = await hold.ownerCheck();
    expect(st.state).toBe('signed_in');
    expect(hold.held()).toBeNull();
    expect(hold.open()).toBe(true);
    expect(announce).toHaveBeenCalled();
    expect(kick).toHaveBeenCalled();
  });

  it("the owner's check that does not say signed in keeps the latch", async () => {
    hold.failed(SIGN_IN_EXPIRED_MESSAGE);
    await vi.waitFor(() => expect(hold.held()).not.toBeNull());
    state = 'unavailable';
    expect((await hold.ownerCheck()).state).toBe('unavailable');
    expect(hold.held()).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(kick).not.toHaveBeenCalled();
  });

  it("the owner's check during a pending re-check waits for it, then checks again and clears", async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    hold.failed(SIGN_IN_EXPIRED_MESSAGE);
    const owner = hold.ownerCheck();
    release();
    gate = null;
    expect((await owner).state).toBe('signed_in');
    expect(hold.held()).toBeNull();
    expect(hold.open()).toBe(true);
  });

  it('a failure that comes while the owner is checking still latches (fails closed)', async () => {
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const owner = hold.ownerCheck();
    hold.failed(SIGN_IN_EXPIRED_MESSAGE);
    release();
    await owner;
    await vi.waitFor(() => expect(hold.held()).toBe(SIGN_IN_EXPIRED_MESSAGE));
    expect(hold.open()).toBe(false);
  });

  it('a throwing announce or kick is logged and changes nothing else', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      announce.mockImplementation(() => { throw new Error('ui down'); });
      kick.mockImplementation(() => { throw new Error('queue down'); });
      hold.failed(SIGN_IN_EXPIRED_MESSAGE);
      await vi.waitFor(() => expect(hold.held()).toBe(SIGN_IN_EXPIRED_MESSAGE));
      expect((await hold.ownerCheck()).state).toBe('signed_in');
      expect(hold.held()).toBeNull();
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
});

describe('SignInHold with the 10-minute re-check', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("the timer's check that finds signed in again does not clear the latch; only the owner's check does", async () => {
    const timed = new ClaudeAuth({ probe });
    const h = new SignInHold({ claude: timed, announce: () => {}, kick: () => kick() });
    timed.start();
    await vi.advanceTimersByTimeAsync(0);
    h.failed(SIGN_IN_EXPIRED_MESSAGE);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.held()).toBe(SIGN_IN_EXPIRED_MESSAGE);
    // The owner signs out and checks: still held, and the 10-minute re-check is armed while signed out.
    state = 'signed_out';
    await h.ownerCheck();
    expect(h.held()).toBe(SIGN_IN_EXPIRED_MESSAGE);
    state = 'signed_in';
    await vi.advanceTimersByTimeAsync(600_000);
    expect(timed.status().state).toBe('signed_in');
    expect(h.held()).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(h.open()).toBe(false);
    await h.ownerCheck();
    expect(h.held()).toBeNull();
    expect(h.open()).toBe(true);
    timed.stop();
  });
});
