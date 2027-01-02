import type { Automation, AutomationRun, Start } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import {
  agentsText, dailyReportDraft, draftBody, draftOf, editBody, emptyDraft, hasProblem, mergeRuns, needsYou, nextRunText, planNote, reviewPullsDraft, runLine, startsText, summarizeFilesDraft,
  whenText, withKind, type AutomationDraft,
} from '../src/panels/automations/view';

const automation = (over: Partial<Automation> = {}): Automation => ({
  id: 1, name: 'Tidy up', enabled: true, start: { kind: 'weekly', day: 1, time: '18:30' },
  steps: [{ agentId: 2, projectId: 3, instructions: 'Tidy the notes', checkAfter: false }],
  nextRunAt: null, offReason: null, lastRun: null, lastTaskId: null, waitingFiles: 0, repo: null, waitingPulls: 0, newReviews: 0, problem: null, ...over,
});
const run = (over: Partial<AutomationRun> = {}): AutomationRun => ({
  id: 1, automationId: 1, trigger: 'schedule', dueAt: '2026-12-29T09:00:00.000Z', createdAt: '2026-12-29T09:00:00.000Z',
  skipReason: null, skipCount: 0, taskId: 7, status: 'done', costUsd: 0, declined: 0, result: 'All good.', files: [], pull: null, jobId: null, jobStatus: null, steps: [], ...over,
});
const FILES: Start = { kind: 'files', folder: 'Inbox', internet: false };
const MINE: Start = { kind: 'pull_request', authors: 'mine' };
const full: AutomationDraft = { ...emptyDraft(), name: 'Tidy up', agentId: 2, projectId: 3, instructions: 'Tidy the notes' };

describe('drafts', () => {
  it('an empty draft runs daily at 9:00', () => {
    expect(emptyDraft()).toEqual({ name: '', agentId: null, projectId: null, instructions: '', start: { kind: 'daily', time: '09:00' } });
    expect(emptyDraft()).not.toHaveProperty('budget');
  });

  it('the daily report fills in everything but the agent and project', () =>
    expect(dailyReportDraft()).toEqual({
      name: 'Daily project report', agentId: null, projectId: null, start: { kind: 'daily', time: '09:00' },
      instructions:
        "Review this project folder and write a short report in reports/, named with today's date (for example 2027-01-15.md). Cover what changed recently, what needs attention, and suggested next steps. Don't change any other files.",
    }));

  it('the files one fills in everything but the agent and project too', () =>
    expect(summarizeFilesDraft()).toEqual({
      name: 'Summarize files I drop in', agentId: null, projectId: null, start: FILES,
      instructions:
        "Read each new file and write a short summary of it in Summaries/, in a Markdown file named after it (for example Summaries/invoice 12.pdf.md). Skip a file that already has a summary there. Don't change the files themselves.",
    }));

  it('so does the one for pull requests', () =>
    expect(reviewPullsDraft()).toEqual({
      name: 'Review my pull requests', agentId: null, projectId: null, start: MINE,
      instructions:
        "Review this pull request. Start with one sentence that says whether it's ready to merge. Then list the problems you found, the most important first, each with its file and line and how to fix it. If you found none, say so plainly.",
    }));

  it('a complete draft becomes the request, trimmed', () =>
    expect(draftBody({ ...full, name: ' Tidy up ', instructions: ' Tidy the notes\n' })).toEqual({
      name: 'Tidy up', enabled: true, start: { kind: 'daily', time: '09:00' },
      steps: [{ agentId: 2, projectId: 3, instructions: 'Tidy the notes', checkAfter: false }],
    }));

  it.each<[string, Partial<AutomationDraft>]>([
    ['a blank name', { name: '  ' }],
    ['a name over 80 characters', { name: 'x'.repeat(81) }],
    ['no agent', { agentId: null }],
    ['no project', { projectId: null }],
    ['blank instructions', { instructions: ' \n' }],
    ['a cleared time', { start: { kind: 'daily', time: '' } }],
    ['a folder outside the project', { start: { ...FILES, folder: '../x' } }],
    ['a cleared folder', { start: { ...FILES, folder: ' ' } }],
  ])('%s is not ready to save', (_, over) => expect(draftBody({ ...full, ...over })).toBeNull());

  it('an automation survives the trip through the form', () => {
    const a = automation();
    expect(draftBody(draftOf(a))).toEqual({ name: a.name, enabled: true, start: a.start, steps: a.steps });
    const files = automation({ start: { ...FILES, folder: 'Clients/Inbox', internet: true } });
    expect(draftBody(draftOf(files))!.start).toEqual(files.start);
    expect(editBody(draftOf(files))!.start).toEqual(files.start);
  });

  it('a folder is saved as the server would write it', () =>
    expect(draftBody({ ...full, start: { ...FILES, folder: ' Clients\\Inbox/ ' } })!.start).toEqual({ ...FILES, folder: 'Clients/Inbox' }));

  it('a draft made from an automation saved with step budgets saves without them (no-budgets spec §7)', () => {
    // As a 0.3.0 server answered: every step carries a budget.
    const old = automation({
      steps: [
        { agentId: 2, projectId: 3, instructions: 'Review', budgetUsd: 5, checkAfter: true },
        { agentId: 4, projectId: 3, instructions: 'Fix', budgetUsd: 5, checkAfter: false },
      ] as unknown as Automation['steps'],
    });
    const d = draftOf(old);
    expect(d).not.toHaveProperty('budget');
    for (const card of d.more ?? []) expect(card).not.toHaveProperty('budget');
    expect(draftBody(d)!.steps).toEqual([
      { agentId: 2, projectId: 3, instructions: 'Review', checkAfter: true },
      { agentId: 4, projectId: 3, instructions: 'Fix', checkAfter: false },
    ]);
    expect(editBody(d)!.steps).toEqual(draftBody(d)!.steps);
  });
});

