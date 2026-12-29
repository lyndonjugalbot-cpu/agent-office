import type { Automation } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import {
  dailyReportDraft, draftBody, draftOf, editBody, emptyDraft, hasProblem, nextRunText, planNote, withKind, type AutomationDraft,
} from '../src/panels/automations/view';

const automation = (over: Partial<Automation> = {}): Automation => ({
  id: 1, name: 'Tidy up', enabled: true, schedule: { kind: 'weekly', day: 1, time: '18:30' },
  steps: [{ agentId: 2, projectId: 3, instructions: 'Tidy the notes', budgetUsd: 1.5 }],
  nextRunAt: null, offReason: null, lastRun: null, lastTaskId: null, problem: null, ...over,
});
const full: AutomationDraft = { ...emptyDraft(5), name: 'Tidy up', agentId: 2, projectId: 3, instructions: 'Tidy the notes' };

describe('drafts', () => {
  it('an empty draft runs daily at 9:00 with the default budget', () =>
    expect(emptyDraft(2.5)).toEqual({ name: '', agentId: null, projectId: null, instructions: '', schedule: { kind: 'daily', time: '09:00' }, budget: '2.5' }));

  it('the daily report fills in everything but the agent and project', () =>
    expect(dailyReportDraft(5)).toEqual({
      name: 'Daily project report', agentId: null, projectId: null, schedule: { kind: 'daily', time: '09:00' }, budget: '5',
      instructions:
        "Review this project folder and write a short report in reports/, named with today's date (for example 2027-01-15.md). Cover what changed recently, what needs attention, and suggested next steps. Don't change any other files.",
    }));

  it('a complete draft becomes the request, trimmed', () =>
    expect(draftBody({ ...full, name: ' Tidy up ', instructions: ' Tidy the notes\n' })).toEqual({
      name: 'Tidy up', enabled: true, schedule: { kind: 'daily', time: '09:00' },
      steps: [{ agentId: 2, projectId: 3, instructions: 'Tidy the notes', budgetUsd: 5 }],
    }));

  it.each<[string, Partial<AutomationDraft>]>([
    ['a blank name', { name: '  ' }],
    ['a name over 80 characters', { name: 'x'.repeat(81) }],
    ['no agent', { agentId: null }],
    ['no project', { projectId: null }],
    ['blank instructions', { instructions: ' \n' }],
    ['a budget of 0.05', { budget: '0.05' }],
    ['a budget of 101', { budget: '101' }],
    ['a cleared time', { schedule: { kind: 'daily', time: '' } }],
  ])('%s is not ready to save', (_, over) => expect(draftBody({ ...full, ...over })).toBeNull());

  it('an automation survives the trip through the form', () => {
    const a = automation();
    expect(draftBody(draftOf(a))).toEqual({ name: a.name, enabled: true, schedule: a.schedule, steps: a.steps });
  });
});

describe('editBody', () => {
  it('never says on or off, so editing a switched-off automation leaves it off', () => {
    const a = automation({ enabled: false });
    expect(editBody({ ...draftOf(a), name: 'New name' })).toEqual({ name: 'New name', schedule: a.schedule, steps: a.steps });
  });
  it('is null while incomplete', () => expect(editBody({ ...draftOf(automation()), name: '' })).toBeNull());
});

describe('schedules', () => {
  it('changing the kind keeps the time', () => {
    expect(withKind({ kind: 'daily', time: '07:15' }, 'weekdays')).toEqual({ kind: 'weekdays', time: '07:15' });
    expect(withKind({ kind: 'daily', time: '07:15' }, 'weekly')).toEqual({ kind: 'weekly', day: 1, time: '07:15' });
    expect(withKind({ kind: 'hours', every: 4 }, 'daily')).toEqual({ kind: 'daily', time: '09:00' });
    expect(withKind({ kind: 'daily', time: '07:15' }, 'hours')).toEqual({ kind: 'hours', every: 6 });
  });

  it('notes how much an hourly schedule uses the plan', () => {
    expect(planNote({ kind: 'hours', every: 1 })).toBe("This runs 24 times a day and counts against your plan's limits.");
    expect(planNote({ kind: 'hours', every: 12 })).toBe("This runs 2 times a day and counts against your plan's limits.");
    expect(planNote({ kind: 'daily', time: '09:00' })).toBeNull();
  });

  it('says when it runs next', () => {
    const now = new Date(2026, 11, 29, 8, 0);
    const text = (d: Date): string => nextRunText(d, now, 'en-US').replace(/\s/g, ' ');
    expect(text(new Date(2026, 11, 29, 9, 0))).toBe('Today at 9:00 AM');
    expect(text(new Date(2026, 11, 30, 9, 0))).toBe('Tomorrow at 9:00 AM');
    expect(text(new Date(2027, 0, 4, 18, 30))).toBe('Mon, Jan 4 at 6:30 PM');
  });
});

it('hasProblem is true when any automation needs attention', () => {
  expect(hasProblem([])).toBe(false);
  expect(hasProblem([automation(), automation({ problem: 'The last run failed.' })])).toBe(true);
  expect(hasProblem([automation()])).toBe(false);
});
