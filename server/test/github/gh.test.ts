import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubError, GH_MISSING, pullUrl, type GitHubProblem } from '../../src/github/client.js';
import { GhClient } from '../../src/github/gh.js';

const STAND_IN = fileURLToPath(new URL('./stand-in-gh.mjs', import.meta.url));
const SHA = 'a'.repeat(40);
const BASE = 'b'.repeat(40);

interface Answer { match: string; out?: unknown; outFile?: string; err?: string; code?: number; hang?: boolean }
interface Call { args: string[]; stdin: string | null; cwd: string; pid: number; env: Record<string, string> }

// Each test starts a program, which a busy computer can hold up. A real hang still fails: gh itself gets 30 seconds.
vi.setConfig({ testTimeout: 20_000 });

let dir: string;
let gh: GhClient;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ao-gh-')));
  vi.stubEnv('STAND_IN_LOG', join(dir, 'log'));
  vi.stubEnv('STAND_IN_ANSWERS', join(dir, 'answers'));
  writeFileSync(join(dir, 'log'), '');
  gh = new GhClient({ bin: () => STAND_IN, cwd: dir });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const answers = (...a: Answer[]): void => writeFileSync(join(dir, 'answers'), JSON.stringify(a));
const calls = (): Call[] => readFileSync(join(dir, 'log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Call);
const args = (): string[][] => calls().map((c) => c.args);
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const problem = async (p: Promise<unknown>): Promise<{ kind: GitHubProblem; message: string }> => {
  const e = await p.then(() => { throw new Error('it worked'); }, (x: unknown) => x);
  expect(e).toBeInstanceOf(GitHubError);
  const { kind, message } = e as GitHubError;
  return { kind, message };
};

/** As the real API answers, cut to what is used and a little more. */
const apiPull = (o: Record<string, unknown> = {}) => ({
  number: 7, title: 'Add a cart', draft: false, state: 'open', merged_at: null, created_at: '2027-01-01T21:00:48Z', updated_at: '2027-01-02T08:00:00Z',
  author_association: 'OWNER', user: { login: 'ada', type: 'User' }, head: { sha: SHA, label: 'ada:cart' }, base: { sha: BASE, label: 'ada:develop' },
  body: 'Adds it.', additions: 10, deletions: 2, changed_files: 3, ...o,
});
const pull = {
  number: 7, title: 'Add a cart', author: 'ada', bot: false, association: 'OWNER', draft: false, state: 'open',
  createdAt: '2027-01-01T21:00:48.000Z', updatedAt: '2027-01-02T08:00:00.000Z', headSha: SHA,
};

describe('asking GitHub', () => {
  it('who is signed in', async () => {
    answers({ match: 'user', out: { login: 'ada', id: 1 } });
    expect(await gh.me()).toBe('ada');
    expect(args()).toEqual([['api', '--hostname', 'github.com', 'user']]);
  });
  it('one page of pull requests, in our own words', async () => {
    answers({ match: 'pulls', out: [
      apiPull(), apiPull({ number: 8, state: 'closed', merged_at: '2027-01-02T07:00:00Z' }), apiPull({ number: 9, state: 'closed', draft: true }),
      apiPull({ number: 10, user: { login: 'helper[bot]', type: 'Bot' }, author_association: 'CONTRIBUTOR' }), apiPull({ number: 11, user: null }),
    ] });
    expect(await gh.pulls('acme/shop', { state: 'all', sort: 'updated', page: 2 })).toEqual([
      pull, { ...pull, number: 8, state: 'merged' }, { ...pull, number: 9, state: 'closed', draft: true },
      { ...pull, number: 10, author: 'helper[bot]', bot: true, association: 'CONTRIBUTOR' }, { ...pull, number: 11, author: 'ghost' },
    ]);
    await gh.pulls('acme/shop', { state: 'open', sort: 'created', page: 1 });
    expect(args()).toEqual([
      ['api', '--hostname', 'github.com', 'repos/acme/shop/pulls?state=all&sort=updated&direction=desc&per_page=100&page=2'],
      ['api', '--hostname', 'github.com', 'repos/acme/shop/pulls?state=open&sort=created&direction=desc&per_page=100&page=1'],
    ]);
  });
  it('one pull request, also when its fork is gone', async () => {
    answers({ match: 'pulls/7', out: apiPull({ body: null, head: { sha: SHA, label: null, ref: 'cart', repo: null } }) });
    expect(await gh.pull('acme/shop', 7)).toEqual({ ...pull, body: '', base: 'ada:develop', baseSha: BASE, head: 'cart', additions: 10, deletions: 2, changedFiles: 3 });
    expect(args()).toEqual([['api', '--hostname', 'github.com', 'repos/acme/shop/pulls/7']]);
  });
  it('every changed file, page by page', async () => {
    const file = (i: number) => ({ filename: `f${i}.ts`, status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+x' });
    const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => file(from + i));
    answers(
      { match: 'page=3', out: [...page(200, 49), { filename: 'new name.png', previous_filename: 'old.png', status: 'renamed', additions: 0, deletions: 0 }] },
      { match: 'page=2', out: page(100, 100) }, { match: 'page=1', out: page(0, 100) },
    );
    const files = await gh.files('acme/shop', 7);
    expect(files).toHaveLength(250);
    expect(files[0]).toEqual({ path: 'f0.ts', was: null, status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+x' });
    expect(files[249]).toEqual({ path: 'new name.png', was: 'old.png', status: 'renamed', additions: 0, deletions: 0, patch: null });
    expect(args().map((a) => a[3])).toEqual([1, 2, 3].map((n) => `repos/acme/shop/pulls/7/files?per_page=100&page=${n}`));
  });
  it('the changed files of an earlier version', async () => {
    answers({ match: 'compare', out: { files: [{ filename: 'a.ts', status: 'added', additions: 1, deletions: 0, patch: '+a' }] } }, { match: 'x', out: {} });
    expect(await gh.compare('acme/shop', BASE, SHA)).toEqual([{ path: 'a.ts', was: null, status: 'added', additions: 1, deletions: 0, patch: '+a' }]);
    expect(args()).toEqual([['api', '--hostname', 'github.com', `repos/acme/shop/compare/${BASE}...${SHA}`]]);
  });
  it('runs it away from any project, without what could point it elsewhere, and quietly', async () => {
    for (const name of ['GH_HOST', 'GH_REPO', 'GH_DEBUG', 'GH_PAGER', 'GH_BROWSER', 'GH_FORCE_TTY', 'ANTHROPIC_API_KEY']) vi.stubEnv(name, 'x');
    answers({ match: 'user', out: { login: 'ada' } });
    await gh.me();
    const [{ cwd, env }] = calls() as [Call];
    expect(cwd).toBe(dir);
    for (const name of ['GH_HOST', 'GH_REPO', 'GH_DEBUG', 'GH_PAGER', 'GH_BROWSER', 'GH_FORCE_TTY', 'ANTHROPIC_API_KEY']) expect(env[name], name).toBeUndefined();
    expect(env).toMatchObject({ GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: '0', NO_COLOR: '1' });
  });
  it('starts nothing for a repo, number or version that isn\'t one', async () => {
    const repos = ['acme', 'acme/', '/shop', 'acme/shop/x', 'acme/..', 'acme/.', '-x/shop', 'a b/shop', 'acme/shop?x=1', 'acme/shop\n', '../../user'];
    for (const repo of repos) await expect(gh.pull(repo, 7), repo).rejects.toThrow();
    for (const n of [0, -1, 1.5, NaN]) await expect(gh.pull('acme/shop', n), String(n)).rejects.toThrow();
    for (const sha of ['main', '', 'a'.repeat(39), `${SHA}/x`, 'A'.repeat(40)]) {
      await expect(gh.compare('acme/shop', sha, SHA), sha).rejects.toThrow();
      await expect(gh.code('acme/shop', sha, new Writable()), sha).rejects.toThrow();
    }
    expect(calls()).toEqual([]);
  });
});

/** Recorded from gh 2.102.0. Written by hand, so not checked against GitHub: the rate limits, the 5xx and the refusal. */
const ERRORS: [string, Answer, GitHubProblem][] = [
  ['not there', { match: '', out: '{"message":"Not Found","documentation_url":"https://docs.github.com/rest","status":"404"}', err: 'gh: Not Found (HTTP 404)\n', code: 1 }, 'no_access'],
  ['not there, without a reason', { match: '', out: '404: Not Found', err: 'gh: HTTP 404\n', code: 1 }, 'no_access'],
  ['nobody signed in', { match: '', err: 'To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.\n', code: 4 }, 'signed_out'],
  ['a sign-in that ended', { match: '', out: '{"message":"Bad credentials","status":"401"}', err: 'gh: Bad credentials (HTTP 401)\n', code: 1 }, 'signed_out'],
  ['no network', { match: '', err: 'Get "https://api.github.com/user": proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused\n', code: 1 }, 'unreachable'],
  ['no access', { match: '', out: '{"message":"Resource protected by organization SAML enforcement."}', err: 'gh: Resource protected by organization SAML enforcement. (HTTP 403)\n', code: 1 }, 'no_access'],
  ['too many questions', { match: '', out: '{"message":"API rate limit exceeded for user ID 1."}', err: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)\n', code: 1 }, 'unreachable'],
  ['too many at once', { match: '', out: '{"message":"You have exceeded a secondary rate limit."}', err: 'gh: You have exceeded a secondary rate limit. (HTTP 429)\n', code: 1 }, 'unreachable'],
  ['GitHub is down', { match: '', out: '{"message":"Server Error"}', err: 'gh: Server Error (HTTP 502)\n', code: 1 }, 'unreachable'],
  ['an answer that isn\'t one', { match: '', out: '<html>' }, 'unreachable'],
];
describe('when it goes wrong', () => {
  it.each(ERRORS)('%s', async (_name, answer, kind) => {
    answers(answer);
    expect((await problem(gh.pulls('acme/shop', { state: 'all', sort: 'updated', page: 1 }))).kind).toBe(kind);
  });
  it('the tool is missing, or can\'t be started', async () => {
    expect(await problem(new GhClient({ bin: () => null, cwd: dir }).me())).toEqual({ kind: 'missing', message: GH_MISSING });
    expect(await problem(new GhClient({ bin: () => join(dir, 'nope'), cwd: dir }).me())).toEqual({ kind: 'missing', message: GH_MISSING });
  });
  it('says which repo it couldn\'t open', async () => {
    answers(ERRORS[0]![1]);
    expect((await problem(gh.pull('acme/shop', 7))).message).toBe("GitHub says acme/shop doesn't exist, or that your account can't open it.");
  });
  it('gives up after its time, and ends the program', async () => {
    answers({ match: '', hang: true });
    expect((await problem(new GhClient({ bin: () => STAND_IN, cwd: dir, timeoutMs: 1_500 }).me())).kind).toBe('unreachable');
    await vi.waitFor(() => expect(alive(calls()[0]!.pid)).toBe(false));
  });
  it('a stop ends the program and stays a stop', async () => {
    answers({ match: '', hang: true });
    const stop = new AbortController();
    const asked = gh.me(stop.signal).catch((e: unknown) => e);
    await vi.waitFor(() => expect(calls()).toHaveLength(1), { timeout: 5_000 });
    stop.abort();
    expect(await asked).toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(alive(calls()[0]!.pid)).toBe(false));
  });
});

describe('the code', () => {
  const sink = () => {
    const chunks: Buffer[] = [];
    const into = new Writable({ write(c: Buffer, _e, done) { chunks.push(c); done(); } });
    return { into, text: () => Buffer.concat(chunks) };
  };
  it('streams as it is', async () => {
    const bytes = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251));
    writeFileSync(join(dir, 'code.tgz'), bytes);
    answers({ match: 'tarball', outFile: join(dir, 'code.tgz') });
    const { into, text } = sink();
    await gh.code('acme/shop', SHA, into);
    expect(text().equals(bytes)).toBe(true);
    expect(args()).toEqual([['api', '--hostname', 'github.com', `repos/acme/shop/tarball/${SHA}`]]);
  });
  it('fails when GitHub stops halfway, whatever had arrived', async () => {
    writeFileSync(join(dir, 'code.tgz'), 'half');
    answers({ match: 'tarball', outFile: join(dir, 'code.tgz'), err: 'gh: HTTP 404\n', code: 1 });
    expect((await problem(gh.code('acme/shop', SHA, sink().into))).kind).toBe('no_access');
  });
  it('a stop ends the program', async () => {
    answers({ match: 'tarball', out: 'some', hang: true });
    const stop = new AbortController();
    const asked = gh.code('acme/shop', SHA, sink().into, stop.signal).catch((e: unknown) => e);
    await vi.waitFor(() => expect(calls()).toHaveLength(1), { timeout: 5_000 });
    stop.abort();
    expect(await asked).toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(alive(calls()[0]!.pid)).toBe(false));
  });
  it('a place that can\'t take it ends the program too', async () => {
    answers({ match: 'tarball', out: 'some', hang: true });
    const into = new Writable({ write: (_c, _e, done) => done(new Error('disk full')) });
    await expect(gh.code('acme/shop', SHA, into)).rejects.toThrow('disk full');
    await vi.waitFor(() => expect(alive(calls()[0]!.pid)).toBe(false));
  });
});

describe('a comment', () => {
  it('goes in as it is, never as an argument, and gives its address', async () => {
    const text = 'Looks "good".\n\n`$(rm -rf ~)` and \'quotes\' \\ and é 🎉\n--method DELETE';
    answers({ match: 'comments', out: { html_url: 'https://github.com/acme/shop/pull/7#issuecomment-1' } });
    expect(await gh.comment('acme/shop', 7, text)).toBe('https://github.com/acme/shop/pull/7#issuecomment-1');
    const [call] = calls() as [Call];
    expect(call.args).toEqual(['api', '--hostname', 'github.com', '--method', 'POST', 'repos/acme/shop/issues/7/comments', '--input', '-']);
    expect(JSON.parse(call.stdin!)).toEqual({ body: text });
  });
  it('an address somewhere else isn\'t passed on', async () => {
    answers({ match: 'comments', out: { html_url: 'javascript:alert(1)' } });
    expect(await gh.comment('acme/shop', 7, 'x')).toBe(pullUrl('acme/shop', 7));
  });
  it('says why GitHub refused it', async () => {
    answers({ match: 'comments', out: '{"message":"Unable to create comment because issue is locked."}', err: 'gh: Unable to create comment because issue is locked. (HTTP 403)\n', code: 1 });
    expect(await problem(gh.comment('acme/shop', 7, 'x'))).toEqual({ kind: 'refused', message: 'GitHub refused this: Unable to create comment because issue is locked.' });
  });
});

describe('signing in', () => {
  // Both are gh's own words: the second when it could also put the code on the clipboard.
  it.each([
    '! First copy your one-time code: AB12-CD34\nOpen this URL to continue in your web browser: https://github.com/login/device\n',
    '! One-time code (AB12-CD34) copied to clipboard\nOpen this URL to continue in your web browser: https://github.com/login/device\n',
  ])('shows the code, and is done when GitHub confirms it', async (err) => {
    answers({ match: 'auth login', err });
    const shown = vi.fn();
    await gh.signIn(shown, new AbortController().signal);
    expect(shown.mock.calls).toEqual([['AB12-CD34', 'https://github.com/login/device']]);
    expect(args()).toEqual([['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web']]);
  });
  it('says what went wrong', async () => {
    answers({ match: 'auth login', err: '! First copy your one-time code: AB12-CD34\nfailed to authenticate via web browser: This device code has expired.\n', code: 1 });
    expect((await problem(gh.signIn(() => {}, new AbortController().signal))).message).toBe("The sign-in didn't work: failed to authenticate via web browser: This device code has expired.");
  });
  it('a stop ends the program', async () => {
    answers({ match: 'auth login', err: '! First copy your one-time code: AB12-CD34\n', hang: true });
    const stop = new AbortController();
    const shown = vi.fn();
    const asked = gh.signIn(shown, stop.signal).catch((e: unknown) => e);
    await vi.waitFor(() => expect(shown).toHaveBeenCalled(), { timeout: 5_000 });
    stop.abort();
    expect(await asked).toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(alive(calls()[0]!.pid)).toBe(false));
  });
});
