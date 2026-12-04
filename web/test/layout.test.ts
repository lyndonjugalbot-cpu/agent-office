import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { layoutOffice, tileAt, walkable } from '../src/office/layout';
import { findPath } from '../src/office/path';
import { ROOM_BACK } from '../src/office/tiles';

const agent = (id: number, firedAt: string | null = null): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt,
  personaUpdateAvailable: false,
});
const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
const dept = (division: string, order: number, ids: number[]): Department => ({
  division, label: division.toUpperCase(), color: '#123456', order, agentIds: ids,
});

describe('layoutOffice', () => {
  it('one room, one agent: exact geometry', () => {
    const m = layoutOffice([dept('engineering', 0, [1])], [agent(1)]);
    expect([m.width, m.height]).toEqual([33, 18]);
    expect(m.rooms[0].rect).toEqual({ x: 0, y: 0, w: 15, h: 9 });
    expect(m.rooms[0].inner).toEqual({ x: 1, y: 1, w: 13, h: 7 });
    expect(m.rooms[0].desks[0]).toEqual({ agentId: 1, deskIndex: 0, desk: { x: 2, y: 3, w: 2, h: 1 }, chair: { x: 2, y: 4 } });
    expect(m.rooms[0].door).toEqual({ x: 14, y: 7 });
    expect(m.rooms[0].windows).toEqual([{ x: 1, y: 2 }, { x: 13, y: 2 }]);
    expect(m.entrance).toEqual({ x: 16, y: 17 });
    expect(m.hiringDesk).toEqual({ x: 4, y: 11, w: 3, h: 1 });
    expect(m.projectBoard).toEqual({ x: 26, y: 11, w: 3, h: 1 });
    expect(m.coffee).toEqual({ x: 2, y: 14 });
    expect(m.water).toEqual({ x: 30, y: 14 });
    expect(m.sofas).toEqual([{ x: 8, y: 15, w: 2, h: 1 }, { x: 23, y: 15, w: 2, h: 1 }]);
    expect(m.plants).toEqual([{ x: 1, y: 9 }, { x: 31, y: 9 }]);
    expect(m.corridor).toEqual({ x: 15, y: 1, w: 3, h: 7 });
    expect(m.tiles).toHaveLength(33 * 18);
    expect(tileAt(m, { x: 16, y: 8 })).toBe('floor'); // corridor opening into the lobby
    expect(tileAt(m, { x: 14, y: 8 })).toBe('wall');
    expect(tileAt(m, { x: 16, y: 17 })).toBe('door');
    expect(tileAt(m, { x: 14, y: 7 })).toBe('door');
    expect(tileAt(m, { x: 3, y: 3 })).toBe('desk');
    expect(tileAt(m, { x: 2, y: 4 })).toBe('chair');
    expect(tileAt(m, { x: 5, y: 1 })).toBe('backWall');
    expect(tileAt(m, { x: 5, y: 6 })).toBe('floor');
    expect(tileAt(m, { x: 20, y: 3 })).toBe('void'); // no right room
    expect(tileAt(m, { x: 18, y: 3 })).toBe('wall');
    expect(tileAt(m, { x: -1, y: 0 })).toBe('void');
    expect(tileAt(m, { x: 33, y: 0 })).toBe('void');
    expect(tileAt(m, m.hiringDesk)).toBe('furniture');
    expect(tileAt(m, { x: 0, y: 12 })).toBe('wall'); // lobby side walls
    expect(tileAt(m, { x: 32, y: 12 })).toBe('wall');
    expect(tileAt(m, { x: 1, y: 12 })).toBe('floor');
  });

  it('rooms follow division order, left then right, row by row', () => {
    const m = layoutOffice(
      [dept('c', 2, [3]), dept('a', 0, [1]), dept('b', 1, [2])],
      [agent(1), agent(2), agent(3)],
    );
    expect(m.rooms.map((r) => r.division)).toEqual(['a', 'b', 'c']);
    expect(m.rooms[0].rect.x).toBe(0);
    expect(m.rooms[1].rect.x).toBe(18);
    expect(m.rooms[1].door).toEqual({ x: 18, y: m.rooms[1].door.y });
    expect(m.rooms[2].rect.y).toBeLessThan(m.rooms[0].rect.y);
    expect(m.rooms[2].rect.y).toBe(0);
    // two grid rows share the wall line between them
    expect(m.rooms[2].rect.y + m.rooms[2].rect.h - 1).toBe(m.rooms[0].rect.y);
    expect(m.height).toBe(1 + 8 + 8 + 8 + 1);
    expect(tileAt(m, { x: 20, y: 3 })).toBe('void'); // top row has no right room
  });

  it('a fifth desk starts a second band', () => {
    const m = layoutOffice([dept('a', 0, range(1, 5))], range(1, 5).map((i) => agent(i)));
    const d = m.rooms[0].desks;
    expect(d[4].desk.y).toBe(d[0].desk.y + 3);
    expect(d[4].desk.x).toBe(d[0].desk.x);
    expect(d[3].desk.x).toBe(d[0].desk.x + 9);
    expect(d[4].deskIndex).toBe(4);
  });

  it('two rooms in a grid row share the deeper depth', () => {
    const m = layoutOffice(
      [dept('a', 0, [1]), dept('b', 1, range(2, 5))],
      range(1, 6).map((i) => agent(i)),
    );
    expect(m.rooms[0].rect.h).toBe(12);
    expect(m.rooms[1].rect.h).toBe(12);
    expect(m.rooms[0].door.y).toBe(m.rooms[1].door.y);
    expect(m.height).toBe(1 + (10 + 1) + 8 + 1);
  });

  it('no rooms: just the lobby', () => {
    const m = layoutOffice([], []);
    expect(m.height).toBe(10);
    expect(m.corridor).toBeNull();
    expect(m.rooms).toEqual([]);
    expect(tileAt(m, { x: 16, y: 0 })).toBe('wall');
    expect(tileAt(m, { x: 16, y: 1 })).toBe('floor');
    expect(m.entrance).toEqual({ x: 16, y: 9 });
  });

  it('fired and unknown agents get no desk', () => {
    const none = layoutOffice([dept('a', 0, [1, 2])], [agent(1, '2026-02-01T00:00:00Z')]);
    expect(none.rooms).toEqual([]);
    const m = layoutOffice(
      [dept('a', 0, [1, 2, 3, 4]), dept('b', 1, [5])],
      [agent(1), agent(2, '2026-02-01T00:00:00Z'), agent(4)],
    );
    expect(m.rooms.map((r) => r.division)).toEqual(['a']);
    expect(m.rooms[0].desks.map((d) => [d.agentId, d.deskIndex])).toEqual([[1, 0], [4, 1]]);
  });

  it('spots: ids, kinds, divisions and beside agents', () => {
    const m = layoutOffice([dept('eng', 0, [7, 8])], [agent(7), agent(8)]);
    expect(m.spots.map((s) => s.id)).toEqual([
      'coffee', 'water', 'sofa:0', 'sofa:1', 'window:eng:0', 'window:eng:1', 'beside:7', 'beside:8',
    ]);
    const by = (id: string) => m.spots.find((s) => s.id === id)!;
    expect(by('coffee')).toEqual({ id: 'coffee', kind: 'coffee', at: { x: 3, y: 14 }, division: null, besideAgentId: null });
    expect(by('water').at).toEqual({ x: 29, y: 14 });
    expect(by('sofa:0').at).toEqual({ x: 8, y: 14 });
    expect(by('sofa:1').at).toEqual({ x: 23, y: 14 });
    expect(by('window:eng:0')).toMatchObject({ kind: 'window', at: { x: 1, y: 4 }, division: 'eng', besideAgentId: null });
    expect(by('window:eng:1').at).toEqual({ x: 13, y: 3 });
    expect(by('beside:8')).toMatchObject({ kind: 'beside', at: { x: 6, y: 4 }, division: 'eng', besideAgentId: 8 });
  });

  it('every chair and spot is walkable', () => {
    const deps = [dept('a', 0, range(1, 6)), dept('b', 1, range(7, 6)), dept('c', 2, range(13, 6))];
    const m = layoutOffice(deps, range(1, 18).map((i) => agent(i)));
    expect(m.spots.length).toBe(4 + 3 * (2 + 6));
    for (const r of m.rooms) {
      expect(walkable(m, r.door)).toBe(true);
      for (const d of r.desks) expect(walkable(m, d.chair)).toBe(true);
    }
    for (const s of m.spots) expect(walkable(m, s.at)).toBe(true);
    expect(walkable(m, m.entrance)).toBe(true);
    expect(walkable(m, m.coffee)).toBe(false);
  });

  it('every chair and wander spot is reachable from the entrance', () => {
    // Five rooms (three grid rows, the top one half full) with one, four, five, eight and nine desks.
    const sizes = [1, 4, 5, 8, 9];
    let next = 1;
    const deps = sizes.map((n, i) => { const ids = range(next, n); next += n; return dept(`d${i}`, i, ids); });
    const m = layoutOffice(deps, range(1, next - 1).map((i) => agent(i)));
    expect(m.rooms).toHaveLength(5);
    const targets = [...m.rooms.flatMap((r) => r.desks.map((d) => d.chair)), ...m.spots.map((s) => s.at)];
    for (const t of targets) expect(findPath(m, m.entrance, t), `${t.x},${t.y}`).not.toBeNull();
    // And the lone room of a one-agent office.
    const one = layoutOffice([dept('a', 0, [1])], [agent(1)]);
    for (const t of [one.rooms[0].desks[0].chair, ...one.spots.map((s) => s.at)]) expect(findPath(one, one.entrance, t)).not.toBeNull();
  });

  it('every room has a plant at its back-left floor corner, on a furniture tile', () => {
    const deps = [dept('a', 0, range(1, 6)), dept('b', 1, range(7, 3))];
    const m = layoutOffice(deps, range(1, 9).map((i) => agent(i)));
    for (const r of m.rooms) {
      expect(r.plant).toEqual({ x: r.inner.x, y: r.inner.y + ROOM_BACK });
      expect(tileAt(m, r.plant)).toBe('furniture');
      expect(walkable(m, r.plant)).toBe(false);
    }
  });

  it('no spot sits on a plant, and every spot is reachable from its room door', () => {
    const deps = [dept('a', 0, range(1, 6)), dept('b', 1, range(7, 6)), dept('c', 2, range(13, 3))];
    const m = layoutOffice(deps, range(1, 15).map((i) => agent(i)));
    const plants = [...m.plants, ...m.rooms.map((r) => r.plant)];
    for (const s of m.spots) expect(plants).not.toContainEqual(s.at);
    for (const r of m.rooms) {
      for (const s of m.spots.filter((x) => x.division === r.division)) {
        expect(findPath(m, r.door, s.at), s.id).not.toBeNull();
      }
    }
  });
});
