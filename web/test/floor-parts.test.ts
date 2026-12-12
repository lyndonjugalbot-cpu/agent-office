import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { FALLBACK_COLOUR } from '../src/office/colour';
import { facingYaw, nearSides, WALL_HIGH, type Side } from '../src/office/iso';
import { layoutBuilding, type FloorMap } from '../src/office/layout';
import { floorParts, mix, type FloorParts } from '../src/office/scene/parts'; 

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const ids = [1, 2, 3, 4, 5];
const [lobby, floor] = layoutBuilding(
  [{ division: 'engineering', label: 'Engineering', color: '#123456', order: 0, agentIds: ids }],
  ids.map(agent),
) as [FloorMap, FloorMap];

/** The sides of the 22 x 15 footprint a tile lies on (corners lie on two). */
const sidesOf = (x: number, y: number): Side[] => [
  ...(y === 0 ? ['north' as const] : []), ...(y === floor.height - 1 ? ['south' as const] : []),
  ...(x === 0 ? ['west' as const] : []), ...(x === floor.width - 1 ? ['east' as const] : []),
];
const wallAt = (p: FloorParts, x: number, y: number) =>
  p.walls.find((b) => x >= b.rect.x && x < b.rect.x + b.rect.w && y >= b.rect.y && y < b.rect.y + b.rect.h);

