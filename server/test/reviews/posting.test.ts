import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REVIEW_SIGNATURE, REVIEW_TEXT_MAX } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubError, UNREACHABLE } from '../../src/github/client.js';
import type { FakePull } from '../../src/github/fake.js';
import type { FakeStep } from '../../src/runner/fake-engine.js';
import { Harness, HOLD, MINE } from '../automations/harness.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const says = (text: string): FakeStep[] => [{ say: 'Let me look.' }, { say: text }, { result: { costUsd: 0 } }];
let h: Harness;
let id: number;
beforeEach(() => {
  h = new Harness();
  id = h.automations.create(h.body({ start: MINE })).id;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await h.close();
});

const hub = (o: Partial<FakePull> = {}) => h.hub([{ number: 7, createdAt: new Date(h.now.getTime() + 60_000).toISOString(), headSha: A, ...o }], { comments: comments() });
const comments = (): { repo: string; number: number; text: string }[] => {
  try {
    return JSON.parse(readFileSync(join(h.base, 'github.json'), 'utf8')).comments ?? [];
  } catch {
    return [];
  }
};
const pull = () => h.reviews.list(id)[0]!;
const page = () => h.reviews.get(id, pull().id);
const view = () => h.automations.list().find((a) => a.id === id)!;
const post = (text = 'Looks good.', headSha = A) => h.reviews.post(id, pull().id, { text, headSha });
/** A finished review of #7. */
const reviewed = async (text = 'Two problems.'): Promise<void> => {
  hub();
  h.script(says(text));
  await h.reviews.check(id);
  await h.ended(h.task(id).id);
};

describe('the text that is offered', () => {
  it('is the agent\'s last message and a line the owner can remove', async () => {
    await reviewed('\nTwo problems.\n');
    expect(page()).toMatchObject({ number: 7, status: 'ready', headSha: A, url: 'https://github.com/acme/shop/pull/7', text: `Two problems.\n\n${REVIEW_SIGNATURE}` });
  });
  it('is whole, up to what GitHub takes', async () => {
    await reviewed('x'.repeat(5_000));
    expect(page().text).toBe(`${'x'.repeat(5_000)}\n\n${REVIEW_SIGNATURE}`);
    h.script(says('😀'.repeat(REVIEW_TEXT_MAX)));
    h.sched.reply(h.task(id).id, 'Longer.');
    await h.ended(h.task(id).id);
    const text = page().text!;
    expect(text.length).toBeLessThanOrEqual(REVIEW_TEXT_MAX);
    expect(text.length).toBeGreaterThan(REVIEW_TEXT_MAX - 3);
    expect(text.endsWith(`😀\n\n${REVIEW_SIGNATURE}`)).toBe(true);
  });
  it('isn\'t there before there is one', async () => {
    hub();
    h.script(HOLD);
    await h.reviews.check(id);
    expect(page()).toMatchObject({ status: 'reviewing', text: null });
    await expect(post()).rejects.toThrow("This review isn't ready to post.");
  });
});

