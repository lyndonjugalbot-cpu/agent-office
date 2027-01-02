import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AbortError } from '../errors.js';
import {
  DEVICE_URL, GitHubError, noAccess, pullUrl, PULLS_PAGE, SIGNED_OUT, UNREACHABLE, type ChangedFile, type GitHub, type GitHubPull, type PullDetail,
} from './client.js';
import { tarball } from './tarball.js';

/** What a test says about a pull request. Everything but its number has a default. */
export type FakePull = Partial<PullDetail> & { number: number; files?: ChangedFile[]; code?: Record<string, string> };
export interface FakeGitHubFile {
  login: string | null;
  repos?: Record<string, { pulls: FakePull[] }>;
  comments?: { repo: string; number: number; text: string }[];
  /** Nothing answers. */
  down?: boolean;
}

export const FAKE_CODE = 'ABCD-1234';
const SIGN_IN_LOOK_MS = 50;
const LONG_AGO = '2026-01-01T00:00:00.000Z';
const shaOf = (text: string): string => createHash('sha1').update(text).digest('hex');
const lines = (text: string): string[] => text.replace(/\n$/, '').split('\n');

/**
 * GitHub in tests and in the packaged app's check: a JSON file, read again for every question, so a test can change it
 * while the app runs. It starts no program and reaches no network.
 */
export class FakeGitHub implements GitHub {
  constructor(private readonly file: string) {}

  private read(): FakeGitHubFile {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as FakeGitHubFile;
    } catch {
      return { login: null };
    }
  }

  /** What GitHub holds, for an account that is signed in. */
  private open(signal?: AbortSignal): FakeGitHubFile & { login: string } {
    if (signal?.aborted) throw new AbortError('Stopped');
    const { login, ...rest } = this.read();
    if (rest.down) throw new GitHubError('unreachable', UNREACHABLE);
    if (!login) throw new GitHubError('signed_out', SIGNED_OUT);
    return { login, ...rest };
  }

  private list(repo: string, signal?: AbortSignal): { pull: PullDetail; raw: FakePull }[] {
    const { login, repos } = this.open(signal);
    const found = repos?.[repo];
    if (!found) throw new GitHubError('no_access', noAccess(repo));
    return found.pulls.map((raw) => {
      const { files: _f, code: _c, ...given } = raw;
      const files = filesOf(raw);
      const createdAt = raw.createdAt ?? LONG_AGO;
      return {
        raw,
        pull: {
          title: `Pull request ${raw.number}`, author: login, bot: false, association: 'OWNER', draft: false, state: 'open', createdAt, updatedAt: createdAt,
          headSha: shaOf(`head ${repo} ${raw.number}`), body: '', base: 'main', baseSha: shaOf(`base ${repo}`), head: `branch-${raw.number}`,
          additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0), changedFiles: files.length, ...given,
        },
      };
    });
  }

  private find(repo: string, number: number, signal?: AbortSignal): { pull: PullDetail; raw: FakePull } {
    const found = this.list(repo, signal).find((p) => p.pull.number === number);
    if (!found) throw new GitHubError('no_access', noAccess(repo));
    return found;
  }

  async me(signal?: AbortSignal): Promise<string> {
    return this.open(signal).login;
  }

  async pulls(repo: string, o: { state: 'all' | 'open'; sort: 'updated' | 'created'; page: number }, signal?: AbortSignal): Promise<GitHubPull[]> {
    const at = (p: GitHubPull): string => (o.sort === 'updated' ? p.updatedAt : p.createdAt);
    return this.list(repo, signal).map((p) => p.pull)
      .filter((p) => o.state === 'all' || p.state === 'open')
      .sort((a, b) => at(b).localeCompare(at(a)) || b.number - a.number)
      .slice((o.page - 1) * PULLS_PAGE, o.page * PULLS_PAGE)
      .map(({ body: _b, base: _ba, baseSha: _bs, head: _h, additions: _a, deletions: _d, changedFiles: _c, ...p }) => p);
  }

  async pull(repo: string, number: number, signal?: AbortSignal): Promise<PullDetail> {
    return this.find(repo, number, signal).pull;
  }

  async files(repo: string, number: number, signal?: AbortSignal): Promise<ChangedFile[]> {
    return filesOf(this.find(repo, number, signal).raw);
  }

  async compare(repo: string, _baseSha: string, _headSha: string, signal?: AbortSignal): Promise<ChangedFile[]> {
    this.list(repo, signal);
    return [];
  }

  async code(repo: string, sha: string, into: Writable, signal?: AbortSignal): Promise<void> {
    const code = this.list(repo, signal).find((p) => p.pull.headSha === sha)?.raw.code ?? {};
    await pipeline(Readable.from([tarball([{ path: '', type: 'Directory' }, ...Object.entries(code).map(([path, data]) => ({ path, data }))])]), into, { ...(signal ? { signal } : {}) });
  }

  async comment(repo: string, number: number, text: string): Promise<string> {
    this.find(repo, number);
    const now = this.read();
    const comments = [...(now.comments ?? []), { repo, number, text }];
    writeFileSync(this.file, JSON.stringify({ ...now, comments }));
    return `${pullUrl(repo, number)}#issuecomment-${comments.length}`;
  }

  async signIn(onCode: (code: string, url: string) => void, signal: AbortSignal): Promise<void> {
    onCode(FAKE_CODE, DEVICE_URL);
    while (!this.read().login) {
      if (signal.aborted) throw new AbortError('Stopped');
      await new Promise((r) => setTimeout(r, SIGN_IN_LOOK_MS));
    }
  }
}

/** The changed files a test gave, or every file of its code as a new one. */
const filesOf = (p: FakePull): ChangedFile[] =>
  p.files ?? Object.entries(p.code ?? {}).map(([path, text]) => ({
    path, was: null, status: 'added', additions: lines(text).length, deletions: 0,
    patch: `@@ -0,0 +1,${lines(text).length} @@\n${lines(text).map((l) => `+${l}`).join('\n')}`,
  }));
