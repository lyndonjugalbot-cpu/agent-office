import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { execGit } from '../../src/git.js';
import { parseRoster } from '../../src/roster/parse.js';
import { Roster } from '../../src/roster/roster.js';
import type { GitRunner } from '../../src/git.js';

const FIX = join(import.meta.dirname, '..', 'fixtures', 'agency-agents');
const URL = 'https://example.invalid/agency-agents.git';
const get = (slug: string) => parseRoster(FIX).agents.find((a) => a.slug === slug);
const divisionColor = (slug: string) => parseRoster(FIX).divisions.find((d) => d.slug === slug)!.color;

function copyFix(): string {
  const d = mkdtempSync(join(tmpdir(), 'roster-fix-'));
  cpSync(FIX, d, { recursive: true });
  return d;
}

describe('parseRoster', () => {
  it('parses agents and skips non-agents', () =>
    expect(parseRoster(FIX).agents.map((a) => a.slug).sort()).toEqual([
      'design--shared-name', 'design-ui-designer', 'engineering--shared-name', 'engineering-frontend-developer',
      'folded', 'marketing-video-optimization-specialist', 'unity-architect']));
  it('nested folder maps to top division', () => expect(get('unity-architect')!.division).toBe('game-development'));
  it('division order and colours come from divisions.json', () =>
    expect(parseRoster(FIX).divisions.map((d) => d.slug)).toEqual(['academic', 'design', 'engineering', 'game-development', 'marketing']));
  it('slug collisions are prefixed', () =>
    expect(parseRoster(FIX).agents.map((a) => a.slug)).toEqual(expect.arrayContaining(['engineering--shared-name', 'design--shared-name'])));
  it('folded description and fallbacks', () => {
    const a = get('folded')!;
    expect(a.description).not.toContain('\n');
    expect(a.emoji).toBe('🤖');
    expect(a.color).toBe(divisionColor('academic'));
    expect(a.vibe).toBeNull();
  });
  it('keeps the persona body', () => expect(get('folded')!.persona).toContain('Folded persona'));

  it('skips a ---js file and never runs its code', () => {
    const d = copyFix();
    (globalThis as Record<string, unknown>).__pwned = false;
    writeFileSync(join(d, 'design', 'evil.md'),
      '---js\n{ name: "Evil", description: "x", x: (globalThis.__pwned = true) }\n---\nbody\n');
    writeFileSync(join(d, 'design', 'evil2.md'),
      '---javascript\n{ name: "Evil", description: "x", x: (globalThis.__pwned = true) }\n---\nbody\n');
    const slugs = parseRoster(d).agents.map((a) => a.slug);
    expect(slugs).not.toContain('evil');
    expect(slugs).not.toContain('evil2');
    expect((globalThis as Record<string, unknown>).__pwned).toBe(false);
  });
  it('skips malformed YAML without crashing', () => {
    const d = copyFix();
    writeFileSync(join(d, 'design', 'bad.md'), '---\nname: [unclosed\ndescription: : :\n---\nbody\n');
    const slugs = parseRoster(d).agents.map((a) => a.slug);
    expect(slugs).not.toContain('bad');
    expect(slugs).toContain('design-ui-designer');
  });
  it('skips non-string or empty name/description', () => {
    const d = copyFix();
    writeFileSync(join(d, 'design', 'n1.md'), '---\nname: 5\ndescription: ok\n---\n');
    writeFileSync(join(d, 'design', 'n2.md'), '---\nname: Ok\ndescription: "  "\n---\n');
    const slugs = parseRoster(d).agents.map((a) => a.slug);
    expect(slugs).not.toContain('n1');
    expect(slugs).not.toContain('n2');
  });
  it('accepts a BOM and CRLF on the first line', () => {
    const d = copyFix();
    writeFileSync(join(d, 'design', 'crlf.md'), '﻿---\r\nname: Crlf\r\ndescription: Windows file\r\n---\r\nbody\r\n');
    expect(parseRoster(d).agents.map((a) => a.slug)).toContain('crlf');
  });
  it('does not follow symlinks out of the repo', () => {
    const d = copyFix();
    const outside = mkdtempSync(join(tmpdir(), 'roster-out-'));
    writeFileSync(join(outside, 'leak.md'), '---\nname: Leak\ndescription: outside\n---\n');
    symlinkSync(join(outside, 'leak.md'), join(d, 'design', 'leak.md'));
    symlinkSync(outside, join(d, 'design', 'linkdir'));
    expect(parseRoster(d).agents.map((a) => a.slug)).not.toContain('leak');
  });
  it('throws a clear error for missing or malformed divisions.json', () => {
    const d = mkdtempSync(join(tmpdir(), 'roster-nodiv-'));
    expect(() => parseRoster(d)).toThrow(/divisions\.json/);
    writeFileSync(join(d, 'divisions.json'), '{ nope');
    expect(() => parseRoster(d)).toThrow(/divisions\.json/);
    writeFileSync(join(d, 'divisions.json'), '{"divisions": 3}');
    expect(() => parseRoster(d)).toThrow(/divisions\.json/);
  });
});

