import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { layoutOffice, walkable, type OfficeMap } from '../src/office/layout';
import { findPath } from '../src/office/path';
import type { Pt } from '../src/office/tiles';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept = (division: string, order: number, ids: number[]): Department => ({
  division, label: division.toUpperCase(), color: '#123456', order, agentIds: ids,
});

const base: OfficeMap = layoutOffice([dept('engineering', 0, [1])], [agent(1)]);
// The room plant at (1, 3) would otherwise block this fixture's leftOfDesk, so that tile is reset to floor.
const m: OfficeMap = { ...base, tiles: base.tiles.map((k, i) => (i === 3 * base.width + 1 ? 'floor' : k)) };
const entrance = m.entrance; // { x: 16, y: 17 }
const chair = m.rooms[0].desks[0].chair; // { x: 2, y: 4 }
const leftOfDesk: Pt = { x: 1, y: 3 };
const rightOfDesk: Pt = { x: 4, y: 3 };
const lobbySpot: Pt = { x: 16, y: 10 };
const manhattan = (a: Pt, b: Pt): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** A copy of the map with some tiles overwritten to 'wall'. */
const walled = (blocked: Pt[]): OfficeMap => {
  const tiles = [...m.tiles];
  for (const p of blocked) tiles[p.y * m.width + p.x] = 'wall';
  return { ...m, tiles };
};

describe('findPath', () => {
  it('sanity: the fixture points are walkable', () => {
    expect(walkable(m, entrance)).toBe(true);
    expect(walkable(m, chair)).toBe(true);
    expect(walkable(m, leftOfDesk)).toBe(true);
    expect(walkable(m, rightOfDesk)).toBe(true);
    expect(walkable(m, lobbySpot)).toBe(true);
  });

  it('shortest path length is Manhattan when clear', () => {
    expect(manhattan(entrance, lobbySpot)).toBe(7);
    expect(findPath(m, entrance, lobbySpot)!.length).toBe(manhattan(entrance, lobbySpot) + 1);
  });

  it('goes around a desk', () => {
    const p = findPath(m, leftOfDesk, rightOfDesk)!;
    p.forEach((q) => expect(walkable(m, q)).toBe(true));
    expect(p.some((q) => q.y === 3 && (q.x === 2 || q.x === 3))).toBe(false); // never on the desk tiles
    // (1,3) -> (1,4) -> (2,4) -> (3,4) -> (4,4) -> (4,3): six tiles, the detour below the desk
    expect(p).toEqual([
      { x: 1, y: 3 }, { x: 1, y: 4 }, { x: 2, y: 4 }, { x: 3, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 3 },
    ]);
  });

  it('every step is one tile', () => {
    const p = findPath(m, entrance, chair)!;
    p.slice(1).forEach((q, i) => expect(manhattan(q, p[i])).toBe(1));
  });

  it('reaches a chair from the entrance through the corridor and door', () => {
    const p = findPath(m, m.entrance, chair)!;
    expect(p).not.toBeNull();
    expect(p[0]).toEqual(m.entrance);
    expect(p[p.length - 1]).toEqual(chair);
    expect(p).toContainEqual(m.rooms[0].door);
  });

  it('null for a wall target', () => expect(findPath(m, m.entrance, { x: 0, y: 0 })).toBeNull());

  it('null when either end is not walkable', () => {
    expect(findPath(m, { x: 0, y: 0 }, entrance)).toBeNull();
    expect(findPath(m, m.coffee, entrance)).toBeNull(); // furniture
    expect(findPath(m, entrance, { x: 2, y: 3 })).toBeNull(); // desk tile
  });

  it('null when there is no route', () => {
    const sealed = walled([{ x: 15, y: 12 }, { x: 17, y: 12 }, { x: 16, y: 11 }, { x: 16, y: 13 }]);
    expect(walkable(sealed, { x: 16, y: 12 })).toBe(true);
    expect(findPath(sealed, entrance, { x: 16, y: 12 })).toBeNull();
  });

  it('same point', () => expect(findPath(m, m.entrance, m.entrance)).toEqual([m.entrance]));

  it('is deterministic', () => {
    expect(findPath(m, entrance, chair)).toEqual(findPath(m, entrance, chair));
  });
});
