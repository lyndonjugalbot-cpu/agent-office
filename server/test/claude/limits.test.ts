import { describe, expect, it } from 'vitest';
import { isLimitText, LIMIT_FALLBACK_MS, LIMIT_PHRASES, limitResetAt, otherResetAt } from '../../src/claude/limits.js';

const now = new Date('2026-12-09T12:00:00Z');

/**
 * How the parser should read "resets h:mm" with no (valid) zone, in whatever zone the tests run: the next such time
 * in the server's own zone, or the fallback when today's passed less than an hour ago (R17).
 */
const nextLocal = (h: number, m: number): Date => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  if (today.getTime() > now.getTime()) return today;
  if (now.getTime() - today.getTime() < 60 * 60_000) return new Date(now.getTime() + LIMIT_FALLBACK_MS);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h, m);
};

describe('limitResetAt', () => {
  it('uses a future resetsAt', () => expect(limitResetAt({ resetsAt: 1796846400 }, now)).toEqual(new Date(1796846400_000)));
  it('a past resetsAt counts as missing (Review Focus 1)', () =>
    expect(limitResetAt({ resetsAt: 1765000000 }, now).getTime()).toBe(now.getTime() + LIMIT_FALLBACK_MS));
  it('a resetsAt of exactly now counts as missing', () =>
    expect(limitResetAt({ resetsAt: now.getTime() / 1000 }, now).getTime()).toBe(now.getTime() + LIMIT_FALLBACK_MS));
  it('nothing given is 30 minutes from now', () => {
    expect(LIMIT_FALLBACK_MS).toBe(30 * 60_000);
    expect(limitResetAt({ resetsAt: null, text: null }, now).toISOString()).toBe('2026-12-09T12:30:00.000Z');
    expect(limitResetAt({}, now).toISOString()).toBe('2026-12-09T12:30:00.000Z');
  });
  it('a time no date can hold counts as missing', () => {
    expect(limitResetAt({ resetsAt: 1e20 }, now).toISOString()).toBe('2026-12-09T12:30:00.000Z');
    expect(limitResetAt({ text: 'usage limit reached|99999999999999999999' }, now).toISOString()).toBe('2026-12-09T12:30:00.000Z');
  });
  it('a past resetsAt falls through to the text', () =>
    expect(limitResetAt({ resetsAt: 1765000000, text: "You've hit your session limit · resets 3:45pm (UTC)" }, now).toISOString())
      .toBe('2026-12-09T15:45:00.000Z'));

  it.each([
    ["You've hit your session limit · resets 3:45pm (Europe/London)", '2026-12-09T15:45:00.000Z'],
    ["You've hit your weekly limit · resets 9am (Europe/London)", '2026-12-10T09:00:00.000Z'], // already past today
    ["You've hit your Opus limit · resets Dec 12, 9am (America/New_York)", '2026-12-12T14:00:00.000Z'],
    ['Claude AI usage limit reached|1796846400', '2026-12-09T20:00:00.000Z'],
    ['Claude AI usage limit reached|1765000000', '2026-12-09T12:30:00.000Z'], // past epoch: fallback
    ['something else', '2026-12-09T12:30:00.000Z'],
  ])('%s', (text, iso) => expect(limitResetAt({ text }, now).toISOString()).toBe(iso));

  it.each([
    ['a time of exactly now has just passed: the fallback, not tomorrow (R17)', 'resets 12pm (UTC)', '2026-12-09T12:30:00.000Z'],
    ['12am is midnight', 'resets 12am (UTC)', '2026-12-10T00:00:00.000Z'],
    ['a zone in summer time', 'resets 3:45pm (Europe/London)', '2026-07-01T14:45:00.000Z', new Date('2026-07-01T12:00:00Z')],
    ['a date already past this year is next year', 'resets Jan 2, 9am (UTC)', '2027-01-02T09:00:00.000Z', new Date('2026-12-30T12:00:00Z')],
    ['the month and am/pm in any case', 'RESETS dec 12, 9AM (UTC)', '2026-12-12T09:00:00.000Z'],
    // Read as 3:30 EST first, that instant is still before the change; the offset at the result (EDT) decides.
    ['a time just after the clocks go forward', 'resets Mar 8, 3:30am (America/New_York)', '2026-03-08T07:30:00.000Z', new Date('2026-03-01T12:00:00Z')],
    // 2:30am never happens that day: it is read as the clock reads after the gap, 3:30 EDT (not 1:30 EST).
    ['a time the clocks skip, west of UTC', 'resets Mar 8, 2:30am (America/New_York)', '2026-03-08T07:30:00.000Z', new Date('2026-03-01T12:00:00Z')],
    ['a time the clocks skip, at UTC', 'resets Mar 29, 1:30am (Europe/London)', '2026-03-29T01:30:00.000Z', new Date('2026-03-25T12:00:00Z')],
    ['a time in the hour the clocks repeat is the first one', 'resets Nov 1, 1:30am (America/New_York)', '2026-11-01T05:30:00.000Z', new Date('2026-10-28T12:00:00Z')],
    // R17 (a): a time that passed less than an hour ago is the reset just gone, so the next rule applies.
    ['3pm read 5 s after 3pm: 30 minutes, not tomorrow', 'resets 3pm (UTC)', '2026-12-09T15:30:05.000Z', new Date('2026-12-09T15:00:05Z')],
    ['3pm read 59 min after 3pm: 30 minutes', 'resets 3pm (UTC)', '2026-12-09T16:29:00.000Z', new Date('2026-12-09T15:59:00Z')],
    ['3pm read an hour after 3pm: tomorrow', 'resets 3pm (UTC)', '2026-12-10T15:00:00.000Z', new Date('2026-12-09T16:00:00Z')],
    ['a time just passed falls through to the epoch', 'resets 3pm (UTC)|1796846400', '2026-12-09T20:00:00.000Z', new Date('2026-12-09T15:00:05Z')],
    // R17 (b): a text time more than 8 days ahead is beyond the weekly window, so the next rule applies.
    ['a date just passed would be next year: 30 minutes', 'resets Dec 9, 9am (UTC)', '2026-12-09T12:30:00.000Z'],
    ['a date passed minutes ago would be next year: 30 minutes', 'resets Dec 9, 11:45am (UTC)', '2026-12-09T12:30:00.000Z'],
    ['exactly 8 days ahead still counts', 'resets Dec 17, 12pm (UTC)', '2026-12-17T12:00:00.000Z'],
    ['more than 8 days ahead: 30 minutes', 'resets Dec 17, 12:01pm (UTC)', '2026-12-09T12:30:00.000Z'],
    ['more than 8 days ahead falls through to the epoch', 'resets Dec 25, 9am (UTC)|1796846400', '2026-12-09T20:00:00.000Z'],
    ['the text wins over a trailing epoch', 'resets 3:45pm (UTC)|1796846400', '2026-12-09T15:45:00.000Z'],
    ['an unknown month falls through to the epoch', 'resets Foo 12, 9am (UTC)|1796846400', '2026-12-09T20:00:00.000Z'],
    ['an impossible date falls through', 'resets Feb 30, 9am (UTC)', '2026-12-09T12:30:00.000Z'],
    ['an impossible time falls through', 'resets 13:75pm (UTC)', '2026-12-09T12:30:00.000Z'],
  ] as const)('%s', (_name, text, iso, at = now) => expect(limitResetAt({ text }, at).toISOString()).toBe(iso));

  it('a time with no zone is the server zone (P10)', () =>
    expect(limitResetAt({ text: "You've hit your limit · resets 3:45pm" }, now)).toEqual(nextLocal(15, 45)));
  it('an unknown zone falls back to the server zone (P10)', () =>
    expect(limitResetAt({ text: "You've hit your limit · resets 3:45pm (Not/AZone)" }, now)).toEqual(nextLocal(15, 45)));
});

