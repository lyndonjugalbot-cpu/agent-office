import { describe, expect, it } from 'vitest';
import { formatResetTime } from '../src/time.js';

const now = new Date('2026-12-09T12:00:00Z'); // a Wednesday

describe('formatResetTime', () => {
  it('same day', () => expect(formatResetTime(new Date('2026-12-09T15:45:00Z'), now, 'Europe/London')).toBe('3:45pm'));
  it('another day has its weekday', () => expect(formatResetTime(new Date('2026-12-11T09:00:00Z'), now, 'UTC')).toBe('Fri 9:00am'));
  it('past midnight is the next day', () =>
    expect(formatResetTime(new Date('2026-12-10T00:30:00Z'), new Date('2026-12-09T23:00:00Z'), 'UTC')).toBe('Thu 12:30am'));
});
