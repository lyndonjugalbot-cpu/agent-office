import type { Task } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import {
  EDGE_H, floorWindows, ROOF_H, signAnchor, STOREY_H, storeyBase, towerHeight, towerWindows,
} from '../src/office/tower';

const T0 = Date.parse('2026-01-01T00:00:00Z');
const iso = (ms: number): string => new Date(T0 + ms).toISOString();
const task = (id: number, agentId: number, status: Task['status'], over: Partial<Task> = {}): Task => ({
  id, projectId: 1, agentId, instructions: 'x', status, budgetUsd: 5, costUsd: 0, sessionId: null,
  error: null, createdAt: iso(id * 1000), startedAt: null, finishedAt: null, currentAction: null, ...over,
});

describe('tower geometry', () => {
  it('stacks storeys 3 units apart under a roof and its rim', () => {
    expect(storeyBase(2)).toBe(6);
    // 6 storeys of 3, the 0.4 roof and the 0.3 rim standing on it.
    expect(towerHeight(6)).toBeCloseTo(18.7);
    expect(towerHeight(1)).toBeCloseTo(STOREY_H + ROOF_H + EDGE_H);
  });
  it('hangs the sign on the front face', () => {
    expect(signAnchor(1)).toEqual({ x: 11, h: 5.4, y: 15 });
  });
  it('puts 12 windows on each storey', () => {
    const w = towerWindows(2);
    expect(w).toHaveLength(24);
    expect(w.filter((x) => x.storey === 1 && x.face === 'south').map((x) => x.along)).toEqual([1.5, 4.5, 7.5, 10.5, 13.5, 16.5, 19.5]);
    expect(w.filter((x) => x.storey === 1 && x.face === 'east').map((x) => x.along)).toEqual([1.5, 4.5, 7.5, 10.5, 13.5]);
  });
});

describe('floorWindows', () => {
  const now = T0 + 10_000;
  const failed = task(3, 3, 'failed', { finishedAt: iso(5000) });
  const tasks = [task(1, 1, 'working'), task(2, 2, 'waiting_for_you'), failed];

  it('lights the lobby', () => expect(floorWindows(null, [], {}, 0)).toBe('working'));
  it('is idle with no tasks', () => expect(floorWindows([1, 2], [], {}, 0)).toBe('idle'));
  it('ranks alert over waiting over working', () => {
    expect(floorWindows([1], tasks, {}, now)).toBe('working');
    expect(floorWindows([1, 2], tasks, {}, now)).toBe('waiting');
    expect(floorWindows([1, 2, 3], tasks, {}, now)).toBe('alert');
    expect(floorWindows([1, 2, 3], tasks, { [failed.id]: failed.finishedAt! }, now)).toBe('waiting');
  });
  it('counts queued as working', () => expect(floorWindows([1], [task(1, 1, 'queued')], {}, now)).toBe('working'));
});
