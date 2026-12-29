import type { Task } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { ownTasks } from '../src/panels/history';

const task = (id: number, over: Partial<Task> = {}): Task => ({
  id, projectId: 1, agentId: 1, instructions: 'x', status: 'done', budgetUsd: 5, costUsd: 0, sessionId: null,
  error: null, createdAt: '2026-01-01T00:00:00Z', startedAt: null, finishedAt: null, currentAction: null, ...over,
});

describe('ownTasks', () => {
  it('leaves out live run tasks, newest first', () =>
    expect(ownTasks([task(1)], [task(2, { automationRunId: 9 }), task(3)], 1).map((t) => t.id)).toEqual([3, 1]));
  it('leaves out other agents and lets the live row win', () => {
    const own = ownTasks([task(1, { status: 'working' })], [task(1, { status: 'done' }), task(2, { agentId: 2 })], 1);
    expect(own.map((t) => [t.id, t.status])).toEqual([[1, 'done']]);
  });
});
