/** What `fs` says at a bad moment or on another system. Its own file, because it stands in for some of its functions. */
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync, type Dirent } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const before = vi.hoisted(() => ({ file: (_path: string): void => {}, entries: (all: Dirent[]): Dirent[] => all }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const lstatSync = ((p: string) => (before.file(p), fs.lstatSync(p))) as typeof fs.lstatSync;
  const readdirSync = ((p: string, o: { withFileTypes: true }) => before.entries(fs.readdirSync(p, o))) as unknown as typeof fs.readdirSync;
  return { ...fs, lstatSync, readdirSync };
});
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  const lstat = (async (p: string) => (before.file(p), fs.lstat(p))) as typeof fs.lstat;
  const readdir = (async (p: string, o: { withFileTypes: true }) => before.entries(await fs.readdir(p, o))) as unknown as typeof fs.readdir;
  return { ...fs, lstat, readdir };
});
const { FolderGone, list, listNow } = await import('../../src/automations/watched-folder.js');

let base: string;
let project: string;
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'agent-office-lost-')));
  project = join(base, 'project');
  mkdirSync(join(project, 'Inbox'), { recursive: true });
  for (const n of ['a.txt', 'b.txt', 'c.txt']) writeFileSync(join(project, 'Inbox', n), 'x');
});
afterEach(() => {
  before.file = () => {};
  before.entries = (all) => all;
  rmSync(base, { recursive: true, force: true });
});

const both = async (): Promise<unknown[]> => {
  const result = async (run: () => unknown): Promise<unknown> => {
    try { return await run(); } catch (e) { return e; } finally { restore(); }
  };
  return [await result(() => listNow(project, 'Inbox')), await result(() => list(project, 'Inbox'))];
};
let restore = (): void => {};

it('a drive unplugged during the listing is a missing folder, not an empty one', async () => {
  const away = join(base, 'away');
  let plugged = true;
  before.file = (p) => {
    if (!p.endsWith('b.txt') || !plugged) return;
    plugged = false;
    renameSync(project, away);
  };
  restore = () => { if (!plugged) renameSync(away, project); plugged = true; };
  for (const r of await both()) expect(r).toBeInstanceOf(FolderGone);
});

it('a file whose details are refused is not taken for one that left', async () => {
  before.file = (p) => { if (p.endsWith('b.txt')) throw Object.assign(new Error('refused'), { code: 'EACCES' }); };
  restore = () => {};
  for (const r of await both()) expect(r).toBeInstanceOf(FolderGone);
});

it('one file that leaves during the listing is left out', async () => {
  before.file = (p) => { if (p.endsWith('b.txt')) rmSync(p, { force: true }); };
  restore = () => writeFileSync(join(project, 'Inbox', 'b.txt'), 'x');
  for (const r of await both()) expect((r as { name: string }[]).map((f) => f.name).sort()).toEqual(['a.txt', 'c.txt']);
});

it('files kept in the cloud count: Windows lists them as links, though they are ordinary files', async () => {
  symlinkSync(join(project, 'Inbox', 'a.txt'), join(project, 'Inbox', 'link.txt'));
  before.entries = (all) => all.map((e) => Object.assign(Object.create(e) as Dirent, { isFile: () => false, isSymbolicLink: () => true }));
  for (const r of await both()) expect((r as { name: string }[]).map((f) => f.name).sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
});
