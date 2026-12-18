import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { layoutBuilding, walkable, type FloorMap } from '../src/office/layout';
import { findPath } from '../src/office/path';
import type { Pt } from '../src/office/tiles';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', provider: 'claude', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept = (division: string, order: number, ids: number[]): Department => ({
  division, label: division.toUpperCase(), color: '#123456', order, agentIds: ids,
});

// The engineering floor with one owner: pod A's four desks fill (2, 3)-(5, 4), desk 1's chair at (2, 2); the lift door at (17, 0).
const m: FloorMap = layoutBuilding([dept('ops', 0, [1])], [agent(1)])[1];
const lift = m.lift;
const chair = m.desks[0].chair;
const leftOfDesk: Pt = { x: 1, y: 3 };
const rightOfDesk: Pt = { x: 6, y: 3 };
const breakSpot: Pt = { x: 14, y: 7 };
const manhattan = (a: Pt, b: Pt): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** A copy of the floor with some tiles overwritten to 'wall'. */
const walled = (blocked: Pt[]): FloorMap => {
  const tiles = [...m.tiles];
  for (const p of blocked) tiles[p.y * m.width + p.x] = 'wall';
  return { ...m, tiles };
};

describe('findPath', () => {
  it('sanity: the fixture points are walkable', () => {
    expect(lift).toEqual({ x: 17, y: 0 });
    expect(chair).toEqual({ x: 2, y: 2 });
    for (const p of [lift, chair, leftOfDesk, rightOfDesk, breakSpot]) expect(walkable(m, p)).toBe(true);
  });

  it('shortest path length is Manhattan when clear', () => {
    expect(manhattan(lift, breakSpot)).toBe(10);
    expect(findPath(m, lift, breakSpot)!.length).toBe(manhattan(lift, breakSpot) + 1);
  });

  it('goes around a pod', () => {
    const p = findPath(m, leftOfDesk, rightOfDesk)!;
    p.forEach((q) => expect(walkable(m, q)).toBe(true));
    expect(p.some((q) => (q.y === 3 || q.y === 4) && q.x >= 2 && q.x <= 5)).toBe(false); // never on the desk tiles
    // Round the pod along its chair row above or below it: eight tiles either way.
    expect(p).toHaveLength(8);
    expect(p[0]).toEqual(leftOfDesk);
    expect(p[p.length - 1]).toEqual(rightOfDesk);
  });

  it('every step is one tile', () => {
    const p = findPath(m, lift, chair)!;
    p.slice(1).forEach((q, i) => expect(manhattan(q, p[i])).toBe(1));
  });

  it('reaches a chair from the lift door', () => {
    const p = findPath(m, lift, chair)!;
    expect(p[0]).toEqual(lift);
    expect(p[p.length - 1]).toEqual(chair);
  });

  it('null for a wall target', () => expect(findPath(m, lift, { x: 0, y: 0 })).toBeNull());

  it('null when either end is not walkable', () => {
    expect(findPath(m, { x: 0, y: 0 }, lift)).toBeNull();
    expect(findPath(m, { x: 15, y: 5 }, lift)).toBeNull(); // the pantry island
    expect(findPath(m, lift, { x: 2, y: 3 })).toBeNull(); // desk tile
  });

  it('null when there is no route', () => {
    const sealed = walled([{ x: 5, y: 7 }, { x: 7, y: 7 }, { x: 6, y: 6 }, { x: 6, y: 8 }]);
    expect(walkable(sealed, { x: 6, y: 7 })).toBe(true);
    expect(findPath(sealed, lift, { x: 6, y: 7 })).toBeNull();
  });

  it('same point', () => expect(findPath(m, lift, lift)).toEqual([lift]));

  it('is deterministic', () => {
    expect(findPath(m, lift, chair)).toEqual(findPath(m, lift, chair));
  });
});
