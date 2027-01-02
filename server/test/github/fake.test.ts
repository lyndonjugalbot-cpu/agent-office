import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeGitHub } from '../../src/github/fake.js';
import { tarball } from '../../src/github/tarball.js';

let dir: string;
let file: string;
let gh: FakeGitHub;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ao-fake-gh-'));
  file = join(dir, 'github.json');
  gh = new FakeGitHub(file);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const write = (x: object): void => writeFileSync(file, JSON.stringify(x));

describe('the stand-in for GitHub', () => {
  it('is signed out without its file, and unreachable when told so', async () => {
    await expect(gh.me()).rejects.toMatchObject({ kind: 'signed_out' });
    write({ login: 'ada', down: true });
    await expect(gh.me()).rejects.toMatchObject({ kind: 'unreachable' });
    write({ login: 'ada' });
    expect(await gh.me()).toBe('ada');
  });
  it('lists pull requests like GitHub: 100 a page, last changed or newest first, only open ones when asked', async () => {
    const pulls = Array.from({ length: 101 }, (_, i) => ({ number: i + 1, createdAt: new Date(1_000 * i).toISOString(), updatedAt: new Date(1_000 * (i === 0 ? 999 : i)).toISOString(), state: i % 2 ? 'merged' : 'open' }));
    write({ login: 'ada', repos: { 'acme/shop': { pulls } } });
    const all = await gh.pulls('acme/shop', { state: 'all', sort: 'updated', page: 1 });
    expect([all.length, all[0]!.number, all[1]!.number]).toEqual([100, 1, 101]);
    expect(await gh.pulls('acme/shop', { state: 'all', sort: 'updated', page: 2 })).toHaveLength(1);
    const open = await gh.pulls('acme/shop', { state: 'open', sort: 'created', page: 1 });
    expect([open.length, open[0]!.number, open.at(-1)!.number]).toEqual([51, 101, 1]);
    await expect(gh.pulls('acme/nope', { state: 'all', sort: 'updated', page: 1 })).rejects.toMatchObject({ kind: 'no_access' });
  });
  it('fills in what a test leaves out', async () => {
    write({ login: 'ada', repos: { 'acme/shop': { pulls: [{ number: 3, code: { 'a.ts': 'x\n' } }] } } });
    expect(await gh.pull('acme/shop', 3)).toMatchObject({ number: 3, title: 'Pull request 3', author: 'ada', association: 'OWNER', state: 'open', draft: false, changedFiles: 1 });
    expect(await gh.files('acme/shop', 3)).toEqual([{ path: 'a.ts', was: null, status: 'added', additions: 1, deletions: 0, patch: '@@ -0,0 +1,1 @@\n+x' }]);
    await expect(gh.pull('acme/shop', 4)).rejects.toMatchObject({ kind: 'no_access' });
  });
  it('gives the code as an archive, and keeps what was posted', async () => {
    write({ login: 'ada', repos: { 'acme/shop': { pulls: [{ number: 3, code: { 'src/a.ts': 'x\n' } }] } } });
    const chunks: Buffer[] = [];
    const { headSha } = await gh.pull('acme/shop', 3);
    await gh.code('acme/shop', headSha, new Writable({ write(c: Buffer, _e, done) { chunks.push(c); done(); } }));
    expect(gunzipSync(Buffer.concat(chunks)).toString()).toContain('src/a.ts');
    expect(await gh.comment('acme/shop', 3, 'Nice')).toMatch(/^https:\/\/github\.com\/acme\/shop\/pull\/3#/);
    expect(JSON.parse(readFileSync(file, 'utf8')).comments).toEqual([{ repo: 'acme/shop', number: 3, text: 'Nice' }]);
  });
  it('signing in waits until the file says who', async () => {
    write({ login: null });
    const shown = vi.fn();
    const done = gh.signIn(shown, new AbortController().signal);
    await vi.waitFor(() => expect(shown).toHaveBeenCalledWith('ABCD-1234', 'https://github.com/login/device'));
    write({ login: 'ada' });
    await done;
    const stop = new AbortController();
    write({ login: null });
    const stopped = gh.signIn(shown, stop.signal).catch((e: unknown) => e);
    stop.abort();
    expect(await stopped).toMatchObject({ name: 'AbortError' });
  });
});

it('tarball writes what tar can read, also what GitHub would never send', async () => {
  const { list } = await import('tar');
  const seen: [string, string, number][] = [];
  const parser = list({ onReadEntry: (e) => { seen.push([e.path, e.type, e.size]); } });
  await new Promise<void>((resolve, reject) => {
    parser.on('end', resolve).on('error', reject);
    parser.end(tarball([{ path: 'a.txt', data: 'hi' }, { path: '../up.txt', data: '!' }, { path: 'l', type: 'SymbolicLink', linkpath: '/etc' }, { path: `${'n'.repeat(300)}.txt`, data: 'long' }]));
  });
  expect(seen).toEqual([['shop-abc/a.txt', 'File', 2], ['shop-abc/../up.txt', 'File', 1], ['shop-abc/l', 'SymbolicLink', 0], [`shop-abc/${'n'.repeat(300)}.txt`, 'File', 4]]);
});
