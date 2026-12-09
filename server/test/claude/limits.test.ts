import { describe, expect, it } from 'vitest';
import { isLimitText, LIMIT_FALLBACK_MS, LIMIT_PHRASES, limitResetAt } from '../../src/claude/limits.js';

const now = new Date('2026-12-09T12:00:00Z');

/** The next 3:45pm in the server's own zone after `now`, as the parser should read a time with no (valid) zone. */
const nextLocal = (h: number, m: number): Date => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  return today.getTime() > now.getTime() ? today : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h, m);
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
    ['a time of exactly now is tomorrow', 'resets 12pm (UTC)', '2026-12-10T12:00:00.000Z'],
    ['12am is midnight', 'resets 12am (UTC)', '2026-12-10T00:00:00.000Z'],
    ['a zone in summer time', 'resets 3:45pm (Europe/London)', '2026-07-01T14:45:00.000Z', new Date('2026-07-01T12:00:00Z')],
    ['a date already past this year is next year', 'resets Jan 2, 9am (UTC)', '2027-01-02T09:00:00.000Z'],
    ['the month and am/pm in any case', 'RESETS dec 12, 9AM (UTC)', '2026-12-12T09:00:00.000Z'],
    // Read as 3:30 EST first, that instant is still before the change; the offset at the result (EDT) decides.
    ['a time just after the clocks go forward', 'resets Mar 8, 3:30am (America/New_York)', '2026-03-08T07:30:00.000Z', new Date('2026-03-01T12:00:00Z')],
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
  it.each(["Claude's rate limit was reached. Try again in a minute.", 'Request failed'])('not a limit: %s', (t) =>
    expect(isLimitText(t)).toBe(false));
  it('the phrases are the spec six plus the generic one (P12)', () =>
    expect([...LIMIT_PHRASES]).toEqual([
      'hit your session limit', 'hit your weekly limit', 'hit your Opus limit', 'hit your Sonnet limit', 'hit your limit',
      'usage limit', 'limit reached',
    ]));
});