describe('pipeline drafts', () => {
  const pipeline = automation({
    steps: [
      { agentId: 2, projectId: 3, instructions: 'Review', checkAfter: true },
      { agentId: 4, projectId: 3, instructions: 'Fix', checkAfter: false },
    ],
  });
  it('the steps after the first become cards, and come back in order', () => {
    const d = draftOf(pipeline);
    expect(d).toMatchObject({ agentId: 2, instructions: 'Review', checkAfter: true, more: [{ agentId: 4, instructions: 'Fix', checkAfter: false }] });
    expect(draftBody(d)!.steps).toEqual(pipeline.steps);
  });
  it('the first step is never checked when it is the only one', () =>
    expect(draftBody({ ...full, checkAfter: true, more: [] })!.steps).toEqual([{ agentId: 2, projectId: 3, instructions: 'Tidy the notes', checkAfter: false }]));
  it('the last card is never checked', () =>
    expect(draftBody({ ...full, more: [{ agentId: 4, instructions: 'Fix', checkAfter: true }] })!.steps.map((s) => s.checkAfter)).toEqual([false, false]));
  it('a review has one step, whatever the cards hold', () => {
    const d = { ...full, start: MINE, checkAfter: true, more: [{ agentId: 4, instructions: 'Fix', checkAfter: false }, { agentId: null, instructions: '', checkAfter: false }] };
    expect(draftBody(d)).toEqual({ name: 'Tidy up', enabled: true, start: MINE, steps: [{ agentId: 2, projectId: 3, instructions: 'Tidy the notes', checkAfter: false }] });
    expect(editBody(d)!.steps).toHaveLength(1);
  });
  it.each<[string, Partial<AutomationDraft>]>([
    ['a card with no agent', { more: [{ agentId: null, instructions: 'Fix', checkAfter: false }] }],
    ['a card with no words', { more: [{ agentId: 4, instructions: ' ', checkAfter: false }] }],
  ])('%s is not ready to save', (_, over) => expect(draftBody({ ...full, ...over })).toBeNull());
  it('lists the agents in order', () => {
    expect(agentsText(pipeline, [{ id: 2, nickname: 'Maya' }, { id: 4, nickname: 'Leo' }])).toBe('Maya → Leo');
    expect(agentsText(pipeline, [{ id: 2, nickname: 'Maya' }])).toBe('Maya → An agent who left');
  });
});

