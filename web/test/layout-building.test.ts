import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { DEPARTMENT_PLAN } from '../src/office/floorPlan';
import { besideTile, emptyFloor, layoutBuilding, LOBBY_COLOUR, tileAt, walkable } from '../src/office/layout';
import { themeFor } from '../src/office/theme';
import { findPath } from '../src/office/path';

const agent = (id: number, firedAt: string | null = null): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', provider: 'claude', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt,
  personaUpdateAvailable: false,
});
const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
const dept = (division: string, order: number, ids: number[]): Department => ({
  division, label: division[0].toUpperCase() + division.slice(1), color: '#123456', order, agentIds: ids,
});

describe('layoutBuilding', () => {
  it('puts the lobby first with no agents', () => {
    const floors = layoutBuilding([], []);
    expect(floors.map((f) => f.id)).toEqual(['lobby']);
    expect(floors[0]).toMatchObject({ kind: 'lobby', number: 0, label: 'Lobby', color: LOBBY_COLOUR, width: 22, height: 15 });
    expect(floors[0].division).toBeNull();
    expect(floors[0].entrance).toEqual({ x: 11, y: 14 });
    expect(floors[0].desks).toEqual([]);
    expect(floors[0].spots).toEqual([]);
  });

  it('gives every floor the same footprint', () => {
    const ids = range(1, 13);
    const floors = layoutBuilding(
      [dept('engineering', 0, ids), dept('design', 1, [14]), dept('ops', 2, [15])],
      [...ids, 14, 15].map((i) => agent(i)),
    );
    expect(floors.length).toBe(5);
    for (const f of floors) {
      expect([f.width, f.height, f.tiles.length]).toEqual([22, 15, 330]);
      expect(f.inner).toEqual({ x: 1, y: 1, w: 20, h: 13 });
      expect(f.lift).toEqual({ x: 17, y: 0 });
      expect(f.tiles[17]).toBe('door');
      expect(f.tiles[1]).toBe('wall');
      expect(f.tiles[13]).toBe('wall');
    }
  });

  it('keeps department order and skips empty departments', () => {
    const floors = layoutBuilding(
      [dept('c', 2, [3]), dept('empty', 1, []), dept('a', 0, [1, 2])],
      [agent(1), agent(2), agent(3)],
    );
    expect(floors.map((f) => f.id)).toEqual(['lobby', 'a', 'c']);
    expect(floors.map((f) => f.number)).toEqual([0, 1, 2]);
  });

  it('counts only present agents', () => {
    const floors = layoutBuilding([dept('a', 0, [1, 2])], [agent(1), agent(2, '2026-02-01T00:00:00Z')]);
    expect(floors[1].desks.map((d) => d.agentId)).toEqual([1]);
  });

  it('fits 12 agents on one floor', () => {
    const ids = range(1, 12);
    const floors = layoutBuilding([dept('engineering', 0, ids)], ids.map((i) => agent(i)));
    expect(floors.map((f) => f.id)).toEqual(['lobby', 'engineering']);
    expect(floors[1].desks.length).toBe(12);
  });

  it('adds an overflow floor for the 13th agent, directly above', () => {
    const ids = range(1, 13);
    const floors = layoutBuilding(
      [dept('engineering', 0, ids), dept('design', 1, [14])],
      [...ids, 14].map((i) => agent(i)),
    );
    expect(floors.map((f) => f.id)).toEqual(['lobby', 'engineering', 'engineering:2', 'design']);
    expect(floors[2]).toMatchObject({ label: 'Engineering 2', number: 2, division: 'engineering' });
    expect(floors[2].desks.map((d) => d.agentId)).toEqual([ids[12]]);
    expect(floors[2].desks[0].deskIndex).toBe(0);
    expect(floors[1].desks.length).toBe(12);
  });

  it('removes the overflow floor when back to 12', () => {
    const ids = range(1, 13);
    const agents = [...ids, 14].map((i) => agent(i, i === 5 ? '2026-02-01T00:00:00Z' : null));
    const floors = layoutBuilding([dept('engineering', 0, ids), dept('design', 1, [14])], agents);
    expect(floors.map((f) => f.id)).toEqual(['lobby', 'engineering', 'design']);
    expect(floors[2].number).toBe(2);
  });

  it('always lays out twelve stations, filled in hire order', () => {
    const f = layoutBuilding([dept('e', 0, [7, 8, 9])], [agent(7), agent(8), agent(9)])[1];
    expect(f.stations.map((s) => s.number)).toEqual(range(1, 12));
    expect(f.stations.map((s) => s.agentId)).toEqual([7, 8, 9, ...Array(9).fill(null)]);
    expect(f.desks.map((d) => [d.agentId, d.deskIndex])).toEqual([[7, 0], [8, 1], [9, 2]]);
    expect(f.desks[0]).toMatchObject({ desk: { x: 2, y: 3, w: 2, h: 1 }, chair: { x: 2, y: 2 }, seat: { x: 3, y: 2.55 }, facing: 'down' });
    expect(f.desks[2]).toMatchObject({ chair: { x: 2, y: 5 }, seat: { x: 3, y: 5.45 }, facing: 'up' });
  });

  it('blocks every desk and leaves chairs, the sofa and the window seat walkable', () => {
    const f = layoutBuilding([dept('e', 0, [1])], [agent(1)])[1];
    for (const s of f.stations) {
      for (let x = s.desk.x; x < s.desk.x + s.desk.w; x++) expect(tileAt(f, { x, y: s.desk.y })).toBe('desk');
      expect(tileAt(f, s.chair)).toBe('chair');
    }
    for (const x of [16, 17, 18]) expect(tileAt(f, { x, y: 12 })).toBe('chair');
    expect(tileAt(f, { x: 1, y: 6 })).toBe('chair');
    expect(tileAt(f, { x: 15, y: 5 })).toBe('furniture');
    expect(tileAt(f, { x: 12, y: 3 })).toBe('furniture');
  });

  it('takes the wander spots from the plan, plus one beside each occupied desk', () => {
    const f = layoutBuilding([dept('e', 0, [1, 2])], [agent(1), agent(2)])[1];
    const planned = f.spots.filter((s) => s.kind !== 'beside');
    expect(planned.map((s) => [s.id, s.at, s.facing, s.sit, s.seat])).toEqual(
      DEPARTMENT_PLAN.spots.map((s) => [s.id, s.at, s.facing, s.sit, s.seat]));
    expect(f.spots.filter((s) => s.kind === 'beside').map((s) => [s.id, s.at.x, s.at.y, s.besideAgentId])).toEqual([
      ['beside:1', 3, 2, 1], ['beside:2', 5, 2, 2],
    ]);
    expect(f.spots.every((s) => s.division === 'e')).toBe(true);
  });

  it('lets no one walk through a floor lamp', () => {
    const [lobbyMap, f] = layoutBuilding([dept('e', 0, [1])], [agent(1)]);
    for (const m of [lobbyMap, f]) {
      for (const l of m.plan.lights.filter((q) => q.kind === 'floor-lamp')) {
        expect(walkable(m, { x: Math.floor(l.x), y: Math.floor(l.y) }), `${l.x},${l.y}`).toBe(false);
      }
    }
  });

  it('stands a desk visitor clear of the seated agent, not half a tile from them', () => {
    const f = layoutBuilding([dept('e', 0, [1])], [agent(1)])[1];
    const desk = f.desks[0];
    const beside = f.spots.find((s) => s.id === 'beside:1')!;
    expect(beside.seat).not.toBeNull();
    expect(beside.seat!.x - desk.seat.x).toBeGreaterThanOrEqual(0.85);
    // Still inside its own tile, so it never stands in the next desk's chair.
    expect(Math.floor(beside.seat!.x)).toBe(beside.at.x);
    expect(Math.floor(beside.seat!.y)).toBe(beside.at.y);
  });

  it('gives an overflow floor twelve stations with one owner', () => {
    const ids = range(1, 13);
    const floors = layoutBuilding([dept('e', 0, ids)], ids.map((i) => agent(i)));
    expect(floors[2].stations).toHaveLength(12);
    expect(floors[2].stations.filter((s) => s.agentId !== null).map((s) => s.agentId)).toEqual([13]);
  });

  it('lays out the lobby from its plan', () => {
    const lobby = layoutBuilding([], [])[0];
    expect(lobby.stations).toEqual([]);
    expect(lobby.hiringDesk).toEqual({ x: 3, y: 3, w: 3, h: 2 });
    expect(lobby.projectBoard).toEqual({ x: 18, y: 1, w: 3, h: 1 });
    expect(tileAt(lobby, { x: 11, y: 14 })).toBe('door');
    expect(findPath(lobby, lobby.lift, lobby.entrance!)).not.toBeNull();
  });

  it('keeps every station chair, spot and the lift reachable', () => {
    const ids = range(1, 3);
    const floors = layoutBuilding([dept('e', 0, ids)], ids.map((i) => agent(i)));
    for (const f of floors) {
      expect(walkable(f, f.lift)).toBe(true);
      if (f.entrance) expect(findPath(f, f.lift, f.entrance)).not.toBeNull();
      for (const s of f.stations) expect(findPath(f, f.lift, s.chair)).not.toBeNull();
      for (const s of f.spots) expect(findPath(f, f.lift, s.at)).not.toBeNull();
    }
  });

  it('emptyFloor drops desks and beside spots but keeps the stations, unowned', () => {
    const f = layoutBuilding([dept('e', 0, [1, 2])], [agent(1), agent(2)])[1];
    const e = emptyFloor(f);
    expect(e.desks).toEqual([]);
    expect(e.spots.some((s) => s.id.startsWith('beside:'))).toBe(false);
    expect(e.spots.length).toBe(DEPARTMENT_PLAN.spots.length);
    expect(e.stations).toHaveLength(12);
    expect(e.stations.every((s) => s.agentId === null)).toBe(true);
    expect(tileAt(e, f.desks[0].chair)).toBe('chair');
    expect(tileAt(e, { x: f.desks[0].desk.x, y: f.desks[0].desk.y })).toBe('desk');
  });

  it('gives a custom department with a template an empty floor and uses its template plan & theme', () => {
    const custom: Department = { division: 'growth-lab', label: 'Growth Lab', color: '#c65d7b', template: 'engineering', order: 0, agentIds: [] };
    const floors = layoutBuilding([custom], []);
    expect(floors).toHaveLength(2);
    expect(floors[1].id).toBe('growth-lab');
    expect(floors[1].desks).toEqual([]);
    expect(floors[1].stations).toHaveLength(12);
    expect(floors[1].plan.stations[0].model).toBe('bench-desk');
    expect(themeFor(floors[1]).name).toBe('engineering');
  });

  it('seats up to 3 lobby agents at reception, hiring desk and project board table, all reachable from the lift', () => {
    const lobbyAgent = (id: number, deskIndex: number, firedAt: string | null = null): HiredAgent => ({
      ...agent(id, firedAt), division: 'lobby', deskIndex,
    });
    const lobby = layoutBuilding([], [
      lobbyAgent(10, 0),
      lobbyAgent(11, 1),
      lobbyAgent(12, 2),
      lobbyAgent(13, 0, '2026-02-01T00:00:00Z'),
    ])[0];
    expect(lobby.stations).toEqual([]);
    expect(lobby.desks).toHaveLength(3);
    expect(lobby.desks.map((d) => [d.agentId, d.deskIndex, d.chair, d.facing])).toEqual([
      [10, 0, { x: 11, y: 1 }, 'down'],
      [11, 1, { x: 4, y: 2 }, 'down'],
      [12, 2, { x: 19, y: 4 }, 'up'],
    ]);
    for (const d of lobby.desks) {
      expect(tileAt(lobby, d.chair)).toBe('chair');
      expect(findPath(lobby, lobby.lift, d.chair), `path to seat ${d.deskIndex}`).not.toBeNull();
    }
    // Firing seat 0 keeps seats 1 and 2 at their original posts.
    const afterFire = layoutBuilding([], [lobbyAgent(11, 1), lobbyAgent(12, 2)])[0];
    expect(afterFire.desks.map((d) => [d.agentId, d.deskIndex, d.chair])).toEqual([
      [11, 1, { x: 4, y: 2 }],
      [12, 2, { x: 19, y: 4 }],
    ]);
  });
});

