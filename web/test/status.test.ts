import type { Task } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { agentStatus, statusLabel } from '../src/panels/status';

const task = (id: number, agentId: number, status: Task['status'], createdAt = '2026-01-01T00:00:00Z'): Task => ({
  id, projectId: 1, agentId, instructions: 'x', status, budgetUsd: 5, costUsd: 0, sessionId: null,
  error: null, createdAt, startedAt: null, finishedAt: null, currentAction: null,
});

describe('statusLabel', () => {
  it('maps every status to its label', () => {
    expect(statusLabel('idle')).toBe('Idle');
    expect(statusLabel('waiting_for_you')).toBe('Waiting for you');
    expect(statusLabel('budget_reached')).toBe('Budget reached');
    expect(statusLabel('queued')).toBe('Queued');
  });
});

describe('agentStatus', () => {
  it('is idle without tasks', () => expect(agentStatus(1, [])).toBe('idle'));
  it('is idle when every task is done or stopped', () =>
    expect(agentStatus(1, [task(1, 1, 'done'), task(2, 1, 'stopped')])).toBe('idle'));
  it('uses the newest task that is not done or stopped', () => {
    const tasks = [task(1, 1, 'working', '2026-01-01T00:00:00Z'), task(2, 1, 'failed', '2026-01-02T00:00:00Z'), task(3, 1, 'done', '2026-01-03T00:00:00Z')];
    expect(agentStatus(1, tasks)).toBe('failed');
  });
  it('breaks createdAt ties by higher id', () =>
    expect(agentStatus(1, [task(5, 1, 'queued'), task(6, 1, 'working')])).toBe('working'));
  it('ignores other agents', () => expect(agentStatus(1, [task(1, 2, 'working')])).toBe('idle'));
});
