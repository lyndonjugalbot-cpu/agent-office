import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AbortError } from '../../src/errors.js';
import { GitHubError } from '../../src/github/client.js';
import { FakeGitHub, type FakePull } from '../../src/github/fake.js';
import { tarball, type TarEntry } from '../../src/github/tarball.js';
import { Copies, usableName } from '../../src/reviews/copy.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const REPO = 'acme/shop';

/** The fake with an archive of its own, and a count of what was asked. */
class Hub extends FakeGitHub {
  archive: Buffer | null = null;
  calls: string[] = [];
  onPull: (n: number) => void = () => {};
  send: ((into: Writable, signal?: AbortSignal) => Promise<void>) | null = null;
  override async pull(repo: string, number: number, signal?: AbortSignal) {
    this.calls.push('pull');
    const p = await super.pull(repo, number, signal);
    this.onPull(this.calls.filter((c) => c === 'pull').length);
    return p;
  }
  override async files(repo: string, number: number, signal?: AbortSignal) {
    this.calls.push('files');
    return super.files(repo, number, signal);
  }
  override async compare(_r: string, base: string, head: string) {
    this.calls.push(`compare ${base[0]}...${head[0]}`);
    return [{ path: 'earlier.ts', was: null, status: 'added', additions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+x' }];
  }
  override async code(repo: string, sha: string, into: Writable, signal?: AbortSignal) {
    this.calls.push(`code ${sha[0]}`);
    if (this.send) return this.send(into, signal);
    if (!this.archive) return super.code(repo, sha, into, signal);
    await pipeline(Readable.from([this.archive]), into);
  }
}

let base: string;
let root: string;
let hub: Hub;
const write = (...pulls: FakePull[]): void => writeFileSync(join(base, 'github.json'), JSON.stringify({ login: 'ada', repos: { [REPO]: { pulls } } }));
const copies = (o: Partial<ConstructorParameters<typeof Copies>[0]> = {}): Copies => new Copies({ root, github: hub, ...o });
const make = (c = copies(), sha: string | null = null, signal = new AbortController().signal) => c.make(5, { repo: REPO, number: 7, sha }, signal);
const tree = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => relative(dir, join(e.parentPath, e.name))).sort();
const withArchive = (...entries: TarEntry[]): void => void (hub.archive = tarball(entries));

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'ao-copy-')));
  root = join(base, 'reviews');
  hub = new Hub(join(base, 'github.json'));
  write({ number: 7, title: 'Add a cart', headSha: A, baseSha: 'c'.repeat(40), code: { 'src/cart.ts': 'export {};\n', 'README.md': 'Shop\n' } });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('the copy of a pull request', () => {
  it('holds the pull request, its changes and the code', async () => {
    const c = await make();
    expect(c).toEqual({ folder: join(root, '5'), sha: A });
    expect(tree(c.folder)).toEqual(['changes-1.diff', 'code/README.md', 'code/src/cart.ts', 'pull-request.md']);
    expect(readFileSync(join(c.folder, 'code/src/cart.ts'), 'utf8')).toBe('export {};\n');
    expect(readFileSync(join(c.folder, 'pull-request.md'), 'utf8')).toContain('Title: "Add a cart"');
    expect(readFileSync(join(c.folder, 'changes-1.diff'), 'utf8')).toContain('+++ b/src/cart.ts');
    if (process.platform !== 'win32') for (const d of [root, c.folder]) expect(statSync(d).mode & 0o777).toBe(0o700);
    expect(hub.calls).toEqual(['pull', 'files', 'code a', 'pull']);
  });
  it('leaves out what an agent can\'t read, and counts it', async () => {
    withArchive(
      { path: 'src', type: 'Directory' }, { path: 'ok.ts', data: 'ok' }, { path: 'logo.PNG', data: 'x' }, { path: 'a/font.woff2', data: 'x' }, { path: 'big.json', data: Buffer.alloc(2_000_000, 'x') },
      { path: 'link', type: 'SymbolicLink', linkpath: '/etc/passwd' }, { path: 'hard', type: 'Link', linkpath: 'shop-abc/ok.ts' }, { path: 'png', data: 'a name, not a kind' },
    );
    const c = await make();
    expect(tree(join(c.folder, 'code'))).toEqual(['ok.ts', 'png']);
    expect(readFileSync(join(c.folder, 'pull-request.md'), 'utf8')).toContain("Left out of code/: 2 links, 2 images and other files that aren't text, 1 file over 1 MB.");
  });
  it('writes nothing outside its folder', async () => {
    withArchive(
      { path: '../../../out.txt', data: 'x' }, { path: 'a/../../../../out.txt', data: 'x' }, { path: '..\\..\\out.txt', data: 'x' }, { path: '/../out.txt', data: 'x' },
      { path: 'dir', type: 'SymbolicLink', linkpath: base }, { path: 'dir/out.txt', data: 'x' }, { path: `${'n'.repeat(300)}.ts`, data: 'x' }, { path: 'ok.ts', data: 'ok' },
    );
    const c = await make();
    expect(tree(join(c.folder, 'code'))).toEqual(['dir/out.txt', 'ok.ts']); // `dir` is a folder of the copy, not the link
    expect(readdirSync(base).sort()).toEqual(['github.json', 'reviews']);
    expect(readdirSync(root)).toEqual(['5']);
    expect(readFileSync(join(c.folder, 'pull-request.md'), 'utf8')).toContain("5 files with a name that can't be used here");
  });
  it('a path from the top of the disk stays out too', async () => {
    hub.archive = tarball([{ path: 'x.ts', data: 'x' }], join(base, 'evil'));
    const c = await make();
    expect(tree(join(c.folder, 'code'))).toEqual([]);
    expect(existsSync(join(base, 'evil'))).toBe(false);
  });
  it('a file and a folder with the same name don\'t stop it', async () => {
    withArchive({ path: 'a', data: 'x' }, { path: 'a/b.ts', data: 'x' }, { path: 'c.ts', data: 'x' });
    const files = tree(join((await make()).folder, 'code')); // whichever of the two was made first
    expect(files).toHaveLength(2);
    expect(files).toContain('c.ts');
  });
  it('stops at its limits', async () => {
    withArchive(...Array.from({ length: 6 }, (_, i) => ({ path: `f${i}.ts`, data: 'x'.repeat(10) })));
    expect(tree(join((await make(copies({ limits: { files: 4 } }))).folder, 'code'))).toHaveLength(4);
    const c = await make(copies({ limits: { bytes: 25 } }));
    expect(tree(join(c.folder, 'code'))).toHaveLength(2);
    expect(readFileSync(join(c.folder, 'pull-request.md'), 'utf8')).toContain('4 files beyond the limit');
  });
  it('replaces what an earlier turn left', async () => {
    const c = await make();
    writeFileSync(join(c.folder, 'code', 'old.txt'), 'x');
    await make();
    expect(existsSync(join(c.folder, 'code', 'old.txt'))).toBe(false);
  });
});

