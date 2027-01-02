import { PULLS_KEPT, TASK_STATUSES, type TaskStatus } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import type { GitHubPull } from '../../src/github/client.js';
import { fold, isWaiting, next, overflow, pullStatus, reachedKnown, type Watch } from '../../src/reviews/pulls.js';
import type { AutomationPullRow, AutomationRunRow, TaskRow } from '../../src/store/types.js';

const at = (minute: number): string => new Date(Date.parse('2027-01-02T10:00:00.000Z') + minute * 60_000).toISOString();
const watch = (o: Partial<Watch> = {}): Watch => ({ since: at(0), syncedAt: null, authors: 'mine', me: 'ada', ...o });
const pull = (o: Partial<GitHubPull> = {}): GitHubPull => ({
  number: 7, title: 'Add a cart', author: 'ada', bot: false, association: 'OWNER', draft: false, state: 'open', createdAt: at(1), updatedAt: o.createdAt ?? at(1), headSha: 'a'.repeat(40), ...o,
});
const row = (o: Partial<AutomationPullRow> = {}): AutomationPullRow => ({
  id: 1, automationId: 1, repo: 'acme/shop', number: 7, title: 'Add a cart', author: 'ada', draft: false, state: 'open', createdAt: at(1), headSha: 'a'.repeat(40), trusted: true,
  runId: null, seen: false, postedAt: null, postedUrl: null, ...o,
});
/** What a new pull request shows right after it was found, or null when it isn't recorded. */
const shows = (p: Partial<GitHubPull>, w: Partial<Watch> = {}): string | null => {
  const added = fold([], [pull(p)], watch(w)).add[0];
  return added ? pullStatus(row(added), undefined, undefined) : null;
};

describe('which pull requests count', () => {
  it('only mine: the owner\'s, in anyone\'s repo and however the name is written', () => {
    expect(shows({})).toBe('waiting');
    expect(shows({ author: 'Ada', association: 'NONE' })).toBe('waiting');
    for (const association of ['OWNER', 'MEMBER', 'COLLABORATOR', 'CONTRIBUTOR', 'NONE']) expect(shows({ author: 'bob', association })).toBeNull();
  });
  it('everyone\'s: the team\'s by themselves, anyone else\'s when the owner says so', () => {
    const w = { authors: 'everyone' } as const;
    expect(shows({ association: 'NONE' }, w)).toBe('waiting'); // the owner, in someone else's repo
    for (const association of ['OWNER', 'MEMBER', 'COLLABORATOR']) expect(shows({ author: 'bob', association }, w)).toBe('waiting');
    for (const association of ['CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER', 'MANNEQUIN', 'NONE', 'SOMETHING_NEW']) expect(shows({ author: 'eve', association }, w)).toBe('outsider');
    expect(shows({ author: 'helper[bot]', association: 'COLLABORATOR', bot: true }, w)).toBe('outsider');
  });
  it('a draft waits until it is ready', () => {
    expect(shows({ draft: true })).toBe('draft');
    expect(shows({ draft: true, author: 'eve', association: 'NONE' }, { authors: 'everyone' })).toBe('draft');
    const known = row({ draft: true });
    const { update } = fold([known], [pull({ draft: false })], watch());
    expect(update).toEqual([{ id: 1, patch: { draft: false } }]);
    expect(isWaiting({ ...known, ...update[0]!.patch })).toBe(true);
  });
  it('new is after the time it was turned on, not at it', () => {
    expect(shows({ createdAt: at(0) })).toBeNull();
    expect(shows({ createdAt: at(-60), updatedAt: at(5) })).toBeNull(); // an old one that changed
    expect(shows({ createdAt: at(1 / 60) })).toBe('waiting');
  });
  it('merged or closed before a check is recorded as skipped, and waits again when it is opened again', () => {
    expect(shows({ state: 'merged' })).toBe('skipped');
    expect(shows({ state: 'closed' })).toBe('skipped');
    const closed = row({ state: 'closed' });
    const { update } = fold([closed], [pull()], watch());
    expect(update).toEqual([{ id: 1, patch: { state: 'open' } }]);
    expect(pullStatus({ ...closed, ...update[0]!.patch }, undefined, undefined)).toBe('waiting');
  });
  it('updates what changed, and only that', () => {
    const known = [row(), row({ id: 2, number: 8, runId: 3, seen: true, postedAt: at(3), postedUrl: 'u' })];
    const headSha = 'b'.repeat(40);
    const r = fold(known, [pull({ title: 'Add a basket', headSha }), pull({ number: 8 })], watch());
    expect(r).toMatchObject({ update: [{ id: 1, patch: { title: 'Add a basket', headSha } }], add: [] });
    expect(Object.keys(r.update[0]!.patch).sort()).toEqual(['headSha', 'title']);
    // Someone who joined the team meanwhile.
    expect(fold([row({ author: 'bob', trusted: false })], [pull({ author: 'bob', association: 'MEMBER' })], watch({ authors: 'everyone' })).update).toEqual([{ id: 1, patch: { trusted: true } }]);
  });
  it('a known one is kept up to date whoever counts now', () => {
    expect(fold([row({ author: 'bob' })], [pull({ author: 'bob', state: 'merged', association: 'MEMBER' })], watch()).update).toEqual([{ id: 1, patch: { state: 'merged' } }]);
  });
  it('takes one that is on two pages once, as it was last', () => {
    const r = fold([], [pull({ title: 'New', updatedAt: at(9) }), pull({ title: 'Old', updatedAt: at(2) })], watch());
    expect(r.add.map((p) => p.title)).toEqual(['New']);
  });
});

