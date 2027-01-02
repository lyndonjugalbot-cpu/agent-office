import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PULLS_KEPT, type Automation, type PullView } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationClock } from '../../src/automations/clock.js';
import { GitHubError, UNREACHABLE } from '../../src/github/client.js';
import type { FakePull } from '../../src/github/fake.js';
import { DONE, EVERYONE, Harness, HOLD, MINE } from '../automations/harness.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
let h: Harness;
beforeEach(() => void (h = new Harness()));
afterEach(async () => {
  vi.restoreAllMocks();
  await h.close();
});

const at = (minutes: number): string => new Date(h.now.getTime() + minutes * 60_000).toISOString();
const later = (minutes: number): void => void (h.now = new Date(h.now.getTime() + minutes * 60_000));
/** A pull request opened a minute from `h.now` unless it says otherwise. */
const pr = (number: number, o: Partial<FakePull> = {}): FakePull => ({ number, createdAt: at(1), headSha: A, baseSha: C, code: { 'a.ts': 'x\n' }, ...o });
const create = (o: Parameters<Harness['body']>[0] = {}): number => h.automations.create(h.body({ name: 'Reviews', start: MINE, ...o })).id;
const view = (id: number): Automation => h.automations.list().find((a) => a.id === id)!;
const pulls = (id: number): PullView[] => h.reviews.list(id);
const shows = (id: number): Record<number, string> => Object.fromEntries(pulls(id).map((p) => [p.number, p.status]));
const runs = (id: number) => h.automations.runs(id);
const live = () => h.store.tasks.list({ statuses: ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'] });
const ended = async (id: number): Promise<void> => h.ended(h.task(id).id);
const check = (id: number): Promise<void> => h.reviews.check(id);
/** Checks, and lets the review it may have started end. */
const checked = async (id: number): Promise<void> => {
  await check(id);
  await h.until(() => live().length === 0);
};
const scripts = (n: number) => h.script(...Array.from({ length: n }, () => DONE));

describe('looking for new pull requests', () => {
  it('starts one review of a new one, and never another by itself', async () => {
    scripts(3);
    h.hub([pr(1, { createdAt: at(-60) })]);
    const id = create();
    await checked(id);
    expect(pulls(id)).toEqual([]);
    expect(view(id)).toMatchObject({ repo: 'acme/shop', problem: null, lastRun: null });
    h.hub([pr(1, { createdAt: at(-60), updatedAt: at(2) }), pr(2, { title: 'Add a cart' })]);
    later(3);
    await checked(id);
    expect(runs(id)).toHaveLength(1);
    expect(runs(id)[0]).toMatchObject({ trigger: 'pull_request', pull: { number: 2, title: 'Add a cart' }, status: 'done' });
    expect(shows(id)).toEqual({ 2: 'ready' });
    h.hub([pr(2, { updatedAt: at(5), headSha: B })]);
    await checked(id);
    expect(runs(id)).toHaveLength(1);
    expect(pulls(id)[0]).toMatchObject({ changed: true, status: 'ready', headSha: B });
  });
  it('two at once are reviewed one after the other, the older one first', async () => {
    h.script(HOLD, DONE);
    const id = create();
    h.hub([pr(2, { createdAt: at(2) }), pr(1)]);
    await check(id);
    expect(shows(id)).toEqual({ 1: 'reviewing', 2: 'waiting' });
    await check(id);
    expect(runs(id)).toHaveLength(1);
    await h.until(() => h.calls.length === 1);
    h.sched.stop(h.task(id).id);
    await ended(id);
    await checked(id);
    expect(shows(id)).toEqual({ 1: 'ended', 2: 'ready' });
  });
  it('finds what was opened while the app was closed, and skips what was merged meanwhile', async () => {
    scripts(2);
    h.hub([]);
    const id = create();
    await check(id);
    await h.restart();
    later(600);
    h.hub([pr(1, { createdAt: at(-300) }), pr(2, { createdAt: at(-400), updatedAt: at(-200), state: 'merged' })]);
    scripts(2);
    await checked(id);
    await checked(id);
    expect(shows(id)).toEqual({ 1: 'ready', 2: 'skipped' });
    expect(runs(id)).toHaveLength(1);
  });
  it('a draft waits until it is ready, and someone outside the team until the owner presses Review', async () => {
    scripts(2);
    const id = create({ start: EVERYONE });
    h.hub([pr(1, { draft: true }), pr(2, { author: 'eve', association: 'NONE' })]);
    await checked(id);
    expect(shows(id)).toEqual({ 1: 'draft', 2: 'outsider' });
    expect(view(id).waitingPulls).toBe(0);
    h.reviews.review(id, pulls(id).find((p) => p.number === 2)!.id);
    await ended(id);
    expect(runs(id)[0]).toMatchObject({ trigger: 'manual', pull: { number: 2 }, status: 'done' });
    h.hub([pr(1, { updatedAt: at(5) }), pr(2, { author: 'eve', association: 'NONE' })]);
    await checked(id);
    expect(shows(id)).toEqual({ 1: 'ready', 2: 'ready' });
  });
  it('only mine doesn\'t record anyone else\'s', async () => {
    const id = create();
    h.hub([pr(1, { author: 'bob', association: 'MEMBER' })]);
    await check(id);
    expect(pulls(id)).toEqual([]);
  });
  it('starts from now after every change of what it looks for', async () => {
    h.signedIn = false; // reviews stay in the queue
    const other = h.store.projects.insert({ name: 'Q', folderPath: h.folder, brief: '', createdAt: at(0) }).id;
    const changes: [string, (id: number) => void][] = [
      ['authors', (id) => h.automations.edit(id, { start: EVERYONE })],
      ['project', (id) => h.automations.edit(id, { steps: [{ ...h.body().steps[0]!, projectId: other }] })],
      ['off and on', (id) => { h.automations.edit(id, { enabled: false }); h.automations.edit(id, { enabled: true }); }],
    ];
    for (const [what, change] of changes) {
      h.hub([]);
      const id = create();
      await check(id);
      h.hub([pr(1), pr(2, { draft: true })]);
      later(5);
      change(id);
      await check(id);
      expect([what, pulls(id)]).toEqual([what, []]);
      h.hub([pr(1, { createdAt: at(-4) }), pr(3)]);
      await check(id);
      expect([what, shows(id)]).toEqual([what, { 3: 'reviewing' }]);
      h.sched.stop(h.task(id).id);
    }
  });
  it('starts from now in the repo that the folder belongs to now', async () => {
    scripts(2);
    const id = create({ start: EVERYONE });
    h.hub([pr(1), pr(2, { draft: true })]);
    await checked(id);
    h.repo = 'acme/other';
    const both = (o: FakePull[]) => h.hub([], { repos: { 'acme/shop': { pulls: [pr(1), pr(2)] }, 'acme/other': { pulls: o } } });
    both([pr(8, { createdAt: at(-5) })]);
    later(3);
    await checked(id);
    await checked(id);
    expect(view(id).repo).toBe('acme/other');
    expect(pulls(id).map((p) => [p.repo, p.number])).toEqual([['acme/shop', 1]]); // its review stays
    both([pr(8, { createdAt: at(-5) }), pr(1)]);
    await checked(id);
    expect(pulls(id).map((p) => [p.repo, p.number, p.status])).toEqual([['acme/other', 1, 'ready'], ['acme/shop', 1, 'ready']]);
    h.repo = 'ACME/Other'; // the same one, written another way
    const since = h.store.automations.get(id)!.pullsSince;
    later(1);
    await check(id);
    expect(h.store.automations.get(id)!.pullsSince).toBe(since);
    expect(view(id)).toMatchObject({ repo: 'acme/other', problem: null });
  });
  it.each<[string, (id: number) => unknown]>([
    ['other authors', (id) => h.automations.edit(id, { start: EVERYONE })],
    ['turned off', (id) => h.automations.edit(id, { enabled: false })],
    ['off and on again', (id) => { h.automations.edit(id, { enabled: false }); h.automations.edit(id, { enabled: true }); }],
    ['another folder', () => h.store.projects.update(h.projectId, { folderPath: `${h.folder}/` })],
    ['deleted', (id) => h.automations.remove(id)],
    ['the app closes', () => h.reviews.dispose()],
  ])('drops an answer that is older than what happened meanwhile: %s', async (_what, change) => {
    const errors = vi.spyOn(console, 'error');
    const id = create();
    later(2);
    h.hub([pr(1, { createdAt: at(-1) })]);
    const real = h.github.pulls.bind(h.github);
    const asked = vi.spyOn(h.github, 'pulls').mockImplementationOnce(async (...a) => {
      const answer = await real(...a);
      change(id);
      return answer;
    });
    await check(id);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(h.store.automationPulls.list(id)).toEqual([]);
    expect(h.store.automationRuns.latest(id)).toBeUndefined();
    expect(h.store.automations.get(id)!.pullsRepo).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });
  it('reads page after page until what it knows, and 10 at most', async () => {
    h.signedIn = false;
    const id = create();
    const many = (n: number) => h.hub(Array.from({ length: n }, (_, i) => pr(i + 1, { createdAt: at(-500), updatedAt: at(i) })));
    const asked = vi.spyOn(h.github, 'pulls');
    many(250);
    await check(id);
    expect(asked.mock.calls.map((c) => c[1])).toEqual([1, 2, 3].map((page) => ({ state: 'all', sort: 'updated', page })));
    asked.mockClear();
    await check(id); // all but the newest minutes is known
    expect(asked).toHaveBeenCalledTimes(1);
    asked.mockClear();
    h.store.automations.update(id, { pullsSyncedAt: null });
    many(1_200);
    await check(id);
    expect(asked).toHaveBeenCalledTimes(10);
  });
  it('keeps 100 records, and what it forgets can\'t look new', async () => {
    h.signedIn = false;
    const id = create({ start: EVERYONE });
    h.hub(Array.from({ length: PULLS_KEPT + 1 }, (_, i) => pr(i + 1, { createdAt: new Date(h.now.getTime() + (i + 1) * 1000).toISOString(), author: 'eve', association: 'NONE' })));
    await check(id);
    expect(pulls(id)).toHaveLength(PULLS_KEPT);
    expect(pulls(id).at(-1)!.number).toBe(2);
    await check(id);
    expect(pulls(id)).toHaveLength(PULLS_KEPT);
    expect(pulls(id).at(-1)!.number).toBe(2);
  });
  it('two automations for one repo review it once each', async () => {
    scripts(2);
    const [a, b] = [create(), create({ agent: 1 })];
    h.hub([pr(1)]);
    await Promise.all([check(a), check(b)]);
    await h.until(() => live().length === 0);
    expect([shows(a), shows(b)]).toEqual([{ 1: 'ready' }, { 1: 'ready' }]);
  });
  it('two checks at once are one, and one after the app closed does nothing', async () => {
    const id = create();
    h.hub([pr(1)]);
    const asked = vi.spyOn(h.github, 'pulls');
    await Promise.all([check(id), check(id)]);
    expect(asked).toHaveBeenCalledTimes(1);
    h.reviews.dispose();
    await check(id);
    expect(asked).toHaveBeenCalledTimes(1);
  });
  it('tells the clients when something changed, and only then', async () => {
    h.signedIn = false;
    const id = create({ start: EVERYONE });
    h.hub([pr(1, { draft: true })]);
    await check(id);
    const told = () => h.events.filter((e) => e.type === 'automation.updated').length;
    const before = told();
    await check(id);
    expect(told()).toBe(before);
    h.hub([pr(1, { draft: true, title: 'New title', updatedAt: at(3) })]);
    await check(id);
    expect(told()).toBe(before + 1); // its page shows it
  });
});

describe('what can be wrong', () => {
  const problem = async (id: number): Promise<string | null> => {
    await check(id);
    return view(id).problem;
  };
  it('says what it is, until it is solved', async () => {
    const id = create();
    expect(await problem(id)).toBe('Sign in to GitHub in Settings so this can look for pull requests.');
    h.hub([], { repos: {} });
    await h.account.check(); // the owner signed in
    expect(view(id).problem).toBeNull();
    expect(await problem(id)).toBe("GitHub says acme/shop doesn't exist, or that your account can't open it.");
    h.repo = null;
    expect(await problem(id)).toBe("This project's folder isn't linked to a repo on github.com.");
    h.repo = 'acme/shop';
    h.store.projects.update(h.projectId, { folderPath: join(h.folder, 'gone') });
    expect(view(id).problem).toBeNull(); // it was another folder's
    expect(await problem(id)).toBe("The project folder wasn't found. Pull requests will be looked for when it's back.");
    h.store.projects.update(h.projectId, { folderPath: h.folder });
    h.hub([]);
    expect(await problem(id)).toBeNull();
    vi.spyOn(h.github, 'pulls').mockRejectedValueOnce(new GitHubError('missing', "GitHub's tool is missing. Install Agent Office again."));
    expect(await problem(id)).toBe("GitHub's tool is missing. Install Agent Office again.");
    h.automations.edit(id, { enabled: false });
    expect(view(id).problem).toBeNull();
  });
  it('tells that GitHub can\'t be reached after 10 minutes', async () => {
    h.hub([]);
    const id = create();
    expect(await problem(id)).toBeNull();
    h.hub([], { down: true });
    expect(await problem(id)).toBeNull();
    later(9);
    expect(await problem(id)).toBeNull();
    later(1);
    expect(await problem(id)).toBe("GitHub can't be reached. This tries again every minute.");
    h.hub([]);
    expect(await problem(id)).toBeNull();
    h.hub([], { down: true });
    expect(await problem(id)).toBeNull();
  });
  it('a sign-out shows at once, whatever was known', async () => {
    h.hub([]);
    const id = create();
    await check(id);
    h.hub([], { login: null });
    expect(await problem(id)).toBe('Sign in to GitHub in Settings so this can look for pull requests.');
    expect(h.account.status().state).toBe('signed_out');
  });
  it('an agent on ChatGPT keeps records, and starts nothing until it is back on Claude', async () => {
    scripts(1);
    const id = create();
    h.hub([pr(1)]);
    h.team.edit(h.agents[0]!, { provider: 'chatgpt' });
    await check(id);
    expect(shows(id)).toEqual({ 1: 'waiting' });
    h.team.edit(h.agents[0]!, { provider: 'claude' });
    await checked(id);
    expect(shows(id)).toEqual({ 1: 'ready' });
  });
  it('an error of its own never reaches the clock', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    h.hub([]);
    const id = create();
    vi.spyOn(h.github, 'pulls').mockRejectedValueOnce(new Error('boom'));
    await check(id);
    expect(quiet).toHaveBeenCalled();
  });
});

describe('a review from start to end', () => {
  it('works on a copy that is gone afterwards', async () => {
    h.script(HOLD);
    const id = create();
    h.hub([pr(1, { code: { 'src/a.ts': 'let x;\n' } })]);
    await check(id);
    await h.until(() => h.calls.length === 1);
    const { cwd, prompt } = h.calls[0]!;
    expect(readFileSync(join(cwd, 'code/src/a.ts'), 'utf8')).toBe('let x;\n');
    expect(cwd.startsWith(join(h.base, 'reviews'))).toBe(true);
    expect(prompt).toContain('This is pull request #1, "Pull request 1".');
    h.sched.stop(h.task(id).id);
    await ended(id);
    expect(existsSync(cwd)).toBe(false);
  });
  /** A review that reached the plan's limit before its agent did anything. */
  const waiting = async (start: (id: number) => unknown = check): Promise<number> => {
    const id = create();
    h.hub([pr(1)]);
    h.script([{ limit: { resetsInS: 60 } }, ...DONE]);
    await start(id);
    await h.until(() => h.task(id).status === 'waiting_for_plan');
    h.calls.length = 0;
    h.hub([pr(1, { state: 'merged', updatedAt: at(3) })]);
    return id;
  };
  const resets = (): void => {
    later(5);
    h.sched.kick();
  };
  it('is skipped when the pull request was merged while it waited for the plan', async () => {
    const id = await waiting();
    resets();
    await ended(id);
    expect(h.calls).toEqual([]);
    expect(runs(id)[0]).toMatchObject({ skipReason: 'pull_closed', status: 'stopped' });
    expect(pulls(id)[0]).toMatchObject({ status: 'skipped', state: 'merged', taskId: null });
    expect(view(id).problem).toBeNull();
    // The owner goes on with it all the same.
    h.automations.takeOver(h.task(id).id);
    h.sched.resume(h.task(id).id);
    await ended(id);
    expect(runs(id)[0]).toMatchObject({ skipReason: null, status: 'done' });
    expect(shows(id)).toEqual({ 1: 'ready' });
  });
  it('Review anyway reviews one that was skipped', async () => {
    const id = create();
    h.hub([pr(1, { state: 'merged' })]);
    await check(id);
    scripts(1);
    h.reviews.review(id, pulls(id)[0]!.id);
    await ended(id);
    expect(shows(id)).toEqual({ 1: 'ready' });
  });
  it('one the owner started isn\'t skipped', async () => {
    const id = await waiting((i) => h.reviews.runNow(i));
    resets();
    await ended(id);
    expect(runs(id)[0]).toMatchObject({ skipReason: null, status: 'done' });
  });
  it('goes on when it had begun before the merge', async () => {
    h.script([{ say: 'Reading' }, ...HOLD]);
    const id = create();
    h.hub([pr(1)]);
    await check(id);
    await h.until(() => h.store.events.list(h.task(id).id).some((e) => e.kind === 'said'));
    await h.restart();
    h.hub([pr(1, { state: 'merged' })]);
    scripts(1);
    h.sched.resume(h.task(id).id);
    await ended(id);
    expect(runs(id)[0]).toMatchObject({ skipReason: null, status: 'done' });
  });
  it('a reply is about the version that was reviewed, whatever happened since', async () => {
    scripts(5);
    const id = create();
    h.hub([pr(1)]);
    await checked(id);
    const first = h.task(id);
    const compared = vi.spyOn(h.github, 'compare');
    h.hub([pr(1, { headSha: B, updatedAt: at(4) })]);
    h.sched.reply(first.id, 'Shorter.');
    await h.ended(first.id);
    expect(compared).toHaveBeenLastCalledWith('acme/shop', C, A, expect.anything());
    expect(pulls(id)[0]).toMatchObject({ changed: true, status: 'ready' });
    // Review again takes the newest one.
    h.reviews.review(id, pulls(id)[0]!.id);
    await ended(id);
    expect(compared).toHaveBeenCalledTimes(1);
    expect(pulls(id)[0]).toMatchObject({ changed: false, taskId: h.task(id).id });
    // The first review still knows its own version, and its reply leaves the newer review alone.
    h.sched.reply(first.id, 'And kinder.');
    await h.ended(first.id);
    expect(compared).toHaveBeenLastCalledWith('acme/shop', C, A, expect.anything());
    expect(pulls(id)[0]).toMatchObject({ changed: false, taskId: h.task(id).id });
    // So does one whose record was forgotten.
    h.store.automationPulls.remove(id);
    h.sched.reply(first.id, 'Once more.');
    await h.ended(first.id);
    expect(h.store.tasks.get(first.id)!.status).toBe('done');
    expect(compared).toHaveBeenCalledTimes(3);
  });
  it('fails with the reason when GitHub can\'t be asked', async () => {
    const id = create();
    h.hub([pr(1)]);
    vi.spyOn(h.github, 'pull').mockRejectedValue(new GitHubError('unreachable', UNREACHABLE));
    await checked(id);
    expect(h.task(id)).toMatchObject({ status: 'failed', error: UNREACHABLE });
    expect(shows(id)).toEqual({ 1: 'ended' });
    expect(readdirSync(h.base)).not.toContain('reviews');
  });
  it('can\'t start while one is going, for another automation\'s pull request, or for none', async () => {
    h.script(HOLD);
    const id = create({ start: EVERYONE });
    h.hub([pr(1), pr(2, { author: 'eve', association: 'NONE' })]);
    await check(id);
    const outsider = pulls(id).find((p) => p.number === 2)!.id;
    expect(() => h.reviews.review(id, outsider)).toThrow('This automation is still running');
    const other = create();
    expect(() => h.reviews.review(other, outsider)).toThrow('Pull request not found');
    expect(() => h.reviews.review(id, 999)).toThrow('Pull request not found');
    expect(() => h.reviews.review(999, outsider)).toThrow('Automation not found');
  });
});

describe('Run now', () => {
  const run = async (id: number): Promise<number | undefined> => {
    const r = await h.reviews.runNow(id);
    await ended(id);
    return r.pull?.number;
  };
  it('goes through the open ones from the newest, on or off', async () => {
    scripts(5);
    h.hub([
      pr(1, { createdAt: at(-500) }), pr(2, { createdAt: at(-400), state: 'merged' }), pr(3, { createdAt: at(-300) }), pr(4, { createdAt: at(-200), author: 'bob', association: 'MEMBER' }),
    ]);
    const id = create({ enabled: false });
    expect(await run(id)).toBe(3);
    expect(await run(id)).toBe(1);
    await expect(h.reviews.runNow(id)).rejects.toThrow('Every open pull request already has a review.');
    expect(runs(id).map((r) => r.trigger)).toEqual(['manual', 'manual']);
    expect(view(id).repo).toBe('acme/shop');
    h.automations.edit(id, { start: EVERYONE });
    h.automations.edit(id, { enabled: true });
    await check(id);
    expect(await run(id)).toBe(4);
  });
  it('says when what is left are drafts', async () => {
    h.hub([pr(1, { draft: true })]);
    await expect(h.reviews.runNow(create())).rejects.toThrow('Every open pull request already has a review or is still a draft.');
  });
  it('says when there is none at all', async () => {
    h.hub([pr(1, { author: 'bob' }), pr(2, { state: 'merged' })]);
    await expect(h.reviews.runNow(create())).rejects.toThrow('You have no open pull requests in acme/shop.');
    h.hub([pr(2, { state: 'merged' })]);
    await expect(h.reviews.runNow(create({ start: EVERYONE }))).rejects.toThrow('There are no open pull requests in acme/shop.');
  });
  it('starts nothing for what the automation no longer looks for', async () => {
    h.hub([pr(1)]);
    const id = create();
    const real = h.github.pulls.bind(h.github);
    vi.spyOn(h.github, 'pulls').mockImplementationOnce(async (...a) => {
      const answer = await real(...a);
      h.automations.edit(id, { start: EVERYONE });
      return answer;
    });
    await expect(h.reviews.runNow(id)).rejects.toThrow('This automation was changed just now. Try again.');
    expect(runs(id)).toEqual([]);
  });
  it('knows the repo that the folder belongs to now', async () => {
    scripts(2);
    h.hub([pr(1)]);
    const id = create();
    expect(await run(id)).toBe(1);
    h.repo = 'acme/other';
    h.hub([], { repos: { 'acme/other': { pulls: [pr(1, { title: 'Another one' })] } } });
    expect(await run(id)).toBe(1);
    expect(pulls(id).map((p) => [p.repo, p.status])).toEqual(expect.arrayContaining([['acme/shop', 'ready'], ['acme/other', 'ready']]));
    expect(view(id).repo).toBe('acme/other');
  });
  it('keeps the review it started when 100 newer ones are recorded', async () => {
    scripts(1);
    const id = create({ start: EVERYONE });
    const many = Array.from({ length: PULLS_KEPT }, (_, i) => pr(i + 2, { author: 'eve', association: 'NONE', draft: true }));
    h.hub([pr(1, { createdAt: at(-500) }), ...many]);
    await check(id);
    expect(await run(id)).toBe(1);
    expect(shows(id)[1]).toBe('ready');
    expect(pulls(id)).toHaveLength(PULLS_KEPT);
  });
  it('says why it can\'t', async () => {
    const id = create();
    await expect(h.reviews.runNow(id)).rejects.toThrow('Sign in to GitHub in Settings first.');
    h.hub([pr(1)]);
    h.repo = null;
    await expect(h.reviews.runNow(id)).rejects.toThrow("This project's folder isn't linked to a repo on github.com.");
    h.repo = 'acme/shop';
    h.script(HOLD);
    await h.reviews.runNow(id);
    await expect(h.reviews.runNow(id)).rejects.toThrow('This automation is still running');
    await expect(h.reviews.runNow(999)).rejects.toThrow('Automation not found');
  });
  it('pressed twice starts one', async () => {
    h.script(HOLD, HOLD);
    const id = create();
    h.hub([pr(1), pr(2)]);
    const both = await Promise.allSettled([h.reviews.runNow(id), h.reviews.runNow(id)]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(runs(id)).toHaveLength(1);
  });
});

describe('the clock', () => {
  it('looks every minute, never in the minute after a start or a wake, and only for those that are on', async () => {
    const on = create();
    create({ enabled: false });
    const off = create();
    h.automations.edit(off, { enabled: false });
    const check = vi.fn(async () => {});
    const clock = new AutomationClock({ automations: h.automations, store: h.store, scheduler: h.sched, events: h.bus, now: () => h.now, reviews: { check } });
    clock.start();
    const tick = (seconds: number): number => {
      h.now = new Date(h.now.getTime() + seconds * 1000);
      clock.tick();
      return check.mock.calls.length;
    };
    expect([tick(30), tick(30), tick(30), tick(30), tick(30)]).toEqual([0, 1, 1, 2, 2]);
    expect(check).toHaveBeenCalledWith(on);
    expect([tick(3600), tick(30), tick(30)]).toEqual([2, 2, 3]); // asleep for an hour
    clock.stop();
  });
  it('starts a recorded review once after a crash', async () => {
    h.hub([pr(1)]);
    const id = create();
    const start = vi.spyOn(h.automations, 'startTask').mockImplementation(() => {}); // the app stops right there
    await check(id);
    start.mockRestore();
    expect(h.store.tasks.list({ automated: true })).toEqual([]);
    await h.restart();
    scripts(2);
    const clock = new AutomationClock({ automations: h.automations, store: h.store, scheduler: h.sched, events: h.bus, now: () => h.now, reviews: h.reviews });
    clock.start();
    later(1);
    clock.tick();
    await h.until(() => h.store.tasks.list({ statuses: ['done'] }).length === 1);
    clock.stop();
    await checked(id);
    expect(runs(id)).toHaveLength(1);
    expect(shows(id)).toEqual({ 1: 'ready' });
  });
});