describe('floorParts', () => {
  it.each([[0, ['south', 'east']], [2, ['north', 'west']]] as const)('makes the near walls low at turn %s', (turn, near) => {
    expect(nearSides(turn)).toEqual(near);
    const p = floorParts(floor, { sitting: true, turn });
    // The 70-tile wall ring, less the lift door.
    expect(p.walls).toHaveLength(69);
    for (const b of p.walls) {
      expect(b.rect.w * b.rect.h).toBe(1);
      const sides = sidesOf(b.rect.x, b.rect.y);
      expect(sides.length, `${b.rect.x},${b.rect.y} is on the ring`).toBeGreaterThan(0);
      expect(b.near, `${b.rect.x},${b.rect.y}`).toBe(sides.every((s) => (near as readonly Side[]).includes(s)));
    }
  });

  it('keeps a corner high unless both its sides are near', () => {
    const p = floorParts(floor, { sitting: true, turn: 0 });
    expect(wallAt(p, 0, 0)?.near).toBe(false); // NW: both far
    expect(wallAt(p, 21, 0)?.near).toBe(false); // NE: east near, north far
    expect(wallAt(p, 0, 14)?.near).toBe(false); // SW: south near, west far
    expect(wallAt(p, 21, 14)?.near).toBe(true); // SE: both near
    expect(wallAt(p, 5, 14)?.near).toBe(true);
    expect(wallAt(p, 21, 5)?.near).toBe(true);
    expect(wallAt(p, 5, 0)?.near).toBe(false);
    expect(wallAt(p, 0, 5)?.near).toBe(false);
  });

  it('draws back-wall windows and the lift only while the north wall is far', () => {
    expect(floorParts(floor, { sitting: true, turn: 0 }).windows).toEqual([{ x: 1.5, y: 1, yaw: 0 }, { x: 13.5, y: 1, yaw: 0 }]);
    expect(floorParts(floor, { sitting: true, turn: 0 }).lift).toEqual({ x: 17.5, y: 1, yaw: 0 });
    expect(floorParts(floor, { sitting: true, turn: 1 }).windows).toHaveLength(0);
    expect(floorParts(floor, { sitting: true, turn: 1 }).lift).toBeNull();
    expect(floorParts(floor, { sitting: true, turn: 2 }).lift).toBeNull();
    expect(floorParts(floor, { sitting: true, turn: 3 }).lift).toEqual({ x: 17.5, y: 1, yaw: 0 });
  });

  it('closes the gap above the lift door with a lintel only while the lift is drawn', () => {
    for (const turn of [0, 3]) {
      expect(floorParts(floor, { sitting: true, turn }).liftLintel).toEqual({ rect: { x: 17, y: 0, w: 1, h: 1 }, bottom: 2.1, top: WALL_HIGH });
    }
    for (const turn of [1, 2]) expect(floorParts(floor, { sitting: true, turn }).liftLintel).toBeNull();
    expect(floorParts(lobby, { sitting: true, turn: 0 }).liftLintel?.rect).toEqual({ x: 17, y: 0, w: 1, h: 1 });
  });

  it('leaves door tiles without walls', () => {
    expect(wallAt(floorParts(floor, { sitting: true, turn: 0 }), 17, 0)).toBeUndefined();
    const p = floorParts(lobby, { sitting: true, turn: 0 });
    expect(wallAt(p, 17, 0)).toBeUndefined();
    expect(wallAt(p, 11, 14)).toBeUndefined();
    expect(p.walls).toHaveLength(68);
    // A floor tile still lies under each door.
    expect(p.floors.some((f) => f.x === 17 && f.y === 0)).toBe(true);
    expect(p.floors.some((f) => f.x === 11 && f.y === 14)).toBe(true);
  });

  it('designs each floor by department theme', () => {
    const p = floorParts(floor, { sitting: true, turn: 0 });
    const at = (x: number, y: number) => p.floors.find((f) => f.x === x && f.y === y)?.color;
    // Engineering: slate-blue work floor, a shade lighter on checker tiles, break corner its own tone.
    expect(p.theme.name).toBe('engineering');
    expect(p.theme.feature).toBe('server');
    expect(at(5, 5)).toBe(p.theme.floorWork);
    expect(at(5, 6)).toBe(mix(p.theme.floorWork, '#ffffff', 0.05));
    expect(at(17, 5)).toBe(p.theme.floorBreak);
    expect(at(14, 5)).toBe(mix(p.theme.corridor, '#ffffff', 0.05));
    expect(at(0, 0)).toBeUndefined(); // wall
    expect(p.rugs).toHaveLength(2);
    expect(p.wallArt).toHaveLength(4);
    expect(p.lamps).toHaveLength(3);
    expect(p.feature).toEqual({ x: 15, y: 1, w: 2, h: 1 });
    expect(p.meetingTable).toEqual({ x: 16, y: 8, w: 3, h: 2 });
    const l = floorParts(lobby, { sitting: true, turn: 0 });
    expect(l.theme.name).toBe('lobby');
    expect(l.rugs).toHaveLength(3);
  });

  it('gives design and marketing their own identities', () => {
    const mk = (division: string, label: string) => floorParts(
      layoutBuilding([{ division, label, color: '#123456', order: 0, agentIds: [1] }], [agent(1)])[1],
      { sitting: true, turn: 0 },
    ).theme;
    expect(mk('design', 'Design')).toMatchObject({ name: 'design', feature: 'easel' });
    expect(mk('marketing', 'Marketing')).toMatchObject({ name: 'marketing', feature: 'board' });
    expect(mk('wizardry', 'Wizardry').name).toBe('department');
  });

  it('places desks, screens, keyboards and chairs for each desk', () => {
    const p = floorParts(floor, { sitting: true, turn: 0 });
    expect(p.desks).toHaveLength(5);
    // Desk 0 is { x: 2, y: 3, w: 2, h: 1 }, its chair at (2, 4).
    expect(p.desks[0]).toEqual({ agentId: 1, x: 3, y: 3.5, yaw: 0 });
    expect(p.screens[0]).toMatchObject({ agentId: 1, x: 2.5, yaw: 0 });
    expect(p.keyboards).toHaveLength(5);
    expect(p.chairs[0]).toEqual({ agentId: 1, x: 2.5, y: 4.5, yaw: facingYaw('up') });
    expect(floorParts(floor, { sitting: false, turn: 0 }).chairs[0].y).toBe(5);
  });

  it('places the break corner facing into the room', () => {
    const p = floorParts(floor, { sitting: true, turn: 0 });
    expect(p.coffee).toEqual({ x: 20.5, y: 2.5, yaw: facingYaw('left') });
    expect(p.water).toEqual({ x: 20.5, y: 5.5, yaw: facingYaw('left') });
    expect(p.sofas).toEqual([{ x: 17, y: 13.5, yaw: facingYaw('up') }]);
    expect(p.plants).toEqual([
      { x: 1.5, y: 1.5, yaw: 0 }, { x: 20.5, y: 13.5, yaw: 0 },
      { x: 15.5, y: 13.5, yaw: 0 }, { x: 12.5, y: 12.5, yaw: 0 },
    ]); 
    expect(p.hiringDesk).toBeNull();
    expect(p.board).toBeNull();
    const l = floorParts(lobby, { sitting: true, turn: 0 });
    expect(l.coffee.yaw).toBe(facingYaw('right'));
    expect(l.water.yaw).toBe(facingYaw('left'));
  });

  it('places the lobby pieces and nothing at desks', () => {
    const p = floorParts(lobby, { sitting: true, turn: 0 });
    expect(p.hiringDesk).toEqual({ x: 4.5, y: 4.5, yaw: 0 });
    expect(p.board).toEqual({ x: 17.5, y: 4.5, yaw: 0 });
    expect(p.desks).toEqual([]);
    expect(p.screens).toEqual([]);
    expect(p.keyboards).toEqual([]);
    expect(p.chairs).toEqual([]);
    expect(p.sofas).toHaveLength(2);
  });

  it('lists the light pools: every desk and the break corner on a department floor', () => {
    const p = floorParts(floor, { sitting: true, turn: 0 });
    expect(p.pools).toHaveLength(p.desks.length + 1);
    expect(p.pools.slice(0, -1)).toEqual(p.desks.map(({ x, y, yaw }) => ({ x, y, yaw })));
    const b = floor.breakCorner!;
    expect(p.pools[p.pools.length - 1]).toEqual({ x: b.x + b.w / 2, y: b.y + b.h / 2, yaw: 0 });
  });

  it('lists the lobby pools: the hiring desk, the project board and each sofa', () => {
    const p = floorParts(lobby, { sitting: true, turn: 0 });
    expect(p.pools).toHaveLength(2 + p.sofas.length);
    expect(p.pools.slice(0, 2)).toEqual([p.hiringDesk, p.board]);
    expect(p.pools.slice(2)).toEqual(p.sofas);
  });

  it('takes the accent from the floor colour', () => {
    expect(floorParts(floor, { sitting: true, turn: 0 }).accent).toBe('#123456');
    expect(floorParts({ ...floor, color: 'not a colour' }, { sitting: true, turn: 0 }).accent).toBe(FALLBACK_COLOUR);
  });
});