describe('besideTile', () => {
  const floor = layoutBuilding([dept('ops', 0, [1])], [agent(1)])[1];
  it('beside an up or down desk: east of the chair, else west', () => {
    expect(besideTile(floor, { chair: { x: 2, y: 2 }, facing: 'down' })).toEqual({ x: 3, y: 2 });
  });
  it('beside a sideways desk: south of the chair, else north when that is blocked', () => {
    const f = { ...floor, tiles: [...floor.tiles] };
    const at = (x: number, y: number) => y * f.width + x;
    f.tiles[at(16, 10)] = 'floor'; f.tiles[at(16, 11)] = 'furniture'; f.tiles[at(16, 9)] = 'floor';
    expect(besideTile(f, { chair: { x: 16, y: 10 }, facing: 'left' })).toEqual({ x: 16, y: 9 });
    f.tiles[at(16, 9)] = 'furniture';
    expect(besideTile(f, { chair: { x: 16, y: 10 }, facing: 'left' })).toBeNull();
  });
  it('the shared plan floor keeps its twelve stations as before', () => {
    expect(floor.stations).toHaveLength(12);
    expect(floor.stations[0]).toMatchObject({ number: 1, desk: { x: 2, y: 3, w: 2, h: 1 }, chair: { x: 2, y: 2 }, facing: 'down', model: 'desk', screens: 1 });
    expect(floor.stations[11]).toMatchObject({ number: 12, desk: { x: 4, y: 10, w: 2, h: 1 }, chair: { x: 4, y: 11 }, facing: 'up' });
  });
});