describe('Roster', () => {
  let dir: string;
  let gitCalls: string[][];
  let failGit: boolean;
  let git: GitRunner;
  let roster: Roster;
  beforeEach(() => {
    dir = join(mkdtempSync(join(tmpdir(), 'roster-')), 'repo');
    gitCalls = [];
    failGit = false;
    git = async (args) => {
      gitCalls.push(args);
      if (failGit) throw new Error('network down');
      if (args[0] === 'clone') {
        const dest = args[args.length - 1]!;
        if (existsSync(dest)) throw new Error(`destination path '${dest}' already exists`);
        cpSync(FIX, dest, { recursive: true });
        mkdirSync(join(dest, '.git'));
      }
    };
    roster = new Roster({ dir, url: URL, git, now: () => new Date('2026-11-30T00:00:00.000Z') });
  });

  it('search is case-insensitive over name and description', async () => {
    await roster.ensureCloned();
    expect(roster.list({ q: 'FRONTEND' }).map((a) => a.slug)).toContain('engineering-frontend-developer');
    expect(roster.list({ division: 'academic' }).map((a) => a.slug)).toEqual(['folded']);
    expect(roster.list()[0]).not.toHaveProperty('persona');
    expect(roster.get('folded')?.persona).toBeTruthy();
  });
  it('clones when missing, not when present', async () => {
    const st = await roster.ensureCloned();
    expect(gitCalls[0]).toEqual(['clone', '--depth', '1', URL, dir]);
    expect(st).toEqual({ available: true, error: null, updatedAt: '2026-11-30T00:00:00.000Z' });
    gitCalls.length = 0;
    await roster.ensureCloned();
    expect(gitCalls).toEqual([]);
  });
  it('update pulls fast-forward only', async () => {
    await roster.ensureCloned();
    gitCalls.length = 0;
    await roster.update();
    expect(gitCalls[0]).toEqual(['pull', '--ff-only']);
  });
  it('failed update keeps agents and reports error', async () => {
    await roster.ensureCloned();
    failGit = true;
    const st = await roster.update();
    expect(st).toMatchObject({ available: true });
    expect(st.error).toBeTruthy();
    expect(roster.list().length).toBeGreaterThan(0);
  });
  it('failed clone reports unavailable with an error', async () => {
    failGit = true;
    const st = await roster.ensureCloned();
    expect(st.available).toBe(false);
    expect(st.error).toMatch(/network down/);
  });
  it('malformed divisions.json reports error and unavailable', async () => {
    mkdirSync(join(dir, '.git'), { recursive: true });
    writeFileSync(join(dir, 'divisions.json'), 'garbage');
    const st = await roster.ensureCloned();
    expect(st.available).toBe(false);
    expect(st.error).toMatch(/divisions\.json/);
    expect(existsSync(dir)).toBe(true);
  });
  it('an offline first run is fixed by a later update, which clones', async () => {
    failGit = true;
    expect((await roster.ensureCloned()).available).toBe(false);
    failGit = false;
    gitCalls.length = 0;
    const st = await roster.update();
    expect(gitCalls).toEqual([['clone', '--depth', '1', URL, dir]]);
    expect(st).toMatchObject({ available: true, error: null });
    expect(roster.list().length).toBeGreaterThan(0);
  });
  it('an existing folder without .git is replaced by a clone', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'stale.txt'), 'x');
    const st = await roster.ensureCloned();
    expect(gitCalls[0]?.[0]).toBe('clone');
    expect(st.available).toBe(true);
    expect(existsSync(join(dir, 'stale.txt'))).toBe(false);
  });
  it('a roster dir that is a symlink is unlinked, never emptied through', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'roster-keep-'));
    writeFileSync(join(outside, 'keep.txt'), 'x');
    symlinkSync(outside, dir);
    await roster.ensureCloned();
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true);
  });
  it('a roster dir with a trailing slash is refused, never emptied through a symlink', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'roster-keep-'));
    writeFileSync(join(outside, 'keep.txt'), 'x');
    symlinkSync(outside, dir);
    const r = new Roster({ dir: `${dir}/`, url: URL, git });
    const st = await r.ensureCloned();
    expect(st.available).toBe(false);
    expect(st.error).toMatch(/Bad roster folder/);
    expect(gitCalls).toEqual([]);
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true);
  });
  it('concurrent updates share one git run', async () => {
    await roster.ensureCloned();
    gitCalls.length = 0;
    const [a, b] = await Promise.all([roster.update(), roster.update()]);
    expect(gitCalls).toEqual([['pull', '--ff-only']]);
    expect(a).toEqual(b);
  });
  it('an update during the first clone runs after it', async () => {
    const first = roster.ensureCloned();
    const second = roster.update();
    await Promise.all([first, second]);
    expect(gitCalls).toEqual([['clone', '--depth', '1', URL, dir], ['pull', '--ff-only']]);
  });
  it('falls back to bundledDir when git is unavailable or clone fails', async () => {
    const noGit: GitRunner = async () => {
      throw new Error('spawn git ENOENT');
    };
    const r = new Roster({ dir, url: URL, git: noGit, bundledDir: FIX });
    const st = await r.ensureCloned();
    expect(st.available).toBe(true);
    expect(st.error).toBeNull();
    expect(r.list().length).toBeGreaterThan(0);
    expect(existsSync(join(dir, 'divisions.json'))).toBe(true);
  });
  it('does not mask git clone errors when bundledDir is empty (no divisions.json)', async () => {
    const emptyBundle = mkdtempSync(join(tmpdir(), 'roster-empty-'));
    const noGit: GitRunner = async () => {
      throw new Error('network down');
    };
    const r = new Roster({ dir, url: URL, git: noGit, bundledDir: emptyBundle });
    const st = await r.ensureCloned();
    expect(st.available).toBe(false);
    expect(st.error).toMatch(/network down/);
  });
});

describe('execGit', () => {
  it('rejects URLs other than https:// and file:// before running git', async () => {
    for (const url of ['ssh://host/x', 'git@host:a/b', 'ext::sh -c x', '-u x', '--upload-pack=x', 'http://host/x', '/tmp/repo']) {
      await expect(execGit(['clone', '--depth', '1', url, '/tmp/x'])).rejects.toThrow(/https/);
    }
  });
  it('accepts a file:// URL', async () => {
    const t = mkdtempSync(join(tmpdir(), 'roster-git-'));
    execFileSync('git', ['init', '-q', join(t, 'src')]);
    await execGit(['clone', '--depth', '1', `file://${join(t, 'src')}`, join(t, 'dest')]);
    expect(existsSync(join(t, 'dest', '.git'))).toBe(true);
  });
});
