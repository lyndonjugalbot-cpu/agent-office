import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { WALL_HIGH, WALL_LOW } from '../src/office/iso';
import { layoutOffice } from '../src/office/layout';
import { buildingParts, type BuildingParts } from '../src/office/scene/parts';

const agent = (id: number, firedAt: string | null = null): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt,
  personaUpdateAvailable: false,
});
const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
const dept = (division: string, order: number, ids: number[]): Department => ({
  division, label: division.toUpperCase(), color: '#123456', order, agentIds: ids,
});

// The two-department layout from layout.test.ts: room a (one desk) on the left, room b (five desks) on the right.
// Both rooms are { y: 0, h: 12 }; a is x 0..14, b is x 18..32; the lobby wall is row 11, the lobby rows 12..19.
const twoRooms = (agents = range(1, 6).map((i) => agent(i))) =>
  layoutOffice([dept('a', 0, [1]), dept('b', 1, range(2, 5))], agents);

/** The height of the wall block covering tile (x, y), or null when there is none. */
function wallAt(p: BuildingParts, x: number, y: number): number | null {
  const hits = p.walls.filter((b) => x >= b.rect.x && x < b.rect.x + b.rect.w && y >= b.rect.y && y < b.rect.y + b.rect.h);
  expect(hits.length, `${x},${y} is covered once`).toBeLessThanOrEqual(1);
  return hits[0]?.h ?? null;
}

const floorAt = (p: BuildingParts, x: number, y: number): string | undefined =>
  p.floors.find((f) => f.x === x && f.y === y)?.color;

