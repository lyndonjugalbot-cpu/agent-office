import type { Task } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { ALERT_STATUSES, agentStatus, currentAction, statusLabel, statusTask, statusText } from '../src/panels/status';

const task = (id: number, agentId: number, status: Task['status'], createdAt = '2026-01-01T00:00:00Z'): Task => ({
  id, projectId: 1, agentId, instructions: 'x', status, costUsd: 0, sessionId: null,
  error: null, createdAt, startedAt: null, finishedAt: null, currentAction: null,
});

describe('statusLabel', () => {
  it.each([
    ['idle', 'Idle'], ['queued', 'Queued'], ['working', 'Working'], ['waiting_for_you', 'Waiting for you'],
    ['waiting_for_plan', 'Waiting for plan'], ['done', 'Done'], ['failed', 'Failed'], ['stopped', 'Stopped'], ['limit_reached', 'Reached its step limit'],
    ['interrupted', 'Interrupted'],
  ] as const)('%s -> %s', (status, label) => expect(statusLabel(status)).toBe(label));
});

describe('ALERT_STATUSES', () => {
  it('a task at its step limit shows the red marker, as a failed or interrupted one does', () =>
    expect(ALERT_STATUSES).toEqual(['failed', 'limit_reached', 'interrupted']));
});

describe('agentStatus', () => {
  it('is idle without tasks', () => expect(agentStatus(1, [])).toBe('idle'));
  it('is idle when every task is done or stopped', () =>
    expect(agentStatus(1, [task(1, 1, 'done'), task(2, 1, 'stopped')])).toBe('idle'));
  it('uses the newest task that is not done or stopped when none is active', () => {
    const tasks = [task(1, 1, 'failed', '2026-01-01T00:00:00Z'), task(2, 1, 'queued', '2026-01-02T00:00:00Z'), task(3, 1, 'done', '2026-01-03T00:00:00Z')];
    expect(agentStatus(1, tasks)).toBe('queued');
  });
  it('an active (working) task beats a newer failed one', () => {
    const tasks = [task(1, 1, 'working', '2026-01-01T00:00:00Z'), task(2, 1, 'failed', '2026-01-02T00:00:00Z'), task(3, 1, 'done', '2026-01-03T00:00:00Z')];
    expect(agentStatus(1, tasks)).toBe('working');
  });
  it('working + newer queued -> working', () =>
    expect(agentStatus(1, [task(1, 1, 'working', '2026-01-01T00:00:00Z'), task(2, 1, 'queued', '2026-01-02T00:00:00Z')])).toBe('working'));
  it('waiting for you + newer queued -> waiting for you, and the status task is the waiting one', () => {
    const tasks = [task(1, 1, 'waiting_for_you', '2026-01-01T00:00:00Z'), task(2, 1, 'queued', '2026-01-02T00:00:00Z')];
    expect(agentStatus(1, tasks)).toBe('waiting_for_you');
    expect(statusTask(1, tasks)?.id).toBe(1);
  });
  it('a waiting-for-plan task beats a newer queued one (P17)', () => {
    const tasks = [task(1, 1, 'waiting_for_plan', '2026-01-01T00:00:00Z'), task(2, 1, 'queued', '2026-01-02T00:00:00Z')];
    expect(agentStatus(1, tasks)).toBe('waiting_for_plan');
    expect(statusTask(1, tasks)?.id).toBe(1);
  });
  it('breaks createdAt ties by higher id', () =>
    expect(agentStatus(1, [task(5, 1, 'queued'), task(6, 1, 'working')])).toBe('working'));
  it('ignores other agents', () => expect(agentStatus(1, [task(1, 2, 'working')])).toBe('idle'));
});

describe('currentAction', () => {
  const act = (id: number, status: Task['status'], currentAction: string | null) => ({ ...task(id, 1, status), currentAction });
  it('shows the status task action while working or waiting', () => {
    expect(currentAction(1, [act(1, 'working', 'Editing a.ts')])).toBe('Editing a.ts');
    expect(currentAction(1, [act(1, 'waiting_for_you', 'Run: ls')])).toBe('Run: ls');
  });
  it('shows the waiting task action even with a newer queued task', () =>
    expect(currentAction(1, [act(1, 'waiting_for_you', 'Run: ls'), { ...act(2, 'queued', null), createdAt: '2026-01-02T00:00:00Z' }])).toBe('Run: ls'));
  it('is null when idle, queued or failed', () => {
    expect(currentAction(1, [])).toBeNull();
    expect(currentAction(1, [act(1, 'queued', 'old')])).toBeNull();
    expect(currentAction(1, [act(1, 'failed', 'old')])).toBeNull();
    expect(currentAction(1, [act(1, 'done', 'old')])).toBeNull();
  });
});

describe('statusText', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  it('adds the reset time while waiting for the plan', () =>
    expect(statusText('waiting_for_plan', '2026-12-09T15:45:00Z', now, 'UTC')).toBe('Waiting for plan · 3:45pm'));
  it('is just the label without a reset time', () => expect(statusText('waiting_for_plan', null, now, 'UTC')).toBe('Waiting for plan'));
  it('is the label for other statuses', () => expect(statusText('working', '2026-12-09T15:45:00Z', now, 'UTC')).toBe('Working'));
});