describe('a pull request that changes', () => {
  const change = (headSha: string): void => write({ number: 7, headSha, baseSha: 'c'.repeat(40), code: { [`${headSha[0]}.ts`]: 'x\n' } });
  it('while it is downloaded: starts over with the new version', async () => {
    hub.onPull = (n) => void (n === 1 && change(B));
    const c = await make();
    expect(c.sha).toBe(B);
    expect(tree(join(c.folder, 'code'))).toEqual(['b.ts']);
    expect(hub.calls).toEqual(['pull', 'files', 'code a', 'pull', 'pull', 'files', 'code b', 'pull']);
  });
  it('all the time: gives up after three tries', async () => {
    hub.onPull = (n) => change(String(n).repeat(40));
    await expect(make()).rejects.toThrow('This pull request keeps changing. Try again in a moment.');
    expect(hub.calls.filter((c) => c === 'files')).toHaveLength(3);
    expect(readdirSync(root)).toEqual([]);
  });
  it('after its review: the same version again, compared with the base', async () => {
    change(B);
    const c = await make(copies(), A);
    expect(c.sha).toBe(A);
    expect(hub.calls).toEqual(['pull', 'compare c...a', 'code a']);
    expect(readFileSync(join(c.folder, 'changes-1.diff'), 'utf8')).toContain('earlier.ts');
    expect(readFileSync(join(c.folder, 'pull-request.md'), 'utf8')).toContain('The pull request has changed since.');
  });
  it('the version of its review is the newest: nothing to compare', async () => {
    expect((await make(copies(), A)).sha).toBe(A);
    expect(hub.calls).toEqual(['pull', 'files', 'code a', 'pull']);
  });
  it('says so when GitHub doesn\'t have the reviewed version any more', async () => {
    change(B);
    hub.send = () => Promise.reject(new GitHubError('no_access', "GitHub says acme/shop doesn't exist, or that your account can't open it."));
    await expect(make(copies(), A)).rejects.toThrow("GitHub doesn't have the version of this review any more. Use Review again to review the newest one.");
  });
});

