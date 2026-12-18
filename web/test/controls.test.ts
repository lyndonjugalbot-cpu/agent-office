import { TASK_STATUSES } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { costText, runningOn, sizeText, taskControls } from '../src/panels/controls';

describe('taskControls', () => {
  it.each(['queued', 'working', 'waiting_for_you', 'waiting_for_plan'] as const)('%s can be stopped only', (s) => {
    expect(taskControls(s)).toEqual({ stop: true, resume: null, continueWithBudget: false, reply: false });
  });
  it('failed can be retried and replied to', () => {
    expect(taskControls('failed')).toEqual({ stop: false, resume: 'Retry', continueWithBudget: false, reply: true });
  });
  it.each(['stopped', 'interrupted'] as const)('%s can be resumed and replied to', (s) => {
    expect(taskControls(s)).toEqual({ stop: false, resume: 'Resume', continueWithBudget: false, reply: true });
  });
  it('budget_reached continues with more budget', () => {
    expect(taskControls('budget_reached')).toEqual({ stop: false, resume: null, continueWithBudget: true, reply: true });
  });
  it('done can only be replied to', () => {
    expect(taskControls('done')).toEqual({ stop: false, resume: null, continueWithBudget: false, reply: true });
  });
  it('covers every status', () => {
    for (const s of TASK_STATUSES) expect(taskControls(s)).toBeDefined();
  });
});

describe('tasks on providers that report no cost (ChatGPT)', () => {
  it('a task at its step cap continues without asking for money', () => {
    expect(taskControls('budget_reached', 'chatgpt')).toEqual({ stop: false, resume: 'Continue', continueWithBudget: false, reply: true });
    expect(taskControls('budget_reached', 'claude')).toEqual({ stop: false, resume: null, continueWithBudget: true, reply: true });
  });
  it('the size line names the step cap, not a dollar cap', () => {
    expect(sizeText(0, 5, 'chatgpt')).toBe('Up to 60 steps per run');
    expect(sizeText(1.5, 5, 'claude')).toBe('≈ $1.50 usage of $5.00 cap');
  });
  it('history shows no cost for them', () => {
    expect(costText(0, 'chatgpt')).toBeNull();
    expect(costText(0.5, 'claude')).toBe('≈ $0.50 usage');
  });
});

describe('a task running on another provider (fallback)', () => {
  it('runs on its fallback while it has one, else on its agent\'s provider', () => {
    expect(runningOn({ runningOn: 'chatgpt' }, 'claude')).toBe('chatgpt');
    expect(runningOn({ runningOn: null }, 'claude')).toBe('claude');
    expect(runningOn({}, 'chatgpt')).toBe('chatgpt');
  });
});
