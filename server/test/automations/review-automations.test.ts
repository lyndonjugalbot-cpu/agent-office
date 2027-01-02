import { REVIEW_NEEDS_CLAUDE, type Automation } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AutomationClock } from '../../src/automations/clock.js';
import { AbortError } from '../../src/errors.js';
import type { AutomationPullRow } from '../../src/store/types.js';
import { DAILY, DONE, EVERYONE, FAIL, FILES, Harness, HOLD, MINE } from './harness.js';

let h: Harness;
beforeEach(() => {
  h = new Harness();
  h.place = async () => ({ folder: h.folder, release: async () => {} });
  h.reviewInfo = { problem: () => null, newReviews: () => 0 };
});
afterEach(() => h.close());

const create = (o: Parameters<Harness['body']>[0] = {}): Automation => h.automations.create(h.body({ name: 'Reviews', start: MINE, ...o }));
const stored = (id: number) => h.store.automations.get(id)!;
const view = (id: number): Automation => h.automations.list().find((a) => a.id === id)!;
const add = (automationId: number, o: Partial<AutomationPullRow> = {}): AutomationPullRow => h.store.automationPulls.insert({
  automationId, repo: 'acme/shop', number: 7, title: 'Add a cart', author: 'ada', draft: false, state: 'open', createdAt: h.now.toISOString(), headSha: 'a'.repeat(40), trusted: true,
  runId: null, seen: false, postedAt: null, postedUrl: null, ...o,
});
const numbers = (id: number): number[] => h.store.automationPulls.list(id).map((p) => p.number).sort();
/** Starts a review as a check does. */
const review = (id: number, pull = add(id), trigger: 'pull_request' | 'manual' = 'pull_request') => {
  const run = h.store.transaction(() => h.automations.recordReview(id, trigger, pull));
  h.automations.startTask(run);
  return run;
};
const switchAgent = (provider: string, i = 0): void => {
  h.team.edit(h.agents[i]!, { provider: provider as 'claude' });
};

describe('saving an automation that reviews pull requests', () => {
  it('looks for pull requests from now on', () => {
    const a = create();
    expect(a).toMatchObject({ start: MINE, enabled: true, nextRunAt: null, repo: null, waitingPulls: 0, newReviews: 0, problem: null });
    expect(stored(a.id)).toMatchObject({ pullsSince: h.now.toISOString(), pullsRepo: null, pullsSyncedAt: null });
    expect(stored(create({ enabled: false }).id).pullsSince).toBeNull();
    expect(stored(create({ start: DAILY }).id).pullsSince).toBeNull();
  });
  it('has one step, by an agent on Claude', () => {
    const two = [...h.body().steps, ...h.body().steps];
    expect(() => create({ steps: two })).toThrow('A review has one step.');
    switchAgent('chatgpt', 1);
    expect(() => create({ agent: 1 })).toThrow('Reviews need a Claude agent.');
    expect(h.automations.list()).toEqual([]);
    const a = create();
    expect(() => h.automations.edit(a.id, { steps: two })).toThrow('A review has one step.');
    expect(() => h.automations.edit(a.id, { steps: h.body({ agent: 1 }).steps })).toThrow('Reviews need a Claude agent.');
    const daily = create({ start: DAILY, steps: two });
    expect(() => h.automations.edit(daily.id, { start: MINE })).toThrow('A review has one step.');
  });
  it('can still be renamed and turned off when its agent was switched', () => {
    const a = create();
    switchAgent('chatgpt');
    const { steps } = h.body();
    expect(h.automations.edit(a.id, { name: 'Other', start: MINE, steps }).name).toBe('Other');
    expect(h.automations.edit(a.id, { enabled: false }).enabled).toBe(false);
    expect(() => h.automations.edit(a.id, { enabled: true })).toThrow('Reviews need a Claude agent.');
  });
  it('starts afresh when it is turned on, or gets another project, authors or this start', () => {
    const other = h.store.projects.insert({ name: 'Q', folderPath: h.folder, brief: '', createdAt: '2026-12-01T10:00:00.000Z' }).id;
    const old = h.now.toISOString();
    const begin = (o = {}) => {
      const a = create(o);
      add(a.id, { number: 1 });
      add(a.id, { number: 2, runId: 99 });
      h.store.automations.update(a.id, { pullsRepo: 'acme/shop', pullsSyncedAt: old, pullsSince: old });
      return a.id;
    };
    const later = () => void (h.now = new Date(h.now.getTime() + 60_000));
    const fresh = (id: number, repo: string | null = 'acme/shop') => {
      expect(stored(id)).toMatchObject({ pullsSince: h.now.toISOString(), pullsSyncedAt: null, pullsRepo: repo });
      expect(numbers(id)).toEqual([2]); // a finished review stays
    };
    let id = begin();
    later();
    h.automations.edit(id, { name: 'Other', start: MINE, steps: h.body().steps });
    h.automations.edit(id, { steps: h.body({ instructions: 'Be strict' }).steps });
    expect(stored(id)).toMatchObject({ pullsSince: old, pullsSyncedAt: old });
    expect(numbers(id)).toEqual([1, 2]);
    h.automations.edit(id, { start: EVERYONE });
    fresh(id);
    id = begin();
    later();
    h.automations.edit(id, { enabled: false });
    expect(numbers(id)).toEqual([1, 2]);
    later();
    h.automations.edit(id, { enabled: true });
    fresh(id);
    id = begin();
    later();
    h.automations.edit(id, { steps: [{ ...h.body().steps[0]!, projectId: other }] });
    fresh(id, null);
    // Off, it starts afresh once it is turned on.
    id = begin();
    later();
    h.automations.edit(id, { enabled: false });
    h.automations.edit(id, { start: EVERYONE });
    expect(stored(id).pullsSince).toBeNull();
    expect(numbers(id)).toEqual([2]);
  });
  it('turns into another kind and back', () => {
    const daily = create({ start: DAILY });
    expect(h.automations.edit(daily.id, { start: MINE })).toMatchObject({ start: MINE, nextRunAt: null });
    expect(stored(daily.id).pullsSince).toBe(h.now.toISOString());
    add(daily.id, { runId: 99 });
    h.store.automations.update(daily.id, { pullsRepo: 'acme/shop', pullsSyncedAt: 'x' });
    expect(h.automations.edit(daily.id, { start: DAILY }).nextRunAt).not.toBeNull();
    expect(stored(daily.id)).toMatchObject({ pullsSince: null, pullsRepo: null, pullsSyncedAt: null });
    expect(numbers(daily.id)).toEqual([]);
    h.automations.edit(daily.id, { start: FILES });
    h.automations.edit(daily.id, { start: MINE });
    expect(stored(daily.id)).toMatchObject({ filesPath: null, pullsSince: h.now.toISOString() });
  });
  it('is deleted with its records', async () => {
    const a = create();
    review(a.id);
    expect(() => h.automations.remove(a.id)).toThrow('Stop the current run');
    h.sched.stop(h.task(a.id).id);
    await h.ended(h.task(a.id).id);
    h.automations.remove(a.id);
    expect(numbers(a.id)).toEqual([]);
    expect(h.automations.reviewing(a.id)).toBeNull();
  });
  it('turns off when its agent leaves', () => {
    const a = create();
    h.team.fire(h.agents[0]!);
    expect(view(a.id)).toMatchObject({ enabled: false, offReason: 'agent_fired' });
    expect(h.automations.reviewBlocked(a.id)).toBe('This agent has left the team.');
  });
});

