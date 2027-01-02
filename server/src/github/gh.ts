import { spawn } from 'node:child_process';
import type { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AbortError } from '../errors.js';
import { cleanEnv } from '../providers/status.js';
import {
  DEVICE_URL, GH_MISSING, GitHubError, noAccess, pullUrl, PULLS_PAGE, SIGNED_OUT, UNREACHABLE,
  type ChangedFile, type GitHub, type GitHubPull, type PullDetail,
} from './client.js';

const TIMEOUT_MS = 60_000;
const OUTPUT_MAX = 128 * 1024 * 1024;
const MESSAGES_MAX = 64 * 1024;
/** GitHub lists this many changed files of a pull request at most. */
const FILES_PAGES = 30;
/** gh's own exit code for "nobody is signed in". */
const SIGNED_OUT_CODE = 4;

/** What could send gh elsewhere, or make it talk more. */
const DROPPED = ['GH_HOST', 'GH_REPO', 'GH_DEBUG', 'GH_PAGER', 'GH_BROWSER', 'GH_FORCE_TTY', 'DEBUG'];

function ghEnv(): NodeJS.ProcessEnv {
  const env = cleanEnv();
  for (const k of Object.keys(env)) if (DROPPED.includes(k) || k.startsWith('ANTHROPIC_') || k.endsWith('_API_KEY')) delete env[k];
  return { ...env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: '0', NO_COLOR: '1' };
}