describe('the CEO floor', () => {
  const ceo = (firedAt: string | null = null): HiredAgent => ({ ...agent(99, firedAt), division: '_ceo', rosterSlug: '_ceo', nickname: 'CEO' });

  it('stands on top, above every department, signed CEO', () => {
    const floors = layoutBuilding([dept('engineering', 0, [1]), dept('design', 1, [2])], [agent(1), agent(2), ceo()]);
    expect(floors.map((f) => f.id)).toEqual(['lobby', 'engineering', 'design', 'ceo']);
    expect(floors[3]).toMatchObject({ kind: 'executive', number: 3, label: 'CEO', division: '_ceo', entrance: null });
  });

  it('stands even with nobody else hired', () => {
    expect(layoutBuilding([], [ceo()]).map((f) => f.id)).toEqual(['lobby', 'ceo']);
  });

  it('never gives the CEO a department floor', () => {
    expect(layoutBuilding([dept('_ceo', 0, [99])], [ceo()]).map((f) => f.id)).toEqual(['lobby', 'ceo']);
  });

  it('is not there without a CEO', () => {
    expect(layoutBuilding([], [ceo('2026-02-01T00:00:00Z')]).map((f) => f.id)).toEqual(['lobby']);
  });

  it('seats the CEO at the executive desk, facing the room, reachable from the lift, with nowhere to wander', () => {
    const f = layoutBuilding([], [ceo()])[1];
    expect(f.stations).toEqual([]);
    expect(f.spots).toEqual([]);
    expect(f.desks).toHaveLength(1);
    const d = f.desks[0];
    expect(d).toMatchObject({ agentId: 99, deskIndex: 0, facing: 'down' });
    expect(tileAt(f, d.chair)).toBe('chair');
    expect(tileAt(f, { x: d.desk.x, y: d.desk.y })).toBe('furniture');
    expect(d.desk.y).toBe(d.chair.y + 1);
    expect(findPath(f, f.lift, d.chair)).not.toBeNull();
  });

  it('wears the executive theme: navy walls, a walnut floor and gold', () => {
    const t = themeFor(layoutBuilding([], [ceo()])[1]);
    expect(t.name).toBe('executive');
    expect(t.accent).toBe('#d4af37');
  });
});