describe('how far it has read', () => {
  it('is the newest change seen, and never goes back', () => {
    expect(fold([], [], watch()).syncedAt).toBeNull();
    expect(fold([], [pull({ updatedAt: at(4) }), pull({ number: 8, author: 'bob', updatedAt: at(6) })], watch()).syncedAt).toBe(at(6));
    expect(fold([], [pull({ updatedAt: at(4) })], watch({ syncedAt: at(9) })).syncedAt).toBe(at(9));
    expect(fold([], [], watch({ syncedAt: at(9) })).syncedAt).toBe(at(9));
  });
  it('stops at a page that reaches what it knows, with 5 minutes of overlap', () => {
    const page = (lastUpdated: number, n = 100): GitHubPull[] => Array.from({ length: n }, () => pull({ updatedAt: at(lastUpdated) }));
    expect(reachedKnown(page(56), { since: at(0), syncedAt: at(60) })).toBe(false);
    expect(reachedKnown(page(55), { since: at(0), syncedAt: at(60) })).toBe(false);
    expect(reachedKnown(page(54), { since: at(0), syncedAt: at(60) })).toBe(true);
    expect(reachedKnown(page(-4), { since: at(0), syncedAt: null })).toBe(false);
    expect(reachedKnown(page(-6), { since: at(0), syncedAt: null })).toBe(true);
    expect(reachedKnown(page(99, 99), { since: at(0), syncedAt: at(60) })).toBe(true); // the last page
    expect(reachedKnown([], { since: at(0), syncedAt: at(60) })).toBe(true);
  });
});

describe('what comes next', () => {
  it('is the one that has waited longest and may start by itself', () => {
    const rows = [
      row({ id: 1, createdAt: at(9) }), row({ id: 2, createdAt: at(1), draft: true }), row({ id: 3, createdAt: at(2), trusted: false }), row({ id: 4, createdAt: at(3), state: 'merged' }),
      row({ id: 5, createdAt: at(4), runId: 12 }), row({ id: 6, createdAt: at(6) }), row({ id: 7, createdAt: at(7) }),
    ];
    expect(next(rows)?.id).toBe(6);
    expect(rows.filter(isWaiting).map((r) => r.id)).toEqual([1, 6, 7]);
    expect(next(rows.slice(1, 5))).toBeUndefined();
  });
});

describe('forgetting old ones', () => {
  const rows = (n: number, o: (i: number) => Partial<AutomationPullRow> = () => ({ runId: 1 })) => Array.from({ length: n }, (_, i) => row({ id: i + 1, createdAt: at(i), ...o(i) }));
  it('keeps what fits', () => {
    expect(overflow(rows(PULLS_KEPT), PULLS_KEPT)).toEqual({ drop: [], since: null });
    expect(overflow(rows(PULLS_KEPT + 1), PULLS_KEPT)).toEqual({ drop: [1], since: at(0) });
    expect(overflow(rows(PULLS_KEPT + 3).reverse(), PULLS_KEPT)).toEqual({ drop: [1, 2, 3], since: at(2) });
  });
  it('forgets the ones that aren\'t waiting first, and waiting ones only when it must', () => {
    expect(overflow(rows(5, (i) => ({ runId: i === 2 || i === 4 ? 1 : null })), 4)).toEqual({ drop: [3], since: at(2) });
    expect(overflow(rows(5, (i) => ({ runId: i === 4 ? 1 : null })), 3)).toEqual({ drop: [5, 1], since: at(4) });
  });
});

describe('what a row shows', () => {
  const run = (o: Partial<AutomationRunRow> = {}) => ({ id: 3, skipReason: null, ...o }) as AutomationRunRow;
  const task = (status: TaskStatus) => ({ id: 4, status }) as TaskRow;
  const reviewed = row({ runId: 3 });
  it('a review that goes on, is ready, posted or over', () => {
    const live: TaskStatus[] = ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'];
    for (const s of TASK_STATUSES) expect([s, pullStatus(reviewed, run(), task(s))]).toEqual([s, live.includes(s) ? 'reviewing' : s === 'done' ? 'ready' : 'ended']);
    const posted = row({ runId: 3, postedAt: at(9) });
    expect(pullStatus(posted, run(), task('done'))).toBe('posted');
    expect(pullStatus(posted, run(), task('working'))).toBe('reviewing'); // a reply
    expect(pullStatus(posted, run(), task('failed'))).toBe('posted');
    expect(pullStatus(posted, undefined, undefined)).toBe('posted'); // its run is gone, its comment isn't
  });
  it('a review without a run or a task is over', () => {
    expect(pullStatus(reviewed, undefined, undefined)).toBe('ended');
    expect(pullStatus(reviewed, run(), undefined)).toBe('ended');
    expect(pullStatus(reviewed, run({ skipReason: 'pull_closed' }), task('done'))).toBe('ended');
  });
  it('whatever becomes of the pull request, its review stays', () => {
    expect(pullStatus(row({ runId: 3, state: 'merged' }), run(), task('done'))).toBe('ready');
    expect(pullStatus(row({ runId: 3, trusted: false }), run(), task('done'))).toBe('ready');
  });
});