describe('a review as one of its runs', () => {
  it('is recorded for its pull request, offline', async () => {
    h.script(DONE);
    const a = create();
    const pull = add(a.id, { seen: true, postedAt: 'x', postedUrl: 'u' });
    const run = review(a.id, pull);
    expect(run).toMatchObject({ trigger: 'pull_request', internet: false, unattended: true, skipReason: null });
    expect(JSON.parse(run.pullJson!)).toEqual({ repo: 'acme/shop', number: 7, title: 'Add a cart', sha: null });
    expect(h.store.automationPulls.get(pull.id)).toMatchObject({ runId: run.id, seen: false, postedAt: null, postedUrl: null });
    await h.ended(h.task(a.id).id);
    expect(h.calls[0]!.prompt).toContain('This is pull request #7, "Add a cart".');
    expect(h.automations.runs(a.id)[0]).toMatchObject({ trigger: 'pull_request', pull: { number: 7, title: 'Add a cart' }, status: 'done', result: 'All good' });
  });
  it('tells what is needed to start one', async () => {
    const a = create({ start: EVERYONE });
    expect(h.automations.reviewing(a.id)).toMatchObject({ authors: 'everyone', projectId: h.projectId, row: { id: a.id } });
    expect(h.automations.reviewing(create({ start: DAILY }).id)).toBeNull();
    expect(h.automations.reviewBlocked(a.id)).toBeNull();
    switchAgent('chatgpt');
    expect(h.automations.reviewBlocked(a.id)).toBe(REVIEW_NEEDS_CLAUDE);
    switchAgent('claude');
    review(a.id);
    expect(h.automations.reviewBlocked(a.id)).toBe('This automation is still running');
    h.sched.stop(h.task(a.id).id);
    await h.ended(h.task(a.id).id);
    h.store.projects.update(h.projectId, { folderPath: `${h.folder}/gone` });
    expect(h.automations.reviewBlocked(a.id)).toBe('Project folder not found');
    expect(() => h.automations.runNow(a.id)).toThrow();
  });
  it('turning off stops one that hasn\'t started, but not one the owner started', () => {
    h.signedIn = false; // nothing starts
    for (const [trigger, status] of [['pull_request', 'stopped'], ['manual', 'queued']] as const) {
      const a = create();
      review(a.id, add(a.id), trigger);
      h.automations.edit(a.id, { enabled: false });
      expect([trigger, h.task(a.id).status]).toEqual([trigger, status]);
    }
  });
  it('turning off also stops one that is still getting its pull request, but not one the owner started', async () => {
    for (const [trigger, aborted, status] of [['pull_request', true, 'stopped'], ['manual', false, 'working']] as const) {
      let signal!: AbortSignal;
      h.place = (_task, s) => new Promise((_resolve, reject) => {
        signal = s;
        s.addEventListener('abort', () => reject(new AbortError('Stopped')), { once: true });
      });
      const a = create();
      review(a.id, add(a.id), trigger);
      const { id } = h.task(a.id);
      await h.until(() => h.sched.view(id).currentAction === 'Getting the pull request');
      h.automations.edit(a.id, { enabled: false });
      expect([trigger, signal.aborted]).toEqual([trigger, aborted]);
      if (aborted) await h.ended(id);
      expect([trigger, h.task(a.id).status, h.calls.length]).toEqual([trigger, status, 0]);
    }
  });
  it('starts once when the app stopped between recording and starting it', async () => {
    h.script(HOLD);
    const a = create();
    h.store.transaction(() => h.automations.recordReview(a.id, 'pull_request', add(a.id)));
    await h.restart();
    const clock = new AutomationClock({ automations: h.automations, store: h.store, scheduler: h.sched, events: h.bus, now: () => h.now });
    clock.start();
    h.now = new Date(h.now.getTime() + 61_000);
    clock.tick();
    clock.tick();
    clock.stop();
    expect(h.store.tasks.list({ automated: true })).toHaveLength(1);
  });
  it('keeps its own line when it can\'t start', () => {
    const a = create();
    h.store.agents.update(h.agents[0]!, { firedAt: 'x' });
    review(a.id, add(a.id, { number: 1 }));
    review(a.id, add(a.id, { number: 2 }));
    expect(h.automations.runs(a.id).map((r) => [r.pull?.number, r.skipReason, r.skipCount])).toEqual([[2, 'could_not_start', 1], [1, 'could_not_start', 1]]);
  });
});

