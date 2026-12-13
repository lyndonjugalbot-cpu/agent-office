import type { Task } from '@agent-office/shared';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOOK } from '../src/office/art';
import {
  bandColour, bandGlow, bayPicture, floorWindows, signAnchor, STOREY_H, storeyBase, towerHeight, towerWindows, windowLook,
  ROOF_MODULE_H,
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
    expect(towerHeight(1)).toBeCloseTo(STOREY_H + ROOF_MODULE_H);
  });
  it('towerHeight includes the roof module', () => expect(towerHeight(6)).toBeCloseTo(19.5));
  it('hangs the sign on the middle of the right-hand (east) face, leaving the front clear', () => {
    expect(signAnchor(1)).toEqual({ x: 22, h: 5.4, y: 7.5 });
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
  it('counts waiting for the plan as idle (P17)', () => expect(floorWindows([1], [task(1, 1, 'waiting_for_plan')], {}, now)).toBe('idle'));
  it('counts queued as working', () => expect(floorWindows([1], [task(1, 1, 'queued')], {}, now)).toBe('working'));
});

describe('look', () => {
  it('bayPicture is fixed, differs from its neighbour, and receptions only on the lobby', () => {
    for (let s = 0; s < 14; s++) for (const f of ['south', 'east'] as const) for (let i = 0; i < 7; i++) {
      const p = bayPicture(s, f, i); expect(bayPicture(s, f, i)).toBe(p);
      if (i > 0) expect(bayPicture(s, f, i - 1)).not.toBe(p);
      expect(p.startsWith('reception')).toBe(s === 0);
    }
  });
  it('windowLook matches the spec', () => {
    expect(windowLook('idle')).toEqual({ brightness: 0.35, wash: null, washAmount: 0 });
    expect(windowLook('working')).toEqual({ brightness: 1, wash: null, washAmount: 0 });
    expect(windowLook('waiting')).toEqual({ brightness: 1, wash: '#f59e0b', washAmount: 0.45 });
    expect(windowLook('alert')).toEqual({ brightness: 1, wash: '#ef4444', washAmount: 0.45 });
  });
  it('bandGlow pulses 1.0 to 2.2 over 2 s, steady otherwise', () => {
    expect(bandGlow('working', 500, false)).toBe(1); expect(bandGlow('idle', 500, false)).toBe(1);
    expect(bandGlow('waiting', 0, false)).toBeCloseTo(1); expect(bandGlow('waiting', 1000, false)).toBeCloseTo(2.2);
    expect(bandGlow('alert', 2000, false)).toBeCloseTo(1);
    for (const t of [0, 300, 1000, 1700]) { expect(bandGlow('waiting', t, true)).toBe(1.6); expect(bandGlow('alert', t, true)).toBe(1.6); }
  });
  it('bandColour is the wash while waiting or alert, else the department colour', () => {
    expect(bandColour('waiting', '#06b6d4')).toBe('#f59e0b');
    expect(bandColour('alert', '#06b6d4')).toBe('#ef4444');
    expect(bandColour('working', '#06b6d4')).toBe('#06b6d4');
    expect(bandColour('idle', '#06b6d4')).toBe('#06b6d4');
  });
  it('every LOOK file exists', () => Object.values(LOOK).forEach((url) => expect(existsSync(`public${url}`)).toBe(true)));
});
