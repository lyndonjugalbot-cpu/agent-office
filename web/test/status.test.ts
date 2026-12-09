import type { Task } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { agentStatus, currentAction, statusLabel, statusTask } from '../src/panels/status';

const task = (id: number, agentId: number, status: Task['status'], createdAt = '2026-01-01T00:00:00Z'): Task => ({
  id, projectId: 1, agentId, instructions: 'x', status, budgetUsd: 5, costUsd: 0, sessionId: null,
  error: null, createdAt, startedAt: null, finishedAt: null, currentAction: null,
});

describe('statusLabel', () => {
  it.each([
    ['idle', 'Idle'], ['queued', 'Queued'], ['working', 'Working'], ['waiting_for_you', 'Waiting for you'],
    ['waiting_for_plan', 'Waiting for plan'], ['done', 'Done'], ['failed', 'Failed'], ['stopped', 'Stopped'], ['budget_reached', 'Budget reached'],
    ['interrupted', 'Interrupted'],
  ] as const)('%s -> %s', (status, label) => expect(statusLabel(status)).toBe(label));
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
