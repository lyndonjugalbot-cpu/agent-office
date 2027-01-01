import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canOpen, countsByName, FolderGone, list, listNow, makeFolder, watchedPath } from '../../src/automations/watched-folder.js';
import { ValidationError } from '../../src/errors.js';

let base: string;
let project: string;
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'agent-office-folder-')));
  project = join(base, 'project');
  mkdirSync(join(project, 'Inbox'), { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const put = (name: string, text = 'x', folder = 'Inbox'): void => writeFileSync(join(project, folder, name), text);
const names = (): string[] => listNow(project, 'Inbox').map((f) => f.name).sort();

describe('which files count (file triggers spec §5)', () => {
  const counted = ['invoice.pdf', 'über "1".txt', '📄.md', `${'n'.repeat(246)}.txt`];
  const ignored = [
    '.DS_Store', '~$report.docx', 'Desktop.ini', 'Thumbs.db', 'a.crdownload', 'a.PDF.part', 'a.partial', 'a.download', 'a.opdownload', 'a.tmp', 'a.TMP',
    'a\nb.txt', 'a\rb.txt', 'a\tb.txt', 'a\u0085b.txt', 'a\u2028b.txt', 'a\u2029b.txt',
  ];

  it('goes by the name', () => {
    for (const n of counted) expect(countsByName(n), n).toBe(true);
    for (const n of ignored) expect(countsByName(n), JSON.stringify(n)).toBe(false);
    for (const n of ['party.pdf', 'template', 'my.part.pdf', 'desktop.ini.txt', 'download']) expect(countsByName(n), n).toBe(true);
  });
  it('lists those files and nothing else', () => {
    for (const n of [...counted, ...ignored]) put(n);
    put('empty.txt', '');
    mkdirSync(join(project, 'Inbox', 'folder.pdf'));
    writeFileSync(join(project, 'notes.txt'), 'x');
    symlinkSync(join(project, 'notes.txt'), join(project, 'Inbox', 'link.txt'));
    expect(names()).toEqual([...counted].sort());
  });
  it('gives each one its size and its time as a whole number, and both ways of listing agree', async () => {
    put('a.txt', 'hello');
    put('b.txt', 'hi');
    utimesSync(join(project, 'Inbox', 'a.txt'), 1_700_000_000.1234, 1_700_000_000.1234);
    const now = listNow(project, 'Inbox').sort((x, y) => x.name.localeCompare(y.name));
    expect(now[0]).toEqual({ name: 'a.txt', size: 5, modifiedMs: 1_700_000_000_123 });
    expect(now[1]).toEqual({ name: 'b.txt', size: 2, modifiedMs: Math.trunc(statSync(join(project, 'Inbox', 'b.txt')).mtimeMs) });
    expect((await list(project, 'Inbox')).sort((x, y) => x.name.localeCompare(y.name))).toEqual(now);
  });
  it('an empty folder has none', async () => {
    expect(listNow(project, 'Inbox')).toEqual([]);
    expect(await list(project, 'Inbox')).toEqual([]);
  });
});

describe('a folder that cannot be watched', () => {
  const gone = async (folder: string): Promise<void> => {
    expect(() => listNow(project, folder)).toThrow(FolderGone);
    await expect(list(project, folder)).rejects.toThrow(FolderGone);
  };
  it('is missing, or its whole project is', async () => {
    await gone('Nowhere');
    rmSync(project, { recursive: true });
    await gone('Inbox');
  });
  it('is a file', async () => {
    writeFileSync(join(project, 'File'), 'x');
    await gone('File');
  });
  it('leads outside the project, whether it or its parent is the link', async () => {
    mkdirSync(join(base, 'outside', 'Inbox'), { recursive: true });
    writeFileSync(join(base, 'outside', 'Inbox', 'secret.txt'), 'x');
    symlinkSync(join(base, 'outside', 'Inbox'), join(project, 'Link'));
    symlinkSync(join(base, 'outside'), join(project, 'Parent'));
    await gone('Link');
    await gone('Parent/Inbox');
  });
  it.skipIf(process.getuid?.() === 0)('cannot be read', async () => {
    chmodSync(join(project, 'Inbox'), 0o000);
    try {
      await gone('Inbox');
    } finally {
      chmodSync(join(project, 'Inbox'), 0o755);
    }
  });
  it('a link to another folder of the project is fine, and so is a project behind a link', async () => {
    mkdirSync(join(project, 'Clients', 'New'), { recursive: true });
    put('a.txt', 'x', 'Clients/New');
    symlinkSync(join(project, 'Clients', 'New'), join(project, 'Shortcut'));
    expect(listNow(project, 'Shortcut').map((f) => f.name)).toEqual(['a.txt']);
    symlinkSync(project, join(base, 'alias'));
    expect((await list(join(base, 'alias'), 'Clients/New')).map((f) => f.name)).toEqual(['a.txt']);
  });
});

describe('making the folder', () => {
  const refused = (folder: string, message: string): void => {
    let error: unknown;
    try { makeFolder(project, folder); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toBe(message);
  };
  it('creates it with its parents, and leaves one that exists alone', () => {
    makeFolder(project, 'Clients/Inbox');
    expect(watchedPath(project, 'Clients/Inbox')).toBe(join(project, 'Clients', 'Inbox'));
    expect(statSync(join(project, 'Clients', 'Inbox')).isDirectory()).toBe(true);
    put('a.txt');
    makeFolder(project, 'Inbox');
    expect(names()).toEqual(['a.txt']);
  });
  it('refuses a parent that leads outside, and creates nothing there', () => {
    mkdirSync(join(base, 'outside'));
    symlinkSync(join(base, 'outside'), join(project, 'Link'));
    refused('Link/Inbox', 'The folder must be inside the project.');
    expect(readdirSync(join(base, 'outside'))).toEqual([]);
  });
  it('refuses when a file is in the way', () => {
    writeFileSync(join(project, 'File'), 'x');
    refused('File', "That folder couldn't be created.");
    refused('File/Inbox', "That folder couldn't be created.");
  });
  it('never makes a project folder that is missing, as when its drive is unplugged', () => {
    rmSync(project, { recursive: true });
    refused('Inbox', "That folder couldn't be created.");
    expect(existsSync(project)).toBe(false);
  });
});

describe('opening a file', () => {
  it('says whether it can be read', async () => {
    put('a.txt');
    expect(await canOpen(join(project, 'Inbox', 'a.txt'))).toBe(true);
    expect(await canOpen(join(project, 'Inbox', 'gone.txt'))).toBe(false);
  });
  it.skipIf(process.getuid?.() === 0)('is false for one the app may not read', async () => {
    put('a.txt');
    chmodSync(join(project, 'Inbox', 'a.txt'), 0o000);
    expect(await canOpen(join(project, 'Inbox', 'a.txt'))).toBe(false);
  });
});
