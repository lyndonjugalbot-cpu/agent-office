import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AbortError } from '../../src/errors.js';
import { GitHubAccount } from '../../src/github/account.js';
import { GH_MISSING, GitHubError, SIGNED_OUT, UNREACHABLE, type GitHub } from '../../src/github/client.js';

const URL_ = 'https://github.com/login/device';
const signedOut = () => new GitHubError('signed_out', SIGNED_OUT);

/** GitHub with an account that a test sets, and a sign-in that a test ends. */
class Stub {
  who: string | Error = 'ada';
  asked = 0;
  wait: Promise<void> | null = null;
  begun = 0;
  ended: string[] = [];
  show = true;
  finish: (e?: Error) => void = () => {};
  readonly github = {
    me: async () => {
      this.asked++;
      await this.wait;
      if (this.who instanceof Error) throw this.who;
      return this.who;
    },
    signIn: (onCode: (code: string, url: string) => void, signal: AbortSignal) => {
      this.begun++;
      if (this.show) setTimeout(() => onCode(`CODE-000${this.begun}`, URL_), 0);
      return new Promise<void>((resolve, reject) => {
        this.finish = (e) => (e ? reject(e) : resolve());
        signal.addEventListener('abort', () => {
          this.ended.push('aborted');
          reject(new AbortError('Stopped'));
        });
      });
    },
  } as unknown as GitHub;
}

let s: Stub;
let now: number;
let changes: string[];
let account: GitHubAccount;
const make = (o: { signInMs?: number } = {}) =>
  new GitHubAccount({ github: s.github, now: () => new Date(now), onChange: () => changes.push(account.status().state), ...o });
beforeEach(() => {
  s = new Stub();
  now = Date.parse('2027-01-02T10:00:00Z');
  changes = [];
  account = make();
});
afterEach(() => account.stop());
const nothing = { code: null, url: null, error: null };

describe('who is signed in to GitHub', () => {
  it('is unknown until it was asked', async () => {
    expect(account.status()).toEqual({ state: 'unknown', login: null, ...nothing });
    expect(await account.check()).toEqual({ state: 'signed_in', login: 'ada', ...nothing });
    expect(account.status().login).toBe('ada');
    expect(changes).toEqual(['signed_in']);
    await account.check();
    expect(changes).toHaveLength(1); // nothing new to tell
  });
  it('says signed out, and when the tool is missing', async () => {
    s.who = signedOut();
    expect(await account.check()).toMatchObject({ state: 'signed_out', login: null });
    s.who = new GitHubError('missing', GH_MISSING);
    expect(await account.check()).toMatchObject({ state: 'missing', login: null });
  });
  it('keeps the name it knows when GitHub can\'t be reached', async () => {
    await account.check();
    s.who = new GitHubError('unreachable', UNREACHABLE);
    expect(await account.check()).toMatchObject({ state: 'unreachable', login: 'ada' });
  });
  it('asks once for two checks at the same time', async () => {
    await Promise.all([account.check(), account.check(), account.login()]);
    expect(s.asked).toBe(1);
  });
  it('asks for the name again after 10 minutes, and after GitHub said nobody is signed in', async () => {
    expect(await account.login()).toBe('ada');
    now += 9 * 60_000;
    expect(await account.login()).toBe('ada');
    expect(s.asked).toBe(1);
    now += 2 * 60_000;
    s.who = 'bob';
    expect(await account.login()).toBe('bob');
    expect(s.asked).toBe(2);
    account.failed(new GitHubError('unreachable', UNREACHABLE)); // says nothing about the account
    expect(await account.login()).toBe('bob');
    expect(s.asked).toBe(2);
    account.failed(signedOut());
    expect(account.status()).toMatchObject({ state: 'signed_out', login: null });
    s.who = signedOut();
    await expect(account.login()).rejects.toMatchObject({ kind: 'signed_out' });
    expect(s.asked).toBe(3);
  });
  it('a check that was stopped leaves the answer alone', async () => {
    await account.check();
    s.who = new AbortError('Stopped');
    await expect(account.check()).rejects.toThrow('Stopped');
    expect(account.status()).toMatchObject({ state: 'signed_in', login: 'ada' });
  });
});

describe('signing in', () => {
  beforeEach(() => void (s.who = signedOut()));
  const settled = () => vi.waitFor(() => expect(account.status().state).not.toBe('signing_in'));

  it('shows the code, then who signed in', async () => {
    expect(await account.signIn()).toEqual({ state: 'signing_in', login: null, code: 'CODE-0001', url: URL_, error: null });
    // Looking at the state meanwhile doesn't take the code away.
    expect(await account.check()).toMatchObject({ state: 'signing_in', code: 'CODE-0001' });
    s.who = 'ada';
    s.finish();
    await settled();
    expect(account.status()).toEqual({ state: 'signed_in', login: 'ada', ...nothing });
    expect(changes.at(-1)).toBe('signed_in');
  });
  it('has nothing to do when somebody signed in meanwhile', async () => {
    s.who = 'ada';
    expect(await account.signIn()).toMatchObject({ state: 'signed_in', login: 'ada', code: null });
    expect(s.begun).toBe(0);
  });
  it('gives the same code to a second press', async () => {
    const [a, b] = await Promise.all([account.signIn(), account.signIn()]);
    const c = await account.signIn();
    expect([a.code, b.code, c.code]).toEqual(['CODE-0001', 'CODE-0001', 'CODE-0001']);
    expect(s.begun).toBe(1);
  });
  it('can be cancelled, and started again', async () => {
    await account.signIn();
    expect(account.cancelSignIn()).toEqual({ state: 'signed_out', login: null, ...nothing });
    expect(s.ended).toEqual(['aborted']);
    expect((await account.signIn()).code).toBe('CODE-0002');
    // The end of the first one doesn't touch the second.
    await new Promise((r) => setTimeout(r, 5));
    expect(account.status()).toMatchObject({ state: 'signing_in', code: 'CODE-0002' });
  });
  it('ends by itself when nobody types the code', async () => {
    account = make({ signInMs: 20 });
    await account.signIn();
    await settled();
    expect(account.status()).toEqual({ state: 'signed_out', login: null, code: null, url: null, error: 'Nobody typed the code in time. Try again.' });
    expect(s.ended).toEqual(['aborted']);
  });
  it('says why it didn\'t work, until the next try', async () => {
    await account.signIn();
    s.finish(new GitHubError('refused', "The sign-in didn't work: the code expired"));
    await settled();
    expect(account.status()).toMatchObject({ state: 'signed_out', code: null, error: "The sign-in didn't work: the code expired" });
    expect(await account.check()).toMatchObject({ state: 'signed_out', error: "The sign-in didn't work: the code expired" });
    expect(await account.signIn()).toMatchObject({ state: 'signing_in', error: null });
  });
  it('answers with the error when it ends before there is a code', async () => {
    s.show = false;
    const started = account.signIn();
    await vi.waitFor(() => expect(s.begun).toBe(1));
    s.finish(new GitHubError('missing', GH_MISSING));
    expect(await started).toMatchObject({ state: 'missing', error: GH_MISSING });
  });
  it('ends with the app', async () => {
    await account.signIn();
    account.stop();
    expect(s.ended).toEqual(['aborted']);
    const seen = changes.length;
    await new Promise((r) => setTimeout(r, 5));
    expect(changes).toHaveLength(seen);
  });
});
