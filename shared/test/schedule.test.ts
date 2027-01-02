process.env.TZ = 'America/New_York';
import { describe, expect, it } from 'vitest';
import { isTimed, FilesStart, nextRun, runsPerDay, Schedule, scheduleText, Start, startText, WatchedFolder } from '../src/schedule.js';

type Local = [number, number, number, number, number];
const next = (s: Schedule, local: Local) => nextRun(s, new Date(...local)).toISOString();
const at = (...a: Local) => new Date(...a).toISOString();
const nine = { kind: 'daily', time: '09:00' } as const;

it('runs in the time zone these tests expect', () => {
  expect(new Date(2026, 11, 29, 9, 0).toISOString()).toBe('2026-12-29T14:00:00.000Z');
});

describe('nextRun', () => {
  it('later today, then tomorrow', () => {
    expect(next(nine, [2026, 11, 29, 8, 59])).toBe(at(2026, 11, 29, 9, 0));
    expect(next(nine, [2026, 11, 29, 9, 0])).toBe(at(2026, 11, 30, 9, 0)); // strictly after
  });
  it('crosses the year', () => expect(next(nine, [2026, 11, 31, 10, 0])).toBe(at(2027, 0, 1, 9, 0)));
  it('weekdays skip the weekend', () =>
    expect(next({ kind: 'weekdays', time: '09:00' }, [2027, 0, 1, 10, 0])).toBe(at(2027, 0, 4, 9, 0)));
  it('weekly', () => {
    expect(next({ kind: 'weekly', day: 1, time: '09:00' }, [2027, 0, 4, 8, 59])).toBe(at(2027, 0, 4, 9, 0));
    expect(next({ kind: 'weekly', day: 1, time: '09:00' }, [2027, 0, 4, 9, 0])).toBe(at(2027, 0, 11, 9, 0));
  });
  it('hours count from midnight', () => {
    expect(next({ kind: 'hours', every: 6 }, [2026, 11, 29, 7, 10])).toBe(at(2026, 11, 29, 12, 0));
    expect(next({ kind: 'hours', every: 6 }, [2026, 11, 29, 18, 0])).toBe(at(2026, 11, 30, 0, 0));
  });
  it('moves a time that does not exist forward', () =>
    expect(next({ kind: 'daily', time: '02:30' }, [2027, 2, 14, 0, 0])).toBe('2027-03-14T07:30:00.000Z'));
  it('runs a repeated time once, the first time', () => {
    const s = { kind: 'daily', time: '01:30' } as const;
    const first = nextRun(s, new Date(2027, 10, 7, 0, 0));
    expect(first.toISOString()).toBe('2027-11-07T05:30:00.000Z');
    expect(nextRun(s, first).toISOString()).toBe('2027-11-08T06:30:00.000Z');
  });
  it('an hourly schedule always moves on across both clock changes', () => {
    const s = { kind: 'hours', every: 1 } as const;
    for (const from of [new Date(2027, 2, 13, 23, 30), new Date(2027, 10, 6, 23, 30)]) {
      let t = from;
      for (let i = 0; i < 30; i++) {
        const n = nextRun(s, t);
        expect(n.getTime()).toBeGreaterThan(t.getTime());
        expect(n.getTime() - t.getTime()).toBeLessThanOrEqual(2 * 3_600_000);
        t = n;
      }
    }
  });
});

describe('scheduleText', () => {
  it.each<[Schedule, string]>([
    [{ kind: 'hours', every: 1 }, 'Every hour'],
    [{ kind: 'hours', every: 6 }, 'Every 6 hours'],
    [nine, 'Every day at 9:00 AM'],
    [{ kind: 'weekdays', time: '09:00' }, 'Weekdays at 9:00 AM'],
    [{ kind: 'weekly', day: 1, time: '17:30' }, 'Mondays at 5:30 PM'],
    [{ kind: 'weekly', day: 0, time: '00:05' }, 'Sundays at 12:05 AM'],
  ])('says %j', (s, text) => expect(scheduleText(s, 'en-US').replace(/\s/g, ' ')).toBe(text));
});

