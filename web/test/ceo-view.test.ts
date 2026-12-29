import type { HiredAgent, Job, JobStepView, Task } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { firstWords, holdText, jobNeedsOwner, olderCursor, planDraft, statusText, stepLabel, stepsBody, type StepDraft } from '../src/panels/ceo/view';

const step = (over: Partial<JobStepView> = {}): JobStepView => ({
  agentId: 2, instructions: 'Do it', checkAfter: false, taskId: null, status: null, costUsd: 0, result: null, ...over,
});
const job = (over: Partial<Job> = {}): Job => ({
  id: 1, projectId: 1, text: 'Build a contact page with a form and a thank-you note', automationRunId: null,
  phase: 'approved', status: 'running', hold: null, plan: null, question: null, planError: null,
  steps: [step(), step(), step()], currentStep: 0, planningTaskId: 10, costUsd: 0,
  createdAt: '2026-12-29T00:00:00.000Z', approvedAt: '2026-12-29T00:00:00.000Z', endedAt: null, ...over,
});
const agent = (id: number, over: Partial<HiredAgent> = {}): HiredAgent => ({
  id, rosterSlug: `a${id}`, nickname: `A${id}`, emoji: '🙂', color: '#888888', division: 'engineering', deskIndex: 0,
  provider: 'claude', model: null, firedAt: null, ...over,
} as HiredAgent);

describe('jobNeedsOwner', () => {
  it('is true for a question, a plan, an unreadable plan, a hold and a stopped step', () => {
    for (const status of ['question', 'proposed', 'plan_failed', 'held', 'stopped'] as const) expect(jobNeedsOwner(job({ status }))).toBe(true);
  });
  it('is false while planning, queued, running, done or ended', () => {
    for (const status of ['planning', 'queued', 'running', 'done', 'ended'] as const) expect(jobNeedsOwner(job({ status }))).toBe(false);
  });
});

describe('holdText', () => {
  it('names the step that stopped, or the one that could not start', () => {
    expect(holdText(job({ status: 'held', hold: 'blocked', currentStep: 1 }))).toBe("Stopped at step 2: the agent couldn't go on");
    expect(holdText(job({ status: 'held', hold: 'check', currentStep: 0 }))).toBe('Step 1 is ready for you to check');
    expect(holdText(job({ status: 'held', hold: 'agent_gone', currentStep: 1 }))).toBe('Stopped before step 3: its agent left the team');
    expect(holdText(job({ status: 'held', hold: 'folder_missing', currentStep: null }))).toBe("Stopped before step 1: the project folder wasn't found");
    expect(holdText(job({ status: 'held', hold: 'could_not_start', currentStep: 0 }))).toBe("Step 2 couldn't start");
  });
  it('is null without a hold', () => expect(holdText(job())).toBeNull());
});

describe('statusText', () => {
  it('says what the job is doing in plain words', () => {
    expect(statusText(job({ phase: 'planning', status: 'planning' }))).toBe('The CEO is planning');
    expect(statusText(job({ phase: 'question', status: 'question' }))).toBe('The CEO has a question');
    expect(statusText(job({ phase: 'proposed', status: 'proposed' }))).toBe('A plan is ready for you');
    expect(statusText(job({ phase: 'planning', status: 'plan_failed' }))).toBe("The CEO's plan couldn't be read");
    expect(statusText(job({ phase: 'planning', status: 'stopped' }))).toBe('The CEO stopped');
    expect(statusText(job({ status: 'queued', currentStep: null }))).toBe('Waiting for the job before it');
    expect(statusText(job({ status: 'running', currentStep: 1 }))).toBe('Step 2 of 3');
    expect(statusText(job({ status: 'stopped', currentStep: 2 }))).toBe('Step 3 stopped');
    expect(statusText(job({ status: 'held', hold: 'check', currentStep: 0 }))).toBe('Step 1 is ready for you to check');
    expect(statusText(job({ phase: 'done', status: 'done' }))).toBe('Done');
    expect(statusText(job({ phase: 'ended', status: 'ended' }))).toBe('Ended');
  });
});

describe('firstWords', () => {
  it('keeps short text and cuts long text at a word', () => {
    expect(firstWords('Fix the login', 40)).toBe('Fix the login');
    expect(firstWords('Build a contact page with a form and a thank-you note', 24)).toBe('Build a contact page…');
    expect(firstWords('  many\n\nlines here ', 40)).toBe('many lines here');
  });
});