const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
/** Whether it can be a repo's name on GitHub, so it can go into an address. */
export const isRepo = (repo: string): boolean => REPO.test(repo) && !repo.endsWith('\n') && !['.', '..'].includes(repo.split('/')[1]!);
const checkRepo = (repo: string): string => {
  if (!isRepo(repo)) throw new Error(`Not a repo: ${JSON.stringify(repo)}`);
  return repo;
};
const checkNumber = (n: number): number => {
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Not a pull request number: ${n}`);
  return n;
};
const checkSha = (sha: string): string => {
  if (!/^[0-9a-f]{40,64}$/.test(sha) || sha.endsWith('\n')) throw new Error(`Not a version: ${JSON.stringify(sha)}`);
  return sha;
};

interface ApiPull {
  number: number; title: string; draft?: boolean; state: string; merged_at: string | null; created_at: string; updated_at: string;
  author_association?: string; user: { login: string; type?: string } | null;
  head: { sha: string; label?: string | null; ref?: string }; base: { sha: string; label?: string | null; ref?: string };
  body?: string | null; additions?: number; deletions?: number; changed_files?: number;
}
interface ApiFile { filename: string; previous_filename?: string; status: string; additions: number; deletions: number; patch?: string }

const toPull = (p: ApiPull): GitHubPull => ({
  number: p.number, title: p.title,
  // An account that was deleted: GitHub shows it as "ghost".
  author: p.user?.login ?? 'ghost', bot: p.user?.type === 'Bot', association: p.author_association ?? 'NONE',
  draft: p.draft ?? false, state: p.merged_at ? 'merged' : p.state === 'open' ? 'open' : 'closed',
  createdAt: new Date(p.created_at).toISOString(), updatedAt: new Date(p.updated_at).toISOString(), headSha: p.head.sha,
});
const toFile = (f: ApiFile): ChangedFile => ({
  path: f.filename, was: f.previous_filename ?? null, status: f.status, additions: f.additions, deletions: f.deletions, patch: f.patch ?? null,
});

interface Ended { code: number | null; out: string; err: string }

/** GitHub through its own free tool, which holds the sign-in. This is the only place that starts it (GitHub trigger spec §9). */
export class GhClient implements GitHub {
  constructor(private readonly d: {
    bin: () => string | null;
    /** Where it runs: never a project, whose git settings agents can change. */
    cwd: string;
    timeoutMs?: number;
  }) {}

  async me(signal?: AbortSignal): Promise<string> {
    return (await this.ask<{ login: string }>('user', { repo: null, signal })).login;
  }

  async pulls(repo: string, o: { state: 'all' | 'open'; sort: 'updated' | 'created'; page: number }, signal?: AbortSignal): Promise<GitHubPull[]> {
    const q = `state=${o.state}&sort=${o.sort}&direction=desc&per_page=${PULLS_PAGE}&page=${o.page}`;
    return this.ask(`repos/${checkRepo(repo)}/pulls?${q}`, { repo, signal }, (r: ApiPull[]) => r.map(toPull));
  }

  async pull(repo: string, number: number, signal?: AbortSignal): Promise<PullDetail> {
    return this.ask(`repos/${checkRepo(repo)}/pulls/${checkNumber(number)}`, { repo, signal }, (p: ApiPull) => ({
      ...toPull(p), body: p.body ?? '', base: p.base.label ?? p.base.ref ?? '', baseSha: p.base.sha, head: p.head.label ?? p.head.ref ?? '',
      additions: p.additions ?? 0, deletions: p.deletions ?? 0, changedFiles: p.changed_files ?? 0,
    }));
  }

  async files(repo: string, number: number, signal?: AbortSignal): Promise<ChangedFile[]> {
    const path = `repos/${checkRepo(repo)}/pulls/${checkNumber(number)}/files`;
    const files: ChangedFile[] = [];
    for (let page = 1; page <= FILES_PAGES; page++) {
      const some = await this.ask(`${path}?per_page=100&page=${page}`, { repo, signal }, (r: ApiFile[]) => r.map(toFile));
      files.push(...some);
      if (some.length < 100) break;
    }
    return files;
  }

  async compare(repo: string, baseSha: string, headSha: string, signal?: AbortSignal): Promise<ChangedFile[]> {
    const path = `repos/${checkRepo(repo)}/compare/${checkSha(baseSha)}...${checkSha(headSha)}`;
    return this.ask(path, { repo, signal }, (r: { files?: ApiFile[] }) => (r.files ?? []).map(toFile));
  }

  async code(repo: string, sha: string, into: Writable, signal?: AbortSignal): Promise<void> {
    const r = await this.run(['api', '--hostname', 'github.com', `repos/${checkRepo(repo)}/tarball/${checkSha(sha)}`], { into, signal, timeoutMs: null });
    if (r.code !== 0) throw this.explain(r, repo);
  }

  async comment(repo: string, number: number, text: string): Promise<string> {
    const path = `repos/${checkRepo(repo)}/issues/${checkNumber(number)}/comments`;
    const r = await this.run(['api', '--hostname', 'github.com', '--method', 'POST', path, '--input', '-'], { stdin: JSON.stringify({ body: text }) });
    if (r.code !== 0) throw this.explain(r, repo, true);
    const url = read<{ html_url?: unknown }>(r.out)?.html_url;
    // It becomes a link in the app, so it is only ever one to GitHub.
    return typeof url === 'string' && url.startsWith('https://github.com/') ? url : pullUrl(repo, number);
  }

  async signIn(onCode: (code: string, url: string) => void, signal: AbortSignal): Promise<void> {
    let shown = false;
    const onText = (all: string): void => {
      const code = shown ? undefined : /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/.exec(all)?.[0];
      if (!code) return;
      shown = true;
      onCode(code, DEVICE_URL);
    };
    const r = await this.run(['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'], { signal, onText, timeoutMs: null });
    if (r.code !== 0) throw new GitHubError('refused', `The sign-in didn't work: ${lastLine(r.err) ?? 'GitHub gave no reason.'}`);
  }

  private async ask<T, R = T>(path: string, o: { repo: string | null; signal?: AbortSignal | undefined }, read_: (answer: T) => R = (a) => a as unknown as R): Promise<R> {
    const r = await this.run(['api', '--hostname', 'github.com', path], { signal: o.signal });
    if (r.code !== 0) throw this.explain(r, o.repo);
    try {
      return read_(JSON.parse(r.out) as T);
    } catch {
      throw new GitHubError('unreachable', UNREACHABLE); // a page from something in between, such as a hotel's network
    }
  }

  /** What a bad ending means. gh puts the HTTP status in its message and GitHub's answer on its output. */
  private explain(r: Ended, repo: string | null, writing = false): GitHubError {
    if (r.code === SIGNED_OUT_CODE) return new GitHubError('signed_out', SIGNED_OUT);
    const status = Number(/\bHTTP (\d{3})\b/.exec(r.err)?.[1] ?? 0);
    const reason = read<{ message?: unknown }>(r.out)?.message;
    const limited = (status === 403 || status === 429) && /rate limit/i.test(`${String(reason)} ${r.err}`);
    if (status === 401) return new GitHubError('signed_out', SIGNED_OUT);
    if (status === 0 || status >= 500 || limited || status === 429) return new GitHubError('unreachable', UNREACHABLE);
    if (status === 404 || status === 451 || (status === 403 && !writing)) return new GitHubError('no_access', noAccess(repo));
    return new GitHubError('refused', `GitHub refused this: ${typeof reason === 'string' && reason ? reason : `HTTP ${status}`}`);
  }

  /** Starts gh without a shell and waits for its end. A stop or its time running out ends the program. */
  private async run(
    args: string[],
    o: { signal?: AbortSignal | undefined; stdin?: string; into?: Writable; onText?: (all: string) => void; timeoutMs?: number | null },
  ): Promise<Ended> {
    if (o.signal?.aborted) throw new AbortError('Stopped');
    const bin = this.d.bin();
    if (!bin) throw new GitHubError('missing', GH_MISSING);
    const child = spawn(bin, args, { cwd: this.d.cwd, env: ghEnv(), windowsHide: true, stdio: [o.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let timedOut = false;
    const kill = (): void => void child.kill('SIGKILL');
    const limit = o.timeoutMs === undefined ? (this.d.timeoutMs ?? TIMEOUT_MS) : o.timeoutMs;
    const timer = limit === null ? null : setTimeout(() => {
      timedOut = true;
      kill();
    }, limit);
    o.signal?.addEventListener('abort', kill, { once: true });
    try {
      const out: Buffer[] = [];
      let size = 0;
      let err = '';
      const ended = new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code) => resolve(code));
      });
      child.stderr!.setEncoding('utf8').on('data', (chunk: string) => {
        err = (err + chunk).slice(-MESSAGES_MAX);
        o.onText?.(err);
      });
      if (o.stdin !== undefined) {
        child.stdin!.on('error', () => {}); // it ended before it read everything: its exit says why
        child.stdin!.end(o.stdin);
      }
      const taken = o.into
        ? pipeline(child.stdout!, o.into).catch((e: unknown) => {
            kill();
            throw e;
          })
        : Promise.resolve();
      if (!o.into) {
        child.stdout!.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > OUTPUT_MAX) kill();
          else out.push(chunk);
        });
      }
      const [end, take] = await Promise.allSettled([ended, taken]);
      if (o.signal?.aborted) throw new AbortError('Stopped');
      if (end.status === 'rejected') throw new GitHubError('missing', GH_MISSING);
      if (timedOut) throw new GitHubError('unreachable', UNREACHABLE);
      // When gh itself failed, a half archive is only what follows from it.
      if (take.status === 'rejected' && (end.value === null || end.value === 0)) throw take.reason;
      return { code: end.value, out: Buffer.concat(out).toString('utf8'), err };
    } finally {
      if (timer) clearTimeout(timer);
      o.signal?.removeEventListener('abort', kill);
    }
  }
}

function read<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const lastLine = (text: string): string | undefined => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1);
