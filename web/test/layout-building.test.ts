import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { emptyFloor, layoutBuilding, LOBBY_COLOUR, walkable } from '../src/office/layout';
import { findPath } from '../src/office/path';

const agent = (id: number, firedAt: string | null = null): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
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
      expect(f.windows).toEqual([{ x: 1, y: 0 }, { x: 13, y: 0 }]);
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

  it('places desks 3 tiles apart in 3 bands', () => {
    const ids = range(1, 12);
    const f = layoutBuilding([dept('e', 0, ids)], ids.map((i) => agent(i)))[1];
    expect(f.desks[0].desk).toEqual({ x: 2, y: 3, w: 2, h: 1 });
    expect(f.desks[5].desk).toEqual({ x: 5, y: 6, w: 2, h: 1 });
    expect(f.desks[11].chair).toEqual({ x: 11, y: 10 });
    expect(f.tiles[3 * 22 + 3]).toBe('desk');
    expect(f.tiles[4 * 22 + 2]).toBe('chair');
  });

  it('lays out the department furniture and spots', () => {
    const f = layoutBuilding([dept('e', 0, [1])], [agent(1)])[1];
    expect(f.work).toEqual({ x: 1, y: 1, w: 13, h: 13 });
    expect(f.breakCorner).toEqual({ x: 15, y: 1, w: 6, h: 13 });
    expect(f.spots.map((s) => [s.id, s.at.x, s.at.y])).toEqual([
      ['coffee', 19, 2], ['water', 19, 5], ['sofa:0', 16, 12], ['window:0', 1, 2], ['window:1', 13, 1], ['beside:1', 3, 4],
    ]);
    expect(f.spots.every((s) => s.division === 'e')).toBe(true);
    expect(f.spots[5].besideAgentId).toBe(1);
  });

  it('keeps every desk chair, spot and the lift reachable', () => {
    const ids = range(1, 12);
    const floors = layoutBuilding([dept('e', 0, ids)], ids.map((i) => agent(i)));
    for (const f of floors) {
      expect(walkable(f, f.lift)).toBe(true);
      if (f.entrance) expect(findPath(f, f.lift, f.entrance)).not.toBeNull();
      for (const d of f.desks) expect(findPath(f, f.lift, d.chair)).not.toBeNull();
      for (const s of f.spots) expect(findPath(f, f.lift, s.at)).not.toBeNull();
    }
    expect(floors[1].desks.length).toBe(12);
  });

  it('emptyFloor drops desks and beside spots and frees their tiles', () => {
    const f = layoutBuilding([dept('e', 0, [1, 2])], [agent(1), agent(2)])[1];
    const e = emptyFloor(f);
    expect(e.desks).toEqual([]);
    expect(e.spots.some((s) => s.id.startsWith('beside:'))).toBe(false);
    expect(e.spots.length).toBe(5);
    expect(walkable(e, f.desks[0].chair)).toBe(true);
    expect(walkable(e, { x: f.desks[0].desk.x, y: f.desks[0].desk.y })).toBe(true);
    expect(walkable(f, { x: f.desks[0].desk.x, y: f.desks[0].desk.y })).toBe(false);
  });
});