describe('isLimitText', () => {
  it.each(LIMIT_PHRASES)('knows %s', (p) => expect(isLimitText(`You've ${p.toUpperCase()} · resets 3pm`)).toBe(true));
  it.each(LIMIT_PHRASES.filter((p) => p.startsWith('hit your')))('%s counts on its own', (p) =>
    expect(isLimitText(`You've ${p}.`)).toBe(true));
  it.each(["Claude's rate limit was reached. Try again in a minute.", 'Request failed', 'Context limit reached', 'Usage limit exceeded for this tool'])(
    'not a limit: %s', (t) => expect(isLimitText(t)).toBe(false));
  it.each(['Claude AI usage limit reached|1796846400', 'usage limit · resets 3pm', 'Limit reached · resets Dec 12, 9am'])(
    'a generic phrase with a reset marker is a limit (R16): %s', (t) => expect(isLimitText(t)).toBe(true));
  it('a generic phrase with a rate_limit error code is a limit, with another code it is not (R16)', () => {
    expect(isLimitText('Context limit reached', 'rate_limit')).toBe(true);
    expect(isLimitText('Context limit reached', 'overloaded')).toBe(false);
    expect(isLimitText('Request failed', 'rate_limit')).toBe(false);
  });
  it('the phrases are the spec six plus the generic one (P12)', () =>
    expect([...LIMIT_PHRASES]).toEqual([
      'hit your session limit', 'hit your weekly limit', 'hit your Opus limit', 'hit your Sonnet limit', 'hit your limit',
      'usage limit', 'limit reached',
    ]));
});

describe('otherResetAt: Codex and Antigravity wording', () => {
  const now = new Date(2026, 11, 1, 10, 0); // local time, as Codex states it
  it('reads "try again at H:MM AM/PM" as the next such local time', () => {
    expect(otherResetAt("You've hit your usage limit. Try again at 3:00 PM.", now)).toEqual(new Date(2026, 11, 1, 15, 0));
    expect(otherResetAt('Try again at 9:15 am', now)).toEqual(new Date(2026, 11, 2, 9, 15));
  });
  it('reads "in N days/hours/minutes", also combined and in short form', () => {
    expect(otherResetAt('Try again in 2 hours.', now)).toEqual(new Date(now.getTime() + 2 * 3_600_000));
    expect(otherResetAt('try again in 1 day 3 hours', now)).toEqual(new Date(now.getTime() + 27 * 3_600_000));
    expect(otherResetAt('Resets in 91h1m37s', now)).toEqual(new Date(now.getTime() + (91 * 3600 + 60 + 37) * 1000));
    expect(otherResetAt('try again in 45 minutes', now)).toEqual(new Date(now.getTime() + 45 * 60_000));
  });
  it('gives null when no time is named, or one beyond the weekly window', () => {
    expect(otherResetAt('usage limit reached', now)).toBeNull();
    expect(otherResetAt('try again in 30 days', now)).toBeNull();
  });
});