describe('editBody', () => {
  it('never says on or off, so editing a switched-off automation leaves it off', () => {
    const a = automation({ enabled: false });
    expect(editBody({ ...draftOf(a), name: 'New name' })).toEqual({ name: 'New name', start: a.start, steps: a.steps });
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

  it('files start with Inbox and no internet, and a time after them is 9:00', () => {
    expect(withKind({ kind: 'daily', time: '07:15' }, 'files')).toEqual(FILES);
    expect(withKind({ ...FILES, folder: 'Mine' } as Start, 'files')).toEqual({ ...FILES, folder: 'Mine' });
    expect(withKind(FILES, 'weekdays')).toEqual({ kind: 'weekdays', time: '09:00' });
    expect(withKind(FILES, 'weekly')).toEqual({ kind: 'weekly', day: 1, time: '09:00' });
    expect(withKind(FILES, 'hours')).toEqual({ kind: 'hours', every: 6 });
  });

  it("pull requests start with the owner's own, and a time after them is 9:00", () => {
    expect(withKind({ kind: 'daily', time: '07:15' }, 'pull_request')).toEqual(MINE);
    expect(withKind({ kind: 'pull_request', authors: 'everyone' }, 'pull_request')).toEqual({ kind: 'pull_request', authors: 'everyone' });
    expect(withKind(MINE, 'daily')).toEqual({ kind: 'daily', time: '09:00' });
    expect(withKind(MINE, 'files')).toEqual(FILES);
    expect(withKind(FILES, 'pull_request')).toEqual(MINE);
  });

  it('notes how much an hourly schedule uses the plan', () => {
    expect(planNote({ kind: 'hours', every: 1 })).toBe("This runs 24 times a day and counts against your plan's limits.");
    expect(planNote({ kind: 'hours', every: 12 })).toBe("This runs 2 times a day and counts against your plan's limits.");
    expect(planNote({ kind: 'daily', time: '09:00' })).toBeNull();
    expect(planNote(FILES)).toBeNull();
  });

  it('says when something runs or ran', () => {
    const now = new Date(2026, 11, 29, 8, 0);
    const text = (d: Date): string => whenText(d, now, 'en-US').replace(/\s/g, ' ');
    expect(text(new Date(2026, 11, 29, 9, 0))).toBe('Today at 9:00 AM');
    expect(text(new Date(2026, 11, 30, 9, 0))).toBe('Tomorrow at 9:00 AM');
    expect(text(new Date(2026, 11, 28, 9, 0))).toBe('Yesterday at 9:00 AM');
    expect(text(new Date(2027, 0, 4, 18, 30))).toBe('Mon, Jan 4 at 6:30 PM');
  });
});

it('says when an automation runs next, and never promises a time that has passed', () => {
  const now = new Date(2026, 11, 29, 8, 0);
  const text = (d: Date | null): string => nextRunText(d && d.toISOString(), now, 'en-US').replace(/\s/g, ' ');
  expect(text(new Date(2026, 11, 29, 9, 0))).toBe('Next run: Today at 9:00 AM');
  expect(text(new Date(2026, 11, 28, 9, 0))).toBe('Due since yesterday at 9:00 AM');
  expect(text(new Date(2026, 11, 26, 9, 0))).toBe('Due since Sat, Dec 26 at 9:00 AM');
  expect(text(null)).toBe('Off');
});

it('says what an automation that starts from files is doing', () => {
  const now = new Date(2026, 11, 29, 8, 0);
  const text = (over: Partial<Automation>): string => startsText(automation(over), now, 'en-US').replace(/\s/g, ' ');
  expect(text({ start: FILES })).toBe('Watching');
  expect(text({ start: FILES, waitingFiles: 1 })).toBe('1 file waiting');
  expect(text({ start: FILES, waitingFiles: 3 })).toBe('3 files waiting');
  expect(text({ start: FILES, enabled: false })).toBe('Off');
  expect(text({ nextRunAt: new Date(2026, 11, 29, 9, 0).toISOString() })).toBe('Next run: Today at 9:00 AM');
  expect(text({ enabled: false })).toBe('Off');
});

it('says what an automation that reviews pull requests is doing, new reviews first', () => {
  const text = (over: Partial<Automation>): string => startsText(automation({ start: MINE, repo: 'acme/shop', ...over }), new Date());
  expect(text({ repo: null })).toBe('Watching');
  expect(text({})).toBe('Watching acme/shop');
  expect(text({ waitingPulls: 1 })).toBe('1 pull request waiting');
  expect(text({ waitingPulls: 2 })).toBe('2 pull requests waiting');
  expect(text({ waitingPulls: 2, newReviews: 1 })).toBe('1 new review');
  expect(text({ newReviews: 2 })).toBe('2 new reviews');
  expect(text({ enabled: false })).toBe('Off');
  expect(text({ enabled: false, newReviews: 1 })).toBe('1 new review');
});

it('hasProblem is true when any automation needs attention', () => {
  expect(hasProblem([])).toBe(false);
  expect(hasProblem([automation(), automation({ problem: 'The last run failed.' })])).toBe(true);
  expect(hasProblem([automation()])).toBe(false);
});

it('needsYou is true for a problem, and for a review the owner has not opened', () => {
  expect(needsYou([])).toBe(false);
  expect(needsYou([automation()])).toBe(false);
  expect(needsYou([automation(), automation({ problem: 'The last run failed.' })])).toBe(true);
  expect(needsYou([automation({ start: MINE, newReviews: 1 })])).toBe(true);
});

describe('runLine', () => {
  it('names the pull request it was for, also when it was skipped', () => {
    const review = { trigger: 'pull_request', pull: { number: 7, title: 'Add a cart' } } as const;
    expect(runLine(run(review)).notes).toEqual(['#7 Add a cart']);
    expect(runLine(run({ ...review, skipReason: 'pull_closed', skipCount: 1, status: 'stopped' })))
      .toEqual({ status: 'Skipped: the pull request was merged or closed first', late: false, notes: ['#7 Add a cart'], result: '' });
  });

  it("a multi-step run shows its job's status, not its newest step's", () => {
    const step = (taskId: number | null) => ({ agentId: 2, instructions: 'x', checkAfter: false, taskId, status: null, result: null, costUsd: 0 });
    const two = [step(7), step(null)];
    expect(runLine(run({ jobId: 4, jobStatus: 'held', steps: two })).status).toBe('Waiting for you');
    expect(runLine(run({ jobId: 4, jobStatus: 'running', status: 'working', steps: [step(7), step(8)] })).status).toBe('Step 2 of 2');
    expect(runLine(run({ jobId: 4, jobStatus: 'queued', taskId: null, status: null, steps: [step(null), step(null)] })).status).toBe('Waiting for its turn');
    expect(runLine(run({ jobId: 4, jobStatus: 'stopped', status: 'failed', steps: two })).status).toBe('Stopped at step 1');
    expect(runLine(run({ jobId: 4, jobStatus: 'ended', taskId: null, status: null, steps: [step(null), step(null)] })).status).toBe('Ended');
    expect(runLine(run({ jobId: 4, jobStatus: 'done', steps: [step(7), step(8)] })).status).toBe('Done');
  });

  it('shows the status and what the agent said', () =>
    expect(runLine(run())).toEqual({ status: 'Done', late: false, notes: [], result: 'All good.' }));
  it('says so when a finished run left no message', () =>
    expect(runLine(run({ result: null }))).toMatchObject({ status: 'Done', result: 'No message' }));
  it('expects no message from a run that is still going', () =>
    expect(runLine(run({ status: 'working', result: null }))).toMatchObject({ status: 'Working', result: '' }));
  it('a run whose task is not there yet is starting', () =>
    expect(runLine(run({ status: null, taskId: null, result: null }))).toMatchObject({ status: 'Starting', result: '' }));
  it('is late when it began more than 5 minutes after it was due', () => {
    expect(runLine(run({ createdAt: '2026-12-29T09:05:00.000Z' })).late).toBe(false);
    expect(runLine(run({ createdAt: '2026-12-29T09:05:01.000Z' })).late).toBe(true);
  });
  it('counts declined steps', () => {
    expect(runLine(run({ declined: 1 })).notes).toEqual(['1 risky step declined']);
    expect(runLine(run({ declined: 2 })).notes).toEqual(['2 risky steps declined']);
  });
  it('counts the files it was for, also when it never started', () => {
    expect(runLine(run({ files: ['a.pdf'] })).notes).toEqual(['1 file']);
    expect(runLine(run({ files: Array.from({ length: 12 }, (_, i) => `${i}.pdf`), declined: 1 })).notes).toEqual(['12 files', '1 risky step declined']);
    expect(runLine(run({ files: ['a.pdf', 'b.pdf'], skipReason: 'could_not_start', skipCount: 1, taskId: null, status: null })))
      .toMatchObject({ status: "Couldn't start", notes: ['2 files'] });
  });
  it('never says what a run used (no-budgets spec §4)', () => {
    const line = runLine(run({ costUsd: 0.5, declined: 1 }));
    expect(line.notes).toEqual(['1 risky step declined']);
    expect(JSON.stringify(line)).not.toMatch(/\$|usage/);
    expect(runLine(run({ costUsd: 0.5 })).notes).toEqual([]);
  });
  it.each<[Partial<AutomationRun>, string]>([
    [{ skipReason: 'still_running', skipCount: 1 }, 'Skipped: an earlier run was still going'],
    [{ skipReason: 'still_running', skipCount: 3 }, 'Skipped 3 times: an earlier run was still going'],
    [{ skipReason: 'folder_missing', skipCount: 1 }, "Skipped: the project folder wasn't found"],
    [{ skipReason: 'could_not_start', skipCount: 1 }, "Couldn't start"],
    [{ skipReason: 'could_not_start', skipCount: 2 }, "Couldn't start 2 times"],
  ])('a run that did not start says why: %o', (over, status) =>
    expect(runLine(run({ ...over, status: null, taskId: null, result: null, createdAt: '2026-12-29T12:00:00.000Z' }))).toEqual({ status, late: false, notes: [], result: '' }));
});

it('mergeRuns puts the newest page over the loaded ones and keeps the older pages', () => {
  const loaded = [run({ id: 5, status: 'working' }), run({ id: 4 }), run({ id: 3 }), run({ id: 2 })];
  const page = [run({ id: 6, status: 'working' }), run({ id: 5 }), run({ id: 3 })];
  expect(mergeRuns(page, loaded).map((r) => [r.id, r.status])).toEqual([[6, 'working'], [5, 'done'], [3, 'done'], [2, 'done']]);
  expect(mergeRuns([], loaded)).toEqual([]);
  // An older page (asked for with beforeId 5) decides only what is below 5.
  expect(mergeRuns([run({ id: 3, status: 'failed' }), run({ id: 1 })], loaded, 5).map((r) => [r.id, r.status])).toEqual([[5, 'working'], [3, 'failed'], [1, 'done']]);
  expect(mergeRuns([], loaded, 3).map((r) => r.id)).toEqual([5, 4, 3]);
});