describe('buildingParts', () => {
  it('back bands and left walls are 2.5 high; front and right walls are 0.3', () => {
    const p = buildingParts(twoRooms(), { sitting: true });
    // Left room a: the back band (top wall row + both backWall rows) and the left wall are high.
    expect(wallAt(p, 5, 0)).toBe(WALL_HIGH);
    expect(wallAt(p, 5, 1)).toBe(WALL_HIGH);
    expect(wallAt(p, 5, 2)).toBe(WALL_HIGH);
    expect(wallAt(p, 0, 5)).toBe(WALL_HIGH);
    // Its front wall (shared with the lobby) and its right wall (on the corridor) are low.
    expect(wallAt(p, 5, 11)).toBe(WALL_LOW);
    expect(wallAt(p, 14, 5)).toBe(WALL_LOW);
    // Right room b: high back band; its left wall borders the corridor, so it is low like its front and right walls.
    expect(wallAt(p, 25, 0)).toBe(WALL_HIGH);
    expect(wallAt(p, 25, 2)).toBe(WALL_HIGH);
    expect(wallAt(p, 18, 5)).toBe(WALL_LOW);
    expect(wallAt(p, 25, 11)).toBe(WALL_LOW);
    expect(wallAt(p, 32, 5)).toBe(WALL_LOW);
    // The band is one block per room.
    expect(p.walls).toContainEqual({ rect: { x: 1, y: 0, w: 13, h: 3 }, h: WALL_HIGH });
    expect(p.walls).toContainEqual({ rect: { x: 19, y: 0, w: 13, h: 3 }, h: WALL_HIGH });
    // Doors and floors are gaps.
    expect(wallAt(p, 14, 10)).toBeNull(); // room a's door
    expect(wallAt(p, 16, 11)).toBeNull(); // corridor opening into the lobby
    expect(wallAt(p, 5, 6)).toBeNull();
  });

  it('the lobby wall shared with a room is low', () => {
    const p = buildingParts(twoRooms(), { sitting: true });
    for (const x of [1, 7, 13, 19, 25, 31]) expect(wallAt(p, x, 11), `${x}`).toBe(WALL_LOW);
    // The lobby's own left wall is high, its right and front walls low.
    expect(wallAt(p, 0, 15)).toBe(WALL_HIGH);
    expect(wallAt(p, 32, 15)).toBe(WALL_LOW);
    expect(wallAt(p, 10, 20)).toBe(WALL_LOW);
    // Front-right corner posts: their only floor-like neighbour is to the north-west, and they are still low.
    expect(wallAt(p, 32, 11)).toBe(WALL_LOW);
    expect(wallAt(p, 32, 20)).toBe(WALL_LOW);
    // With no room above it, the lobby's back wall is high.
    const empty = buildingParts(layoutOffice([], []), { sitting: true });
    expect(wallAt(empty, 10, 0)).toBe(WALL_HIGH);
  });

  it('one desk, screen, keyboard and chair per agent, and one window per room window', () => {
    const m = twoRooms();
    const p = buildingParts(m, { sitting: true });
    const ids = m.rooms.flatMap((r) => r.desks.map((d) => d.agentId));
    expect(ids).toHaveLength(6);
    expect(p.desks.map((d) => d.agentId)).toEqual(ids);
    expect(p.screens.map((d) => d.agentId)).toEqual(ids);
    expect(p.chairs.map((d) => d.agentId)).toEqual(ids);
    expect(p.keyboards).toHaveLength(6);
    expect(p.windows).toHaveLength(4);

    const d = m.rooms[0].desks[0]; // desk { x: 2, y: 3, w: 2, h: 1 }, chair (2, 4)
    expect(p.desks[0]).toEqual({ agentId: 1, x: 3, y: 3.5, yaw: 0 });
    expect(p.screens[0]).toMatchObject({ agentId: 1, x: d.chair.x + 0.5, yaw: 0 });
    expect(p.screens[0].y).toBeGreaterThan(d.desk.y);
    expect(p.screens[0].y).toBeLessThan(p.keyboards[0].y);
    expect(p.keyboards[0].x).toBe(d.chair.x + 0.5);
    expect(p.keyboards[0].y).toBeLessThan(d.desk.y + 1);
    expect(p.chairs[0]).toEqual({ agentId: 1, x: 2.5, y: 4.5, yaw: Math.PI });
    // Windows sit on the band's south face (y = inner.y + ROOM_BACK = 3), centred on each window tile.
    expect(p.windows).toContainEqual({ x: 1.5, y: 3, yaw: 0 });
    expect(p.windows).toContainEqual({ x: 13.5, y: 3, yaw: 0 });
    expect(p.windows).toContainEqual({ x: 19.5, y: 3, yaw: 0 });
    // Lobby pieces and plants (two lobby plants plus one per room).
    expect(p.plants).toHaveLength(4);
    expect(p.plants).toContainEqual({ x: 1.5, y: 3.5, yaw: 0 }); // room a's plant
    expect(p.sofas).toHaveLength(2);
    expect(p.hiringDesk).toMatchObject({ x: 5.5, y: m.hiringDesk.y + 0.5 });
    expect(p.board).toMatchObject({ x: 27.5, y: m.projectBoard.y + 0.5 });
    expect(p.coffee).toMatchObject({ x: m.coffee.x + 0.5, y: m.coffee.y + 0.5 });
    expect(p.water).toMatchObject({ x: m.water.x + 0.5, y: m.water.y + 0.5 });
  });

  it('room floors are tinted, lobby and corridor are #d4d8de', () => {
    const m = twoRooms();
    const p = buildingParts(m, { sitting: true });
    // 25 % of #123456 into #d4d8de.
    expect(floorAt(p, 5, 6)).toBe('#a4afbc');
    expect(floorAt(p, 25, 6)).toBe('#a4afbc');
    expect(floorAt(p, 3, 3)).toBe('#a4afbc'); // under a desk
    expect(floorAt(p, 16, 5)).toBe('#d4d8de'); // corridor
    expect(floorAt(p, 16, 11)).toBe('#d4d8de'); // corridor opening
    expect(floorAt(p, 10, 15)).toBe('#d4d8de'); // lobby
    expect(floorAt(p, 16, 20)).toBe('#d4d8de'); // entrance
    expect(floorAt(p, 0, 5)).toBeUndefined(); // wall
    expect(floorAt(p, 5, 1)).toBeUndefined(); // under the back band
    // Every floor-like tile gets exactly one floor.
    const floorLike = m.tiles.filter((k) => k !== 'void' && k !== 'wall' && k !== 'backWall').length;
    expect(p.floors).toHaveLength(floorLike);
  });

  it('counts follow the layout: firing an agent removes its desk pieces', () => {
    const before = buildingParts(twoRooms(), { sitting: true });
    const after = buildingParts(twoRooms(range(1, 6).map((i) => agent(i, i === 4 ? '2026-02-01T00:00:00Z' : null))), { sitting: true });
    for (const k of ['desks', 'screens', 'keyboards', 'chairs'] as const) expect(after[k]).toHaveLength(before[k].length - 1);
    expect(after.desks.map((d) => d.agentId)).not.toContain(4);
    expect(after.screens.map((d) => d.agentId)).not.toContain(4);
    expect(after.chairs.map((d) => d.agentId)).not.toContain(4);
    // Firing room a's only agent removes the room: its windows and plant go too.
    const noA = buildingParts(twoRooms(range(1, 6).map((i) => agent(i, i === 1 ? '2026-02-01T00:00:00Z' : null))), { sitting: true });
    expect(noA.windows).toHaveLength(2);
    expect(noA.plants).toHaveLength(3);
  });

  it('without sitting, chairs are pushed half a tile back', () => {
    const m = twoRooms();
    const sat = buildingParts(m, { sitting: true });
    const stood = buildingParts(m, { sitting: false });
    stood.chairs.forEach((c, i) => {
      expect(c.agentId).toBe(sat.chairs[i].agentId);
      expect(c.x).toBe(sat.chairs[i].x);
      expect(c.y).toBe(sat.chairs[i].y + 0.5);
    });
    expect(stood.desks).toEqual(sat.desks);
  });
});
