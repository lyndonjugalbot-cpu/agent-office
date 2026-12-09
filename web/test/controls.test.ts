import { TASK_STATUSES } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { taskControls } from '../src/panels/controls';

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