describe('posting', () => {
  it('adds exactly the owner\'s text as one comment, once', async () => {
    await reviewed();
    const text = 'Two problems:\n\n- `a.ts:3` "quoted" $(x)\n';
    const r = await post(text);
    expect(comments()).toEqual([{ repo: 'acme/shop', number: 7, text }]);
    expect(r).toMatchObject({ status: 'posted', seen: true, postedAt: h.now.toISOString(), postedUrl: 'https://github.com/acme/shop/pull/7#issuecomment-1' });
    await expect(post()).rejects.toThrow('This review has been posted already.');
    expect(comments()).toHaveLength(1);
  });
  it('pressed twice at the same moment posts one', async () => {
    await reviewed();
    const both = await Promise.allSettled([post(), post()]);
    expect(both.map((r) => (r.status === 'rejected' ? (r.reason as Error).message : 'posted'))).toEqual(['posted', 'This review is being posted.']);
    expect(comments()).toHaveLength(1);
  });
  it('doesn\'t post text with a key in it', async () => {
    await reviewed();
    await expect(post(`The key gh${'p'}_${'a1B2'.repeat(9)} is in the file.`)).rejects.toThrow("This text looks like it contains a password or key, so it wasn't posted. Remove it and try again.");
    expect(comments()).toEqual([]);
    await post();
  });
  it('a pull request that changed since the page was loaded isn\'t posted on, until the owner has heard of it', async () => {
    await reviewed();
    hub({ headSha: B });
    await expect(post()).rejects.toThrow('The pull request changed since this page was loaded. Check it, then press Post again.');
    expect(comments()).toEqual([]);
    expect(page()).toMatchObject({ headSha: B, changed: true, status: 'ready' });
    await post('Looks good.', B);
    expect(comments()).toHaveLength(1);
  });
  it('a merged one can still get its review', async () => {
    await reviewed();
    hub({ state: 'merged' });
    expect(await post()).toMatchObject({ status: 'posted', state: 'merged' });
  });
  it('says what GitHub said, and can be tried again', async () => {
    await reviewed();
    const comment = vi.spyOn(h.github, 'comment');
    comment.mockRejectedValueOnce(new GitHubError('refused', 'GitHub refused this: Unable to create comment because issue is locked.'));
    await expect(post()).rejects.toThrow('issue is locked');
    comment.mockRejectedValueOnce(new GitHubError('unreachable', UNREACHABLE));
    await expect(post()).rejects.toThrow("GitHub didn't confirm the comment. Look at the pull request before you post again.");
    vi.spyOn(h.github, 'pull').mockRejectedValueOnce(new GitHubError('unreachable', UNREACHABLE));
    await expect(post()).rejects.toThrow(UNREACHABLE);
    expect(page()).toMatchObject({ status: 'ready', postedAt: null });
    await post();
    expect(comments()).toHaveLength(1);
  });
  it('no other review of it starts meanwhile', async () => {
    await reviewed();
    vi.spyOn(h.github, 'comment').mockImplementationOnce(async () => {
      expect(() => h.reviews.review(id, pull().id)).toThrow('This review is being posted.');
      return 'https://github.com/acme/shop/pull/7#issuecomment-9';
    });
    expect(await post()).toMatchObject({ status: 'posted' });
  });
  it('a newer review that started while GitHub was asked isn\'t taken for it', async () => {
    await reviewed();
    const real = h.github.pull.bind(h.github);
    vi.spyOn(h.github, 'pull').mockImplementationOnce(async (...a) => {
      const p = await real(...a);
      h.script(HOLD);
      h.sched.reply(h.task(id).id, 'Shorter.');
      return p;
    });
    await expect(post()).rejects.toThrow("This review isn't ready to post.");
    expect(comments()).toEqual([]);
  });
  it('Review again makes one that can be posted too', async () => {
    await reviewed();
    await post();
    h.script(says('All solved.'));
    h.reviews.review(id, pull().id);
    await h.ended(h.task(id).id);
    expect(page()).toMatchObject({ status: 'ready', postedAt: null, seen: false });
    await post('All solved.');
    expect(comments()).toHaveLength(2);
  });
});

describe('reviews the owner hasn\'t opened', () => {
  it('are counted until they are opened or posted', async () => {
    await reviewed();
    expect(view().newReviews).toBe(1);
    expect(pull().seen).toBe(false);
    const told = h.events.length;
    h.reviews.seen(id, pull().id);
    expect(view().newReviews).toBe(0);
    expect(h.events.slice(told).map((e) => e.type)).toEqual(['automation.updated']);
    h.reviews.seen(id, pull().id);
    expect(h.events.slice(told)).toHaveLength(1);
    expect(() => h.reviews.seen(id, 999)).toThrow('Pull request not found');
  });
  it('one that is still going, or failed, isn\'t new', async () => {
    hub();
    h.script(HOLD);
    await h.reviews.check(id);
    expect(view().newReviews).toBe(0);
    h.reviews.seen(id, pull().id); // the owner watches it work
    h.sched.stop(h.task(id).id);
    await h.ended(h.task(id).id);
    expect(view().newReviews).toBe(0);
  });
  it('one the owner only watched at work is new once it is ready', async () => {
    hub();
    h.script(HOLD, says('Done.'));
    await h.reviews.check(id);
    h.reviews.seen(id, pull().id);
    await h.until(() => h.calls.length === 1);
    h.sched.stop(h.task(id).id);
    await h.ended(h.task(id).id);
    h.sched.resume(h.task(id).id);
    await h.ended(h.task(id).id);
    expect(view().newReviews).toBe(1);
  });
});
