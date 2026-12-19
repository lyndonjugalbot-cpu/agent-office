import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, ValidationError } from '../../src/errors.js';
import { EventBus } from '../../src/events/bus.js';
import { listDirs } from '../../src/projects/dirs.js';
import { Projects } from '../../src/projects/projects.js';
import { openStore } from '../../src/store/store.js';

const BLOCKED_MSG = "This folder can't be a project because it holds the app's own data or your Claude settings.";

describe('Projects', () => {
  let tmp: string;
  let home: string;
  let dir: string;
  let blocked: string;
  let gitCalls: [string[], string | undefined][];
  let emitted: string[];
  let projects: Projects;
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ao-proj-')));
    home = join(tmp, 'home');
    dir = join(home, 'work', 'proj');
    blocked = join(home, '.agent-office');
    mkdirSync(dir, { recursive: true });
    mkdirSync(blocked, { recursive: true });
    mkdirSync(join(home, '.claude'), { recursive: true });
    gitCalls = [];
    emitted = [];
    const events = new EventBus();
    events.subscribe((e) => emitted.push(e.type));
    projects = new Projects({
      store: openStore(':memory:'),
      events,
      git: async (args, cwd) => {
        gitCalls.push([args, cwd]);
      },
      blockedRoots: [blocked, join(home, '.claude')],
      home,
    });
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it('creates a project and emits project.updated', () => {
    const p = projects.create({ name: 'p', folderPath: dir, brief: 'b' });
    expect(p).toMatchObject({ name: 'p', folderPath: dir, brief: 'b', folderExists: true, hasGit: false });
    expect(projects.list()).toHaveLength(1);
    expect(emitted).toContain('project.updated');
  });
  it('rejects a missing folder', () => {
    expect(() => projects.create({ name: 'p', folderPath: '/nope', brief: '' })).toThrow(ValidationError);
  });
  it('rejects a relative path', () => {
    expect(() => projects.create({ name: 'p', folderPath: 'work/proj', brief: '' })).toThrow('Folder not found or not a directory');
  });
  it('rejects a file', () => {
    expect(() => projects.create({ name: 'p', folderPath: join(tmp, 'x.txt'), brief: '' })).toThrow(ValidationError);
  });
  it.each([
    ['root', () => '/'],
    ['home (contains blocked roots)', () => home],
    ['a blocked root', () => blocked],
    ['inside a blocked root', () => join(blocked, 'sub')],
  ])('rejects %s', (_n, f) => {
    const p = f();
    if (p !== '/') mkdirSync(p, { recursive: true });
    expect(() => projects.create({ name: 'p', folderPath: p, brief: '' })).toThrow(BLOCKED_MSG);
  });
  it('rejects a symlink pointing at a blocked root', () => {
    const link = join(tmp, 'link');
    symlinkSync(blocked, link);
    expect(() => projects.create({ name: 'p', folderPath: link, brief: '' })).toThrow(BLOCKED_MSG);
  });
  it('stores the resolved real path of a symlinked folder', () => {
    const link = join(tmp, 'ok-link');
    symlinkSync(dir, link);
    expect(projects.create({ name: 'p', folderPath: link, brief: '' }).folderPath).toBe(dir);
  });
  it('edit validates the folder and updates fields', () => {
    const p = projects.create({ name: 'p', folderPath: dir, brief: '' });
    expect(() => projects.edit(p.id, { folderPath: blocked })).toThrow(BLOCKED_MSG);
    expect(() => projects.edit(p.id, { folderPath: '/nope' })).toThrow(ValidationError);
    const other = join(home, 'other');
    mkdirSync(other);
    expect(projects.edit(p.id, { name: 'q', folderPath: other, brief: 'z' })).toMatchObject({ name: 'q', folderPath: other, brief: 'z' });
    expect(projects.edit(p.id, { brief: 'only' }).folderPath).toBe(other);
  });
  it('a blocked root that does not exist yet still rejects the home folder', () => {
    const p2 = new Projects({
      store: openStore(':memory:'),
      events: new EventBus(),
      git: async () => {},
      blockedRoots: [join(home, '.not-yet')],
      home,
    });
    expect(() => p2.create({ name: 'p', folderPath: home, brief: '' })).toThrow(BLOCKED_MSG);
    expect(p2.create({ name: 'p', folderPath: dir, brief: '' }).folderPath).toBe(dir);
  });
  it('edit that changes only the folder to a symlink of home is rejected', () => {
    const p = projects.create({ name: 'p', folderPath: dir, brief: '' });
    const link = join(tmp, 'home-link');
    symlinkSync(home, link);
    expect(() => projects.edit(p.id, { folderPath: link })).toThrow(BLOCKED_MSG);
    expect(projects.get(p.id).folderPath).toBe(dir);
  });
  it('get throws NotFoundError', () => {
    expect(() => projects.get(9)).toThrow(NotFoundError);
    expect(() => projects.edit(9, { name: 'x' })).toThrow(NotFoundError);
  });
  it('reports folderExists and hasGit live', () => {
    const id = projects.create({ name: 'p', folderPath: dir, brief: '' }).id;
    mkdirSync(join(dir, '.git'));
    expect(projects.get(id).hasGit).toBe(true);
    rmSync(dir, { recursive: true });
    expect(projects.get(id).folderExists).toBe(false);
    expect(projects.list()[0].folderExists).toBe(false);
  });
  it('gitInit runs git init once', async () => {
    const id = projects.create({ name: 'p', folderPath: dir, brief: '' }).id;
    await projects.gitInit(id);
    expect(gitCalls).toEqual([[['init'], dir]]);
    mkdirSync(join(dir, '.git'));
    await expect(projects.gitInit(id)).rejects.toThrow(ConflictError);
  });
});

describe('listDirs', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ao-dirs-')));
    for (const d of ['Beta', 'alpha', '.hidden']) mkdirSync(join(tmp, d));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));
  it('hides dotfolders and sorts', () => {
    expect(listDirs(tmp, '/home/x').dirs).toEqual(['alpha', 'Beta']);
  });
  it('reports parent, shortcuts and defaults to home', () => {
    const r = listDirs(tmp, tmp);
    expect(r).toMatchObject({ path: tmp, shortcuts: [tmp, '/Volumes'] });
    expect(listDirs(undefined, tmp).path).toBe(tmp);
    expect(listDirs(tmp, tmp).parent).toBe(join(tmp, '..').replace(/\/$/, '') || '/');
  });
  it('parent is null at root', () => {
    expect(listDirs('/', tmp).parent).toBeNull();
  });
  it('lists only directories and rejects bad paths', () => {
    expect(() => listDirs(join(tmp, 'nope'), tmp)).toThrow(ValidationError);
    expect(() => listDirs('relative', tmp)).toThrow(ValidationError);
  });
  it('refuses to list a blocked root or anything inside it, also through a symlink (R41)', () => {
    const blocked = join(tmp, '.hidden');
    mkdirSync(join(blocked, 'deep'));
    symlinkSync(blocked, join(tmp, 'alias'));
    for (const p of [blocked, join(blocked, 'deep'), join(tmp, 'alias'), join(tmp, 'alias', 'deep')]) {
      expect(() => listDirs(p, tmp, [blocked])).toThrow('That folder is off limits.');
    }
    expect(listDirs(tmp, tmp, [blocked]).dirs).toEqual(['alias', 'alpha', 'Beta']);
    expect(listDirs(join(tmp, 'alpha'), tmp, [blocked]).dirs).toEqual([]);
  });
});
