import type { PullView } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { emptyBox, hasNewer, isChanged, pullLine, reviewAction, withAgentText, type ReviewBox } from '../src/panels/automations/pulls-view';

const pull = (o: Partial<PullView> = {}): PullView => ({
  id: 1, repo: 'acme/shop', number: 7, title: 'Add a cart', author: 'ada', url: 'https://github.com/acme/shop/pull/7', createdAt: '2027-01-02T09:00:00.000Z', state: 'open',
  status: 'ready', headSha: 'a', changed: false, seen: false, taskId: 5, taskStatus: 'done', postedAt: null, postedUrl: null, ...o,
});
const none = { taskId: null, taskStatus: null } as const;

describe('a pull request in the list', () => {
  it.each<[string, Partial<PullView>, string]>([
    ['waiting', { status: 'waiting', ...none }, 'Waiting for its turn'],
    ['a draft', { status: 'draft', ...none }, "Draft: waits until it's ready"],
    ['from outside', { status: 'outsider', ...none }, 'From outside the team'],
    ['merged first', { status: 'skipped', state: 'merged', ...none }, 'Skipped: it was merged first'],
    ['closed first', { status: 'skipped', state: 'closed', ...none }, 'Skipped: it was closed first'],
    ['queued', { status: 'reviewing', taskStatus: 'queued' }, 'Waiting to start'],
    ['at work', { status: 'reviewing', taskStatus: 'working' }, 'Reviewing'],
    ['at the limit', { status: 'reviewing', taskStatus: 'waiting_for_plan' }, 'Waiting for your Claude plan'],
    ['ready', {}, 'Review ready'],
    ['posted', { status: 'posted' }, 'Posted'],
    ['failed', { status: 'ended', taskStatus: 'failed' }, 'Failed'],
    ['stopped', { status: 'ended', taskStatus: 'stopped' }, 'Stopped'],
    ['never started', { status: 'ended', ...none }, "Couldn't start"],
  ])('%s', (_what, o, status) => expect(pullLine(pull(o), true).status).toBe(status));

  it('promises nothing while the automation is off', () => {
    expect(pullLine(pull({ status: 'waiting', ...none }), false).status).toBe('Not reviewed');
    expect(pullLine(pull({ status: 'draft', ...none }), false).status).toBe('Draft, not reviewed');
    expect(pullLine(pull(), false).status).toBe('Review ready');
  });
  it('says what happened to it since', () => {
    expect(pullLine(pull(), true).notes).toEqual([]);
    expect(pullLine(pull({ changed: true }), true).notes).toEqual(['Changed since its review']);
    expect(pullLine(pull({ changed: true, state: 'merged', status: 'posted' }), true).notes).toEqual(['Merged', 'Changed since its review']);
    expect(pullLine(pull({ state: 'closed' }), true).notes).toEqual(['Closed']);
    expect(pullLine(pull({ status: 'skipped', state: 'merged', ...none }), true).notes).toEqual([]);
  });
  it.each<[PullView['status'], string | null]>([
    ['waiting', 'Review'], ['draft', 'Review'], ['outsider', 'Review'], ['skipped', 'Review anyway'], ['reviewing', null], ['ready', 'Review again'], ['posted', 'Review again'], ['ended', 'Review again'],
  ])('%s offers %s', (status, action) => expect(reviewAction(pull({ status }))).toBe(action));
});

describe('the text of a review', () => {
  const box = (...texts: (string | null)[]): ReviewBox => texts.reduce<ReviewBox>(withAgentText, emptyBox);
  it("is the agent's, and follows its new messages", () => {
    expect(box('One')).toEqual({ from: 'One', text: 'One' });
    expect(box('One', 'Two')).toEqual({ from: 'Two', text: 'Two' });
    expect(isChanged(box('One'))).toBe(false);
    expect(isChanged(emptyBox)).toBe(false);
  });
  it('stays while the agent is at work again', () => expect(box('One', null)).toEqual({ from: 'One', text: 'One' }));
  it("is never replaced once the owner changed it, but says there is a newer one", () => {
    const mine = { ...box('One'), text: 'Mine' };
    expect(isChanged(mine)).toBe(true);
    expect(hasNewer(mine, 'One')).toBe(false);
    const after = withAgentText(mine, 'Two');
    expect(after).toEqual(mine);
    expect(hasNewer(after, 'Two')).toBe(true);
    expect(hasNewer(after, null)).toBe(false);
  });
  it('an owner who undoes the change gets the newer one', () => expect(withAgentText({ from: 'One', text: 'One' }, 'Two')).toEqual({ from: 'Two', text: 'Two' }));
});
