import { describe, expect, it } from 'vitest';
import type { ClaudeView, PlanUsage } from '@agent-office/shared';
import { planPill } from '../src/panels/planPill';

const now = new Date('2026-12-09T12:00:00Z');
const SIGNED_IN: ClaudeView = { state: 'signed_in', email: null, plan: null, expiresAt: null, checkedAt: '2026-12-09T11:59:00Z', held: null };
const SIGN_IN_EXPIRED = 'Your Claude sign-in has expired or was refused. Run pnpm claude-login.';
const w = (utilization: number, resetsAt: string | null = null) => ({ utilization, resetsAt });
const usage = (windows: PlanUsage['windows'] = {}, limitedUntil: string | null = null): PlanUsage => ({ windows, limitedUntil, updatedAt: null });

describe('planPill', () => {
  it.each([
    [usage({ five_hour: w(42), seven_day: w(18) }), 'Plan 42% · Week 18%', 'Plan usage: 42% of 5-hour limit, 18% of weekly limit'],
    [usage(), 'Plan —', 'Plan usage: not known yet'],
    [usage({ seven_day_opus: w(90) }), 'Plan —', 'Plan usage: not known yet'],
    [usage({ five_hour: w(42) }), 'Plan 42% · Week —', 'Plan usage: 42% of 5-hour limit, weekly limit not known yet'],
    [usage({ seven_day: w(18) }), 'Plan — · Week 18%', 'Plan usage: 5-hour limit not known yet, 18% of weekly limit'],
    [usage({ five_hour: w(100) }, '2026-12-09T15:45:00Z'), 'Limit · resets 3:45pm', 'Plan limit reached, resets at 3:45pm'],
    [usage({ five_hour: w(42), seven_day: w(18) }, '2026-12-09T11:00:00Z'), 'Plan 42% · Week 18%', 'Plan usage: 42% of 5-hour limit, 18% of weekly limit'],
  ])('signed in: %j', (u, text, name) => expect(planPill(u, SIGNED_IN, now, 'UTC')).toMatchObject({ text, name, tone: 'neutral' }));

  it.each(['signed_out', 'wrong_method', 'unavailable'] as const)('%s asks to sign in, even when limited', (state) =>
    expect(planPill(usage({}, '2026-12-09T15:45:00Z'), { ...SIGNED_IN, state }, now, 'UTC'))
      .toMatchObject({ text: 'Sign in to Claude', name: 'Sign in to Claude', tone: 'accent' }));

  describe('a window past its reset counts as unknown (R23)', () => {
    const YESTERDAY = '2026-12-08T12:00:00Z';
    it.each([
      [usage({ five_hour: w(92, YESTERDAY), seven_day: w(18) }), 'Plan — · Week 18%', 'Plan usage: 5-hour limit not known yet, 18% of weekly limit'],
      [usage({ five_hour: w(42), seven_day: w(18, YESTERDAY) }), 'Plan 42% · Week —', 'Plan usage: 42% of 5-hour limit, weekly limit not known yet'],
      [usage({ five_hour: w(92, YESTERDAY), seven_day: w(18, '2026-12-09T12:00:00Z') }), 'Plan —', 'Plan usage: not known yet'],
      [usage({ five_hour: w(92, '2026-12-09T12:00:01Z') }), 'Plan 92% · Week —', 'Plan usage: 92% of 5-hour limit, weekly limit not known yet'],
    ])('%j', (u, text, name) => expect(planPill(u, SIGNED_IN, now, 'UTC')).toMatchObject({ text, name, tone: 'neutral' }));

    it('and is left out of the hover', () => {
      expect(planPill(usage({ five_hour: w(92, YESTERDAY), seven_day: w(18, '2026-12-11T09:00:00.000Z') }), SIGNED_IN, now, 'UTC').title)
        .toBe('Weekly: 18%, resets Fri 9:00am');
      expect(planPill(usage({ five_hour: w(92, YESTERDAY) }), SIGNED_IN, now, 'UTC').title).toBe('Plan usage not known yet');
    });
  });

  it('a held queue asks to check the sign-in, with the refusal on hover, even when limited', () =>
    expect(planPill(usage({ five_hour: w(42) }, '2026-12-09T15:45:00Z'), { ...SIGNED_IN, held: SIGN_IN_EXPIRED }, now, 'UTC'))
      .toEqual({ text: 'Check Claude sign-in', name: 'Check Claude sign-in', tone: 'accent', title: SIGN_IN_EXPIRED }));

  it('not signed in still wins over a held queue', () =>
    expect(planPill(usage(), { ...SIGNED_IN, state: 'signed_out', held: SIGN_IN_EXPIRED }, now, 'UTC'))
      .toMatchObject({ text: 'Sign in to Claude', name: 'Sign in to Claude', tone: 'accent' }));

  it('M6: before the first sign-in check, the pill shows the plan usage, not a sign-in prompt', () => {
    const unchecked: ClaudeView = { ...SIGNED_IN, state: 'unavailable', checkedAt: null };
    expect(planPill(usage({ five_hour: w(42), seven_day: w(18) }), unchecked, now, 'UTC'))
      .toMatchObject({ text: 'Plan 42% · Week 18%', tone: 'neutral' });
    expect(planPill(usage(), unchecked, now, 'UTC')).toMatchObject({ text: 'Plan —', name: 'Plan usage: not known yet', tone: 'neutral' });
  });

  it('hover lists each known window with its reset', () =>
    expect(planPill(usage({ seven_day: w(18, '2026-12-11T09:00:00.000Z'), five_hour: w(42, '2026-12-09T15:45:00.000Z') }), SIGNED_IN, now, 'UTC').title)
      .toBe('5-hour: 42%, resets 3:45pm\nWeekly: 18%, resets Fri 9:00am'));

  it('orders and labels the other windows', () =>
    expect(planPill(usage({ zeta: w(1), seven_day_sonnet: w(3), alpha: w(2), seven_day_opus: w(4) }), SIGNED_IN, now, 'UTC').title)
      .toBe('Weekly Opus: 4%\nWeekly Sonnet: 3%\nalpha: 2%\nzeta: 1%'));

  it('says so when nothing is known', () =>
    expect(planPill(usage(), SIGNED_IN, now, 'UTC').title).toBe('Plan usage not known yet'));
});