describe('a copy that fails', () => {
  it('needs 2 GB free, and asks nothing without', async () => {
    await expect(make(copies({ freeBytes: async () => 1e9 }))).rejects.toThrow("There isn't enough free disk space for a review.");
    expect(hub.calls).toEqual([]);
    await make(copies({ freeBytes: async () => 3e9 }));
  });
  /** Sends the first half of the archive, then does `then`. */
  const half = (then: (signal?: AbortSignal) => Promise<void>): void => {
    const archive = tarball(Array.from({ length: 50 }, (_, i) => ({ path: `d${i}/f.ts`, data: `${Math.random()}`.repeat(500) })));
    hub.send = async (into, signal) => {
      await new Promise<void>((r) => void into.write(archive.subarray(0, archive.length / 2), () => r()));
      try {
        await then(signal);
      } catch (e) {
        into.destroy();
        throw e;
      }
    };
  };
  it('a stop in the middle leaves nothing', async () => {
    const stop = new AbortController();
    half((signal) => {
      expect(tree(join(root, '5')).length).toBeGreaterThan(0);
      stop.abort();
      return signal!.aborted ? Promise.reject(new AbortError('Stopped')) : Promise.resolve();
    });
    await expect(make(copies(), null, stop.signal)).rejects.toBeInstanceOf(AbortError);
    expect(readdirSync(root)).toEqual([]);
  });
  it('a download that breaks leaves nothing', async () => {
    half(() => Promise.reject(new GitHubError('unreachable', 'gone')));
    await expect(make()).rejects.toThrow('gone');
    expect(readdirSync(root)).toEqual([]);
  });
  it('an archive that is cut off isn\'t taken for a whole one', async () => {
    withArchive({ path: 'a.ts', data: 'x'.repeat(5_000) }, { path: 'b.ts', data: 'y'.repeat(5_000) });
    hub.archive = hub.archive!.subarray(0, 60);
    await expect(make()).rejects.toThrow();
    hub.archive = Buffer.from('404: Not Found');
    await expect(make()).rejects.toThrow();
    expect(readdirSync(root)).toEqual([]);
  });
  it('a full disk says so', async () => {
    const c = copies({ write: () => Promise.reject(Object.assign(new Error('no space left'), { code: 'ENOSPC' })) });
    await expect(make(c)).rejects.toThrow("There isn't enough free disk space for a review.");
    expect(readdirSync(root)).toEqual([]);
  });
  it('gives up when GitHub takes too long', async () => {
    hub.send = (_into, signal) => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new AbortError('Stopped'))));
    await expect(make(copies({ limits: { ms: 30 } }))).rejects.toThrow('GitHub took too long to send this pull request.');
  });
});

describe('names', () => {
  it('on Windows, some characters and names mean something else', () => {
    for (const n of ['a:b', 'a\\b', 'a?', 'nul', 'COM1.txt', 'end.', 'end ']) expect([n, usableName(n, 'win32'), usableName(n, 'darwin')]).toEqual([n, false, true]);
    for (const n of ['..', '.', '', 'a\0b', 'é'.repeat(128)]) expect([n, usableName(n, 'win32'), usableName(n, 'darwin')]).toEqual([n, false, false]);
    for (const n of ['a.ts', '.env', '...a', 'console.ts', 'é'.repeat(127)]) expect([n, usableName(n, 'win32'), usableName(n, 'darwin')]).toEqual([n, true, true]);
  });
});

describe('cleaning up', () => {
  it('removes one run\'s copy', async () => {
    const c = copies();
    await make(c);
    await c.remove(5);
    await c.remove(5);
    expect(readdirSync(root)).toEqual([]);
  });
  it('deletes what a crash left, and nothing behind a link', () => {
    copies().wipe(); // nothing there yet
    const keep = join(base, 'keep');
    mkdirSync(keep);
    writeFileSync(join(keep, 'mine.txt'), 'x');
    mkdirSync(join(root, '3', 'code'), { recursive: true });
    writeFileSync(join(root, '3', 'code', 'a.ts'), 'x');
    symlinkSync(keep, join(root, '4'));
    copies().wipe();
    expect(readdirSync(root)).toEqual([]);
    expect(readdirSync(keep)).toEqual(['mine.txt']);
  });
  it('touches nothing when its own folder is a link', async () => {
    const keep = join(base, 'keep');
    mkdirSync(join(keep, '5'), { recursive: true });
    writeFileSync(join(keep, '5', 'mine.txt'), 'x');
    symlinkSync(keep, root);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    copies().wipe();
    await expect(make()).rejects.toThrow('The folder for reviews is a link to somewhere else, so it can\'t be used.');
    await copies().remove(5);
    expect(readdirSync(join(keep, '5'))).toEqual(['mine.txt']);
    quiet.mockRestore();
  });
});
