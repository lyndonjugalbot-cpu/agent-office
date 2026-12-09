import { DONE_TICK_MS, type Task } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { agentVisual, isSeated, nextTickExpiry, type AgentVisual } from '../src/office/visual';

const T0 = Date.parse('2026-01-01T00:00:00Z');
const iso = (ms: number): string => new Date(T0 + ms).toISOString();
const task = (id: number, status: Task['status'], over: Partial<Task> = {}): Task => ({
  id, projectId: 1, agentId: 1, instructions: 'x', status, budgetUsd: 5, costUsd: 0, sessionId: null,
  error: null, createdAt: iso(id * 1000), startedAt: null, finishedAt: null, currentAction: null, ...over,
});

describe('agentVisual', () => {
  it('is idle with nothing to show when the agent has no tasks', () =>
    expect(agentVisual(1, [], {}, T0)).toEqual({ status: 'idle', action: null, alert: false, tick: false }));

  it('working shows the current action', () =>
    expect(agentVisual(1, [task(1, 'working', { currentAction: 'Editing a file' })], {}, T0)).toMatchObject({
      status: 'working', action: 'Editing a file', alert: false,
    }));

  it('waiting for the owner keeps the action and the status', () =>
    expect(agentVisual(1, [task(1, 'waiting_for_you', { currentAction: 'Install' })], {}, T0)).toMatchObject({
      status: 'waiting_for_you', action: 'Install',
    }));

  it('waiting for the owner with a newer queued task keeps the flag status and the action', () =>
    expect(agentVisual(1, [task(1, 'waiting_for_you', { currentAction: 'Install' }), task(2, 'queued')], {}, T0)).toMatchObject({
      status: 'waiting_for_you', action: 'Install', alert: false,
    }));

  it('queued has no action', () => expect(agentVisual(1, [task(1, 'queued', { currentAction: 'x' })], {}, T0).action).toBeNull());

  it.each(['failed', 'budget_reached', 'interrupted'] as const)('%s shows the red marker until the task is opened', (status) => {
    const t = task(1, status, { finishedAt: iso(5000) });
    expect(agentVisual(1, [t], {}, T0)).toMatchObject({ status, alert: true });
    expect(agentVisual(1, [t], { 1: iso(5000) }, T0)).toMatchObject({ status, alert: false });
  });

  it('a task that failed again after it was opened shows the marker again', () =>
    expect(agentVisual(1, [task(1, 'failed', { finishedAt: iso(9000) })], { 1: iso(5000) }, T0).alert).toBe(true));

  it('stopped reads as idle', () => expect(agentVisual(1, [task(1, 'stopped')], {}, T0).status).toBe('idle'));

  it('done shows the tick for DONE_TICK_MS after it finished, then idle', () => {
    const tasks = [task(1, 'done', { finishedAt: iso(0) })];
    expect(agentVisual(1, tasks, {}, T0 + DONE_TICK_MS - 1)).toEqual({ status: 'idle', action: null, alert: false, tick: true });
    expect(agentVisual(1, tasks, {}, T0 + DONE_TICK_MS).tick).toBe(false);
  });

  it('no tick when a newer task is running', () => {
    const tasks = [task(1, 'done', { finishedAt: iso(1500) }), task(2, 'working')];
    expect(agentVisual(1, tasks, {}, T0 + 2000)).toMatchObject({ status: 'working', tick: false });
  });

  it('ignores other agents', () => expect(agentVisual(2, [task(1, 'working')], {}, T0).status).toBe('idle'));
});

describe('nextTickExpiry', () => {
  it('is null without recent done tasks', () => {
    expect(nextTickExpiry([], T0)).toBeNull();
    expect(nextTickExpiry([task(1, 'done', { finishedAt: iso(0) })], T0 + DONE_TICK_MS)).toBeNull();
    expect(nextTickExpiry([task(1, 'working')], T0)).toBeNull();
  });

  it('is the earliest moment a showing tick ends', () => {
    const tasks = [task(1, 'done', { finishedAt: iso(3000) }), task(2, 'done', { finishedAt: iso(1000), agentId: 2 })];
    expect(nextTickExpiry(tasks, T0 + 2000)).toBe(T0 + 1000 + DONE_TICK_MS);
  });
});

describe('isSeated', () => {
  const v = (status: AgentVisual['status'], alert = false): AgentVisual => ({ status, action: null, alert, tick: false });
  it.each(['waiting_for_plan', 'queued', 'working', 'waiting_for_you'] as const)('%s is seated', (s) => expect(isSeated(v(s))).toBe(true));
  it('an alert is seated', () => expect(isSeated(v('failed', true))).toBe(true));
  it.each(['idle', 'done'] as const)('%s is not seated', (s) => expect(isSeated(v(s))).toBe(false));
});