describe('stepLabel', () => {
  const task = (over: Partial<Task>): Task => ({ id: 5, agentId: 2, jobId: 1, jobStep: 1 } as Task & typeof over) as Task;
  it('says which step of which job a task is', () => {
    expect(stepLabel({ ...task({}), jobId: 1, jobStep: 1 } as Task, [job()])).toEqual({ step: 'Step 2 of 3', job: 'Build a contact page with a form…' });
  });
  it('is null for a task outside a job, the planning task, or an unknown job', () => {
    expect(stepLabel({ ...task({}), jobId: null, jobStep: null } as Task, [job()])).toBeNull();
    expect(stepLabel({ ...task({}), jobId: 1, jobStep: null } as Task, [job()])).toBeNull();
    expect(stepLabel({ ...task({}), jobId: 9, jobStep: 0 } as Task, [job()])).toBeNull();
  });
  it('leaves the words out for a scheduled pipeline', () => {
    expect(stepLabel({ ...task({}), jobId: 1, jobStep: 0 } as Task, [job({ text: null })])).toEqual({ step: 'Step 1 of 3', job: null });
  });
});

describe('planDraft and stepsBody', () => {
  const team = [agent(2), agent(3, { provider: 'chatgpt' }), agent(4, { firedAt: '2026-12-01T00:00:00.000Z' }), agent(1, { division: '_ceo', rosterSlug: '_ceo' })];
  it('turns steps into drafts and back', () => {
    const drafts = planDraft([{ agentId: 2, instructions: 'Design', checkAfter: true }, { agentId: 2, instructions: 'Build', checkAfter: false }]);
    expect(drafts).toEqual([
      { agentId: 2, instructions: 'Design', checkAfter: true },
      { agentId: 2, instructions: 'Build', checkAfter: false },
    ]);
    expect(stepsBody(drafts, team)).toEqual([
      { agentId: 2, instructions: 'Design', checkAfter: true },
      { agentId: 2, instructions: 'Build', checkAfter: false },
    ]);
  });
  it('a plan that still carries budgets becomes drafts and steps without them (no-budgets spec §6)', () => {
    const old = [{ agentId: 2, instructions: 'Design', budgetUsd: 1.5, checkAfter: true }, { agentId: 3, instructions: 'Build', budgetUsd: 2, checkAfter: false }];
    const drafts = planDraft(old);
    for (const d of drafts) expect(d).not.toHaveProperty('budget');
    expect(stepsBody(drafts, team)).toEqual([
      { agentId: 2, instructions: 'Design', checkAfter: true },
      { agentId: 3, instructions: 'Build', checkAfter: false },
    ]);
  });
  it('never asks to check after the last step', () => {
    const d: StepDraft[] = [{ agentId: 2, instructions: 'Only', checkAfter: true }];
    expect(stepsBody(d, team)).toEqual([{ agentId: 2, instructions: 'Only', checkAfter: false }]);
  });
  it('is null while a step has no agent, a gone agent, the CEO or no words, or there are too many', () => {
    const ok: StepDraft = { agentId: 2, instructions: 'x', checkAfter: false };
    expect(stepsBody([], team)).toBeNull();
    expect(stepsBody([{ ...ok, agentId: null }], team)).toBeNull();
    expect(stepsBody([{ ...ok, agentId: 4 }], team)).toBeNull();
    expect(stepsBody([{ ...ok, agentId: 1 }], team)).toBeNull();
    expect(stepsBody([{ ...ok, instructions: '  ' }], team)).toBeNull();
    expect(stepsBody(Array.from({ length: 6 }, () => ok), team)).toHaveLength(6);
    expect(stepsBody(Array.from({ length: 7 }, () => ok), team)).toBeNull();
  });
});

describe('olderCursor', () => {
  const finished = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => job({ id: from + i, status: 'done', phase: 'done' }));
  it('pages from the oldest finished job shown, not an old open one', () =>
    expect(olderCursor([], [job({ id: 3, status: 'stopped' }), ...finished(81, 100)])).toBe(81));
  it('then from the oldest job loaded', () =>
    expect(olderCursor(finished(31, 80), [job({ id: 3, status: 'stopped' }), ...finished(81, 100)])).toBe(31));
  it('offers nothing older while every finished job is shown', () =>
    expect(olderCursor([], [job({ id: 3, status: 'stopped' }), ...finished(90, 100)])).toBeNull());
});