describe('what the list shows', () => {
  it('counts what waits by itself, while it is on', () => {
    const a = create({ start: EVERYONE });
    add(a.id, { number: 1 });
    add(a.id, { number: 2, draft: true });
    add(a.id, { number: 3, trusted: false });
    add(a.id, { number: 4, state: 'merged' });
    add(a.id, { number: 5, runId: 99 });
    add(a.id, { number: 6 });
    h.reviewInfo = { problem: () => null, newReviews: (id) => (id === a.id ? 3 : 0) };
    h.store.automations.update(a.id, { pullsRepo: 'acme/shop' });
    expect(view(a.id)).toMatchObject({ waitingPulls: 2, newReviews: 3, repo: 'acme/shop' });
    h.automations.edit(a.id, { enabled: false });
    expect(view(a.id)).toMatchObject({ waitingPulls: 0, newReviews: 3 });
  });
  it('says what is wrong, the most important first', async () => {
    h.script(FAIL);
    const a = create();
    review(a.id);
    await h.ended(h.task(a.id).id);
    expect(view(a.id).problem).toBe('The last run failed.');
    h.reviewInfo = { problem: () => 'No repo.', newReviews: () => 0 };
    expect(view(a.id).problem).toBe('No repo.');
    switchAgent('chatgpt');
    expect(view(a.id).problem).toBe(REVIEW_NEEDS_CLAUDE);
    h.automations.edit(a.id, { enabled: false });
    expect(view(a.id).problem).toBe('The last run failed.');
    h.automations.edit(a.id, { start: DAILY });
    h.automations.edit(a.id, { enabled: true });
    expect(view(a.id).problem).toBe('The last run failed.');
  });
  it('says why pull requests wait behind an earlier review', () => {
    h.signedIn = false;
    const a = create();
    review(a.id);
    expect(view(a.id).problem).toBeNull();
    add(a.id, { number: 8 });
    expect(view(a.id).problem).toBe('Pull requests are waiting because an earlier review is still waiting to start.');
    h.store.tasks.update(h.task(a.id).id, { status: 'waiting_for_plan' });
    expect(view(a.id).problem).toBe('Pull requests are waiting because an earlier review is waiting for your plan to reset.');
    h.store.tasks.update(h.task(a.id).id, { status: 'queued' });
  });
  it('is told again when an agent is switched', () => {
    create();
    const seen = h.events.length;
    switchAgent('chatgpt');
    const last = h.events.slice(seen).filter((e) => e.type === 'automation.updated').at(-1);
    expect(last).toMatchObject({ automations: [{ problem: REVIEW_NEEDS_CLAUDE }] });
  });
});