it('counts the runs in a day', () => {
  expect(runsPerDay({ kind: 'hours', every: 1 })).toBe(24);
  expect(runsPerDay({ kind: 'hours', every: 8 })).toBe(3);
  expect(runsPerDay(nine)).toBe(1);
});

it.each([
  { kind: 'hours', every: 5 }, { kind: 'daily', time: '24:00' }, { kind: 'daily', time: '9:00' }, { kind: 'daily', time: '09:60' },
  { kind: 'weekly', day: 7, time: '09:00' }, { kind: 'monthly', time: '09:00' },
])('rejects %j', (s) => expect(Schedule.safeParse(s).success).toBe(false));

describe('a start from files (file triggers spec §4, §5)', () => {
  const files = { kind: 'files', folder: 'Inbox', internet: false } as const;

  it('is one of the starts, and the four schedules still are', () => {
    expect(Start.parse(files)).toEqual(files);
    expect(FilesStart.parse({ ...files, internet: true }).internet).toBe(true);
    for (const s of [nine, { kind: 'hours', every: 6 }, { kind: 'weekdays', time: '09:00' }, { kind: 'weekly', day: 1, time: '09:00' }]) {
      expect(Start.parse(s)).toEqual(s);
    }
    expect(Schedule.safeParse(files).success).toBe(false);
    expect(Start.safeParse({ kind: 'files', folder: 'Inbox' }).success).toBe(false);
    expect(Start.safeParse({ kind: 'email' }).success).toBe(false);
  });
  it('takes a folder inside the project and tidies how it is written', () => {
    for (const [typed, folder] of [['Inbox', 'Inbox'], [' Clients\\Inbox/ ', 'Clients/Inbox'], ['Clients/New files', 'Clients/New files'], ['Inbox//', 'Inbox'], ['x'.repeat(200), 'x'.repeat(200)]]) {
      expect(WatchedFolder.parse(typed), typed).toBe(folder);
      expect(Start.parse({ ...files, folder: typed })).toEqual({ ...files, folder });
    }
  });
  it('refuses any other', () => {
    for (const typed of ['..', 'a/../b', '/abs', '\\\\server\\share', '.git', 'a/.hidden', './Inbox', '', '  ', '/', 'a//b', 'a\nb', 'a\u2028b']) {
      const r = WatchedFolder.safeParse(typed);
      expect(r.success, JSON.stringify(typed)).toBe(false);
      expect(r.error!.issues[0]!.message).toBe('Use a folder inside the project, such as Inbox.');
    }
    expect(WatchedFolder.safeParse('x'.repeat(201)).success).toBe(false);
  });
  it('says every start in words', () => {
    expect(startText(files)).toBe('When files arrive in Inbox');
    expect(startText({ ...files, folder: 'Clients/Inbox' })).toBe('When files arrive in Clients/Inbox');
    expect(startText(nine, 'en-US')).toBe(scheduleText(nine, 'en-US'));
  });
});

describe('a start from a new pull request (GitHub trigger spec §4)', () => {
  const mine = { kind: 'pull_request', authors: 'mine' } as const;
  const everyone = { kind: 'pull_request', authors: 'everyone' } as const;

  it('is one of the starts, for the owner\'s own or everyone\'s', () => {
    expect(Start.parse(mine)).toEqual(mine);
    expect(Start.parse(everyone)).toEqual(everyone);
    expect(Start.safeParse({ kind: 'pull_request' }).success).toBe(false);
    expect(Start.safeParse({ kind: 'pull_request', authors: 'team' }).success).toBe(false);
    expect(Schedule.safeParse(mine).success).toBe(false);
  });
  it('says who in words', () => {
    expect(startText(mine)).toBe('When I open a pull request');
    expect(startText(everyone)).toBe('When anyone opens a pull request');
  });
  it('isTimed is true only for a schedule', () => {
    expect([nine, { kind: 'hours', every: 6 } as const].every(isTimed)).toBe(true);
    expect(isTimed(mine)).toBe(false);
    expect(isTimed({ kind: 'files', folder: 'Inbox', internet: false })).toBe(false);
  });
});
