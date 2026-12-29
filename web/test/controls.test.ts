import { TASK_STATUSES } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import * as controls from '../src/panels/controls';
import { STEP_LIMIT_TEXT, runningOn, taskControls } from '../src/panels/controls';

describe('taskControls', () => {
  it.each(['queued', 'working', 'waiting_for_you', 'waiting_for_plan'] as const)('%s can be stopped only', (s) => {
    expect(taskControls(s)).toEqual({ stop: true, resume: null, reply: false });
  });
  it('failed can be retried and replied to', () => {
    expect(taskControls('failed')).toEqual({ stop: false, resume: 'Retry', reply: true });
  });
  it.each(['stopped', 'interrupted'] as const)('%s can be resumed and replied to', (s) => {
    expect(taskControls(s)).toEqual({ stop: false, resume: 'Resume', reply: true });
  });
  it('limit_reached offers Continue and a reply', () => {
    expect(taskControls('limit_reached')).toEqual({ stop: false, resume: 'Continue', reply: true });
  });
  it('done can only be replied to', () => {
    expect(taskControls('done')).toEqual({ stop: false, resume: null, reply: true });
  });
  it('covers every status', () => {
    for (const s of TASK_STATUSES) expect(taskControls(s)).toBeDefined();
  });
});

describe('no budgets (no-budgets spec §4)', () => {
  it('the size line is the step limit', () => {
    expect(STEP_LIMIT_TEXT).toBe('Up to 60 steps per run');
  });
  it('nothing prices a task any more', () => {
    expect(controls).not.toHaveProperty('sizeText');
    expect(controls).not.toHaveProperty('costText');
  });
});

describe('a task running on another provider (fallback)', () => {
  it('runs on its fallback while it has one, else on its agent\'s provider', () => {
    expect(runningOn({ runningOn: 'chatgpt' }, 'claude')).toBe('chatgpt');
    expect(runningOn({ runningOn: null }, 'claude')).toBe('claude');
    expect(runningOn({}, 'chatgpt')).toBe('chatgpt');
  });
});
