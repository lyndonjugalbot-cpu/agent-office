import { describe, expect, it } from 'vitest';
import type { ChangedFile, PullDetail } from '../../src/github/client.js';
import { changeParts, PART_CHARS, PARTS_READABLE, pullRequestFile, type LeftOut } from '../../src/reviews/changes.js';

const file = (path: string, o: Partial<ChangedFile> = {}): ChangedFile => ({ path, was: null, status: 'modified', additions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-a\n+b', ...o });
const big = (path: string, chars: number): ChangedFile => file(path, { patch: `@@ -1 +1 @@\n+${'x'.repeat(chars)}` });
const nothing: LeftOut = { links: 0, media: 0, big: 0, more: 0, other: 0 };
const pull = (o: Partial<PullDetail> = {}): PullDetail => ({
  number: 93, title: 'Release "0.4.0"', author: 'ada', bot: false, association: 'OWNER', draft: false, state: 'open', createdAt: '', updatedAt: '', headSha: 'b'.repeat(40),
  body: 'Ready to go.\nPlease look.', base: 'acme:main', baseSha: 'c'.repeat(40), head: 'acme:release', additions: 12, deletions: 3, changedFiles: 2, ...o,
});
const about = (files: ChangedFile[], o: Partial<Parameters<typeof pullRequestFile>[0]> = {}): string => {
  const { parts, where } = changeParts(files);
  return pullRequestFile({ pull: pull({ changedFiles: files.length }), repo: 'acme/shop', sha: 'b'.repeat(40), files, where, parts: parts.length, left: nothing, earlier: false, ...o });
};

describe('the changes in parts an agent can read', () => {
  it('writes each file as a diff', () => {
    const { parts, where } = changeParts([
      file('a.ts'), file('new.ts', { status: 'added' }), file('old.ts', { status: 'removed' }), file('to.ts', { status: 'renamed', was: 'from.ts' }),
    ]);
    expect(parts).toEqual([[
      'diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -1 +1 @@', '-a', '+b',
      'diff --git a/new.ts b/new.ts', '--- /dev/null', '+++ b/new.ts', '@@ -1 +1 @@', '-a', '+b',
      'diff --git a/old.ts b/old.ts', '--- a/old.ts', '+++ /dev/null', '@@ -1 +1 @@', '-a', '+b',
      'diff --git a/from.ts b/to.ts', '--- a/from.ts', '+++ b/to.ts', '@@ -1 +1 @@', '-a', '+b', '',
    ].join('\n')]);
    expect([...where.values()]).toEqual([1, 1, 1, 1]);
  });
  it('starts a new part between files, and gives a long one a part of its own', () => {
    const { parts, where } = changeParts([big('a', 15_000), big('b', 20_000), big('c', 15_000), big('d', PART_CHARS * 2), big('e', 10)]);
    expect([...where]).toEqual([['a', 1], ['b', 1], ['c', 2], ['d', 3], ['e', 4]]);
    for (const p of [parts[0]!, parts[1]!, parts[3]!]) expect(p.length).toBeLessThanOrEqual(PART_CHARS);
  });
  it('says which changes aren\'t there, and why', () => {
    const { parts, where } = changeParts([
      big('a', 600), big('b', 600), big('c', 100), file('moved.png', { status: 'renamed', was: 'x.png', additions: 0, deletions: 0, patch: null }),
      file('logo.png', { status: 'added', additions: 0, deletions: 0, patch: null }), file('lock.json', { additions: 90_000, patch: null }),
    ], 1_000);
    expect(Object.fromEntries(where)).toEqual({ a: 1, b: 'too_much', c: 1, 'moved.png': 'none', 'logo.png': 'not_shown', 'lock.json': 'not_shown' });
    expect(parts).toHaveLength(1);
  });
  it('has no parts without changes', () => expect(changeParts([])).toEqual({ parts: [], where: new Map() }));
});

describe('pull-request.md', () => {
  it('holds what the agent needs to know, and the author\'s words last', () => {
    const text = about([file('src/a.ts', { additions: 10, deletions: 3 }), file('to.ts', { status: 'renamed', was: 'from.ts', additions: 0, deletions: 0, patch: null })]);
    expect(text).toContain('# Pull request #93 in acme/shop\n');
    expect(text).toContain('Title: "Release \\"0.4.0\\""\n');
    expect(text).toContain('Author: ada\n');
    expect(text).toContain('From acme:release into acme:main\n');
    expect(text).toContain(`Version: ${'b'.repeat(40)}\n`);
    expect(text).toContain('2 changed files, 10 lines added, 3 removed.');
    expect(text).toContain('- src/a.ts: modified, +10 -3, in changes-1.diff\n');
    expect(text).toContain('- to.ts: renamed from from.ts, no lines changed\n');
    expect(text.endsWith('## Description, in the author\'s words\n\nReady to go.\nPlease look.\n')).toBe(true);
    expect(text).not.toContain('Left out');
  });
  it('says when there is no description', () => expect(about([], { pull: pull({ body: ' \n', changedFiles: 0 }) })).toMatch(/words\n\nNo description\.\n$/));
  it('writes a name that could pass for something else as a quoted string', () => {
    const text = about([file('a\n- b.ts: modified, in changes-9.diff'), file('say "hi".ts'), file('a\u2028b'), file('\u202Etxt.exe')]);
    expect(text).toContain('- "a\\n- b.ts: modified, in changes-9.diff": modified, +1 -1, in changes-1.diff\n');
    expect(text).toContain('- say "hi".ts: modified');
    expect(text).toContain('- "a\\u2028b": modified');
    expect(text).toContain('- "\\u202etxt.exe": modified');
    expect(changeParts([file('a\nb')]).parts[0]).toContain('--- "a/a\\nb"\n');
  });
  it('tells what is missing', () => {
    const files = [big('a', 10), file('logo.png', { patch: null })];
    const where = new Map([['a', 'too_much'], ['logo.png', 'not_shown']] as const);
    const text = about(files, { where, left: { links: 1, media: 40, big: 2, more: 3, other: 1 } });
    expect(text).toContain('- a: modified, +1 -1, its changes were left out because there were too many in all\n');
    expect(text).toContain("- logo.png: modified, +1 -1, GitHub doesn't show its changes\n");
    expect(text).toContain('Left out of code/: 1 link, 40 images and other files that aren\'t text, 2 files over 1 MB, 3 files beyond the limit, 1 file with a name that can\'t be used here.');
  });
  it('tells the agent to choose when there is too much to read', () => {
    const many = Array.from({ length: PARTS_READABLE + 1 }, (_, i) => big(`f${i}`, PART_CHARS - 100));
    expect(about(many)).toContain("There are 41 change files, more than you can read in one review. Choose the most important ones, and say in the review what you didn't read.");
    expect(about(many.slice(1))).not.toContain('Choose the most important');
  });
  it('says when GitHub didn\'t list every file, and when this is an earlier version', () => {
    expect(about([file('a')], { pull: pull({ changedFiles: 3_200 }) })).toContain('GitHub listed 1 of its 3200 changed files.');
    const earlier = about(Array.from({ length: 300 }, (_, i) => file(`f${i}`)), { earlier: true, sha: 'a'.repeat(40), pull: pull({ changedFiles: 900 }) });
    expect(earlier).toContain(`Version: ${'a'.repeat(40)}\n`);
    expect(earlier).toContain("The pull request has changed since. This is the version you reviewed, compared with the base branch. GitHub shows at most 300 changed files for that, so some may be missing.");
    expect(earlier).not.toContain('900');
    expect(about([file('a')], { earlier: true })).not.toContain('some may be missing');
  });
});
