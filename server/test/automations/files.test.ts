import { describe, expect, it } from 'vitest';
import { compare, FILES_WAIT_MS, isFollowOn, readyFiles, runNowOrder, take } from '../../src/automations/files.js';
import type { FolderFile } from '../../src/automations/watched-folder.js';
import type { AutomationFileRow } from '../../src/store/types.js';

const NOW = new Date('2027-01-02T12:00:00.000Z');
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
let id = 0;
const row = (name: string, over: Partial<AutomationFileRow> = {}): AutomationFileRow => ({
  id: ++id, automationId: 1, name, size: 1, modifiedMs: 1, firstSeenAt: ago(0), handled: false, runId: null, duringRun: false, ...over,
});
const file = (name: string, over: Partial<FolderFile> = {}): FolderFile => ({ name, size: 1, modifiedMs: 1, ...over });
const names = (files: { name: string }[]): string[] => files.map((f) => f.name);

describe('compare', () => {
  it('tells new, changed and unchanged waiting files apart, and what is gone', () => {
    const seen = [row('same'), row('grew'), row('later'), row('left'), row('done', { handled: true }), row('old', { handled: true })];
    const found = [file('same'), file('grew', { size: 2 }), file('later', { modifiedMs: 2 }), file('done', { size: 9 }), file('new')];
    const c = compare(seen, found);
    expect(c.still.map((f) => f.name)).toEqual(['same']);
    expect(c.changed).toEqual([file('grew', { size: 2 }), file('later', { modifiedMs: 2 })]);
    expect(c.added).toEqual([file('new')]);
    expect(c.gone.sort()).toEqual(['left', 'old']); // whether it was handled or not
  });
  it('a handled file is in no list, changed or not', () => {
    const c = compare([row('a', { handled: true }), row('b', { handled: true })], [file('a'), file('b', { size: 5 })]);
    expect(c).toEqual({ gone: [], added: [], changed: [], still: [] });
  });
  it('takes names as they are, even those an object would confuse', () =>
    expect(names(compare([], [file('__proto__'), file('constructor')]).added)).toEqual(['__proto__', 'constructor']));
});

describe('readyFiles', () => {
  const a = row('a', { firstSeenAt: ago(60_000) });
  const b = row('b', { firstSeenAt: ago(120_000) });
  const growing = row('growing', { firstSeenAt: ago(180_000) });

  it('waits for the whole drop, then gives it, longest waiting first', () => {
    expect(readyFiles([a, b, growing], new Set(['a', 'b']), NOW)).toEqual([]);
    expect(names(readyFiles([a, b, growing], new Set(['a', 'b', 'growing']), NOW))).toEqual(['growing', 'b', 'a']);
  });
  it('goes on without the rest once a settled one has waited 10 minutes', () => {
    const waited = (ms: number) => names(readyFiles([a, { ...b, firstSeenAt: ago(ms) }, growing], new Set(['a', 'b']), NOW));
    expect(waited(FILES_WAIT_MS - 1)).toEqual([]);
    expect(waited(FILES_WAIT_MS)).toEqual(['b', 'a']);
  });
  it('a file that never settles is not itself a reason to start', () =>
    expect(readyFiles([a, { ...growing, firstSeenAt: ago(FILES_WAIT_MS * 3) }], new Set(['a']), NOW)).toEqual([]));
  it('gives none when none wait, or none has settled', () => {
    expect(readyFiles([], new Set(), NOW)).toEqual([]);
    expect(readyFiles([{ ...a, firstSeenAt: ago(FILES_WAIT_MS) }], new Set(), NOW)).toEqual([]);
  });
  it('files seen at the same time go by name', () =>
    expect(names(readyFiles([row('b'), row('a')], new Set(['a', 'b']), NOW))).toEqual(['a', 'b']));
});

describe('take', () => {
  const many = (n: number, length: number) => Array.from({ length: n }, (_, i) => file(`${i}`.padEnd(length, 'x')));
  it('at most 50 files, from the front', () => {
    const files = many(120, 10);
    expect(take('Inbox', files)).toEqual(files.slice(0, 50));
    expect(take('Inbox', files.slice(0, 3))).toHaveLength(3);
    expect(take('Inbox', [])).toEqual([]);
  });
  it('at most 6,000 characters as the note writes them, folder and quotes included', () => {
    expect(take('Inbox', many(50, 250))).toHaveLength(23); // 258 each
    expect(take('F'.repeat(200), many(50, 250))).toHaveLength(13); // 453 each
    expect(take('Inbox', Array.from({ length: 50 }, (_, i) => file(`${i}`.padEnd(200, '"'))))).toHaveLength(14); // every quote is written as two, so about 406 each
  });
  it('always takes one', () => expect(take('F'.repeat(7000), many(2, 10))).toHaveLength(1));
});

describe('runNowOrder', () => {
  it('first what no run has had, then what a run had longest ago', () => {
    const seen = [
      row('second', { handled: true, runId: 8 }), row('first', { handled: true, runId: 3 }), row('left alone', { handled: true, firstSeenAt: ago(5_000) }),
      row('waiting', { firstSeenAt: ago(9_000) }),
    ];
    expect(names(runNowOrder(seen, ['second', 'brand new', 'first', 'left alone', 'waiting'].map((n) => file(n)), true)))
      .toEqual(['waiting', 'left alone', 'brand new', 'first', 'second']);
  });
  it('files of one run go by when they were first seen, then by name', () => {
    const had = { handled: true, runId: 3 };
    const seen = [row('b', had), row('a', had), row('c', { ...had, firstSeenAt: ago(1_000) })];
    expect(names(runNowOrder(seen, [file('a'), file('b'), file('c')], false))).toEqual(['c', 'a', 'b']);
  });
  it('leaves out only a waiting file that changed since the last check, and only while the folder is watched', () => {
    const seen = [row('growing'), row('waiting'), row('edited', { handled: true, runId: 1 })];
    const found = [file('growing', { size: 2 }), file('waiting'), file('edited', { size: 2 })];
    expect(names(runNowOrder(seen, found, true))).toEqual(['waiting', 'edited']);
    expect(names(runNowOrder(seen, found, false))).toEqual(['growing', 'waiting', 'edited']);
  });
  it('gives the files as they are now', () =>
    expect(runNowOrder([row('a', { handled: true, runId: 1 })], [file('a', { size: 7, modifiedMs: 9 })], true)).toEqual([file('a', { size: 7, modifiedMs: 9 })]));
  it('goes round a folder of 120 files in three runs', () => {
    const found = Array.from({ length: 120 }, (_, i) => file(`f${String(i).padStart(3, '0')}`));
    let seen: AutomationFileRow[] = [];
    const had = new Set<string>();
    for (const run of [1, 2, 3]) {
      const taken = take('Inbox', runNowOrder(seen, found, false));
      expect(taken).toHaveLength(50);
      seen = [...seen.filter((s) => !names(taken).includes(s.name)), ...taken.map((f) => row(f.name, { handled: true, runId: run }))];
      for (const f of taken) had.add(f.name);
    }
    expect(had.size).toBe(120);
  });
});

describe('isFollowOn', () => {
  it('only when every file appeared during a run', () => {
    expect(isFollowOn([row('a', { duringRun: true }), row('b', { duringRun: true })])).toBe(true);
    expect(isFollowOn([row('a', { duringRun: true }), row('b')])).toBe(false);
  });
});
