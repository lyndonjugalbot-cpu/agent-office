import { DESKS_PER_ROW, ROOMS_PER_ROW, type Department, type HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import {
  BASE_DEPTH, DESK_SPACING, LOBBY_DEPTH, ROOM_GAP, ROOM_WIDTH, ROW_DEPTH, layoutOffice, type Rect,
} from '../src/office3d/layout';

const agent = (id: number, firedAt: string | null = null): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt,
  personaUpdateAvailable: false,
});
const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
/** A department whose agents are ids `first .. first + count - 1`. */
const dep = (division: string, order: number, count: number, first = 1): Department => ({
  division, label: division.toUpperCase(), color: '#123456', order, agentIds: range(first, count),
});
const agents = range(1, 50).map((id) => agent(id));
const threeDeps = [dep('a', 0, 1, 1), dep('b', 1, 1, 2), dep('c', 2, 1, 3)];
const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x && inner.z >= outer.z && inner.x + inner.width <= outer.x + outer.width && inner.z + inner.depth <= outer.z + outer.depth;
const LOBBY_WIDTH = ROOMS_PER_ROW * ROOM_WIDTH + (ROOMS_PER_ROW - 1) * ROOM_GAP;

describe('layoutOffice', () => {
  it('puts the lobby at the front, as wide as a grid row', () =>
    expect(layoutOffice([], []).lobby).toEqual({ x: 0, z: 0, width: LOBBY_WIDTH, depth: LOBBY_DEPTH }));

  it('an empty office is the lobby only', () => {
    const l = layoutOffice([], agents);
    expect(l.rooms).toEqual([]);
    expect(l.bounds).toEqual(l.lobby);
  });

  it('two departments sit side by side', () => {
    const l = layoutOffice([dep('a', 0, 1, 1), dep('b', 1, 1, 2)], agents);
    expect(l.rooms[0].rect.z).toBe(l.rooms[1].rect.z);
    expect(l.rooms[0].rect.x).toBe(0);
    expect(l.rooms[1].rect.x).toBe(ROOM_WIDTH + ROOM_GAP);
  });

  it('the first grid row starts behind the lobby', () =>
    expect(layoutOffice([dep('a', 0, 1)], agents).rooms[0].rect.z).toBe(LOBBY_DEPTH + ROOM_GAP));

  it('third department wraps to a new row', () => {
    const l = layoutOffice(threeDeps, agents);
    expect(l.rooms[2].rect.z).toBeGreaterThan(l.rooms[0].rect.z);
    expect(l.rooms[2].rect.x).toBe(0);
  });

  it('a grid row is as deep as its deepest room', () => {
    // Room a has 5 agents (two desk rows), room b one; room c starts after a's depth plus the gap.
    const l = layoutOffice([dep('a', 0, 5, 1), dep('b', 1, 1, 6), dep('c', 2, 1, 7)], agents);
    expect(l.rooms[2].rect.z).toBe(LOBBY_DEPTH + ROOM_GAP + BASE_DEPTH + 2 * ROW_DEPTH + ROOM_GAP);
  });

  it('rooms have a fixed width and the department colour and label', () => {
    const room = layoutOffice([dep('a', 0, 1)], agents).rooms[0];
    expect(room).toMatchObject({ division: 'a', label: 'A', color: '#123456' });
    expect(room.rect.width).toBe(ROOM_WIDTH);
  });

  it('four agents fit one desk row', () =>
    expect(layoutOffice([dep('a', 0, DESKS_PER_ROW)], agents).rooms[0].rect.depth).toBe(BASE_DEPTH + ROW_DEPTH));

  it('five agents need two desk rows', () =>
    expect(layoutOffice([dep('a', 0, 5)], agents).rooms[0].rect.depth).toBe(BASE_DEPTH + 2 * ROW_DEPTH));

  it('desk positions are unique', () => {
    const ps = layoutOffice([dep('a', 0, 8)], agents).rooms[0].desks.map((d) => d.position.join());
    expect(new Set(ps).size).toBe(8);
  });

  it('desks are centred in their row, DESK_SPACING apart, inside the room', () => {
    const room = layoutOffice([dep('a', 0, 6)], agents).rooms[0];
    const centre = room.rect.x + ROOM_WIDTH / 2;
    const row0 = room.desks.slice(0, 4).map((d) => d.position[0]);
    const row1 = room.desks.slice(4).map((d) => d.position[0]);
    const near = (got: number[], want: number[]): void => {
      expect(got).toHaveLength(want.length);
      got.forEach((g, i) => expect(g).toBeCloseTo(want[i] * DESK_SPACING));
    };
    near(row0.map((x) => x - centre), [-1.5, -0.5, 0.5, 1.5]);
    near(row1.map((x) => x - centre), [-0.5, 0.5]);
    expect(room.desks[4].position[1] - room.desks[0].position[1]).toBeCloseTo(ROW_DEPTH);
    for (const d of room.desks) {
      expect(d.position[1]).toBeGreaterThan(room.rect.z);
      expect(d.position[1]).toBeLessThan(room.rect.z + room.rect.depth);
    }
  });

  it('desks follow agentIds order', () => {
    const l = layoutOffice([{ ...dep('a', 0, 0), agentIds: [7, 3, 5] }], agents);
    expect(l.rooms[0].desks.map((d) => [d.agentId, d.deskIndex])).toEqual([[7, 0], [3, 1], [5, 2]]);
  });

  it('agents that are missing or fired get no desk', () => {
    const l = layoutOffice([{ ...dep('a', 0, 0), agentIds: [1, 99, 2] }], [agent(1), agent(2, '2026-01-02T00:00:00Z')]);
    expect(l.rooms[0].desks.map((d) => d.agentId)).toEqual([1]);
    expect(l.rooms[0].rect.depth).toBe(BASE_DEPTH + ROW_DEPTH);
  });

  it('rooms follow division order', () =>
    expect(layoutOffice([dep('z', 1, 1), dep('a', 0, 1)], agents).rooms.map((r) => r.division)).toEqual(['a', 'z']));

  it('bounds cover the lobby and every room', () => {
    const l = layoutOffice([dep('a', 0, 5, 1), dep('b', 1, 1, 6), dep('c', 2, 9, 7)], agents);
    expect(contains(l.bounds, l.lobby)).toBe(true);
    for (const r of l.rooms) expect(contains(l.bounds, r.rect)).toBe(true);
    const last = l.rooms[2].rect;
    expect(l.bounds).toEqual({ x: 0, z: 0, width: LOBBY_WIDTH, depth: last.z + last.depth });
  });
});
