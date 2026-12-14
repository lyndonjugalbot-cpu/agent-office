import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { FALLBACK_COLOUR } from '../src/office/colour';
import { facingYaw, nearSides, WALL_HIGH, type Side } from '../src/office/iso';
import { layoutBuilding, type FloorMap } from '../src/office/layout';
import { DEPARTMENT_PLAN, station } from '../src/office/floorPlan';
import { floorParts, tintsFor, TUCK, type FloorParts, type PlacedPiece } from '../src/office/scene/parts';
import { themeFor, type FeatureProp } from '../src/office/theme';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const ids = [1, 2, 3, 4, 5];
const [lobby, floor] = layoutBuilding(
  [{ division: 'platform', label: 'Engineering', color: '#123456', order: 0, agentIds: ids }],
  ids.map(agent),
) as [FloorMap, FloorMap];
/** A Design floor with three owners. */
const design = layoutBuilding(
  [{ division: 'creative', label: 'Design', color: '#123456', order: 0, agentIds: [1, 2, 3] }], [1, 2, 3].map(agent),
)[1];
const named = (p: FloorParts, name: string): PlacedPiece[] => p.pieces.filter((x) => x.name === name);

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
    const p = floorParts(floor, { turn });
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
    const p = floorParts(floor, { turn: 0 });
    expect(wallAt(p, 0, 0)?.near).toBe(false); // NW: both far
    expect(wallAt(p, 21, 0)?.near).toBe(false); // NE: east near, north far
    expect(wallAt(p, 0, 14)?.near).toBe(false); // SW: south near, west far
    expect(wallAt(p, 21, 14)?.near).toBe(true); // SE: both near
    expect(wallAt(p, 5, 14)?.near).toBe(true);
    expect(wallAt(p, 21, 5)?.near).toBe(true);
    expect(wallAt(p, 5, 0)?.near).toBe(false);
    expect(wallAt(p, 0, 5)?.near).toBe(false);
  });

  it.each([0, 1, 2, 3])('hangs only far-wall pieces at turn %s', (turn) => {
    const p = floorParts(floor, { turn });
    const near = nearSides(turn);
    // Every department wall piece is on the north or west wall, both near at turn 2.
    expect(p.wallPieces.length > 0).toBe(turn !== 2);
    for (const w of p.wallPieces) expect(near).not.toContain(w.side);
    const windows = p.wallPieces.filter((w) => w.name === 'window-wide');
    expect(windows).toHaveLength(near.includes('north') ? 0 : 3);
    expect(p.lift === null).toBe(near.includes('north'));
  });

  it('closes the gap above the lift door with a lintel only while the lift is drawn', () => {
    for (const turn of [0, 3]) {
      expect(floorParts(floor, { turn }).liftLintel).toEqual({ rect: { x: 17, y: 0, w: 1, h: 1 }, bottom: 2.1, top: WALL_HIGH });
    }
    for (const turn of [1, 2]) expect(floorParts(floor, { turn }).liftLintel).toBeNull();
    expect(floorParts(lobby, { turn: 0 }).liftLintel?.rect).toEqual({ x: 17, y: 0, w: 1, h: 1 });
  });

  it('leaves door tiles without walls', () => {
    expect(wallAt(floorParts(floor, { turn: 0 }), 17, 0)).toBeUndefined();
    const p = floorParts(lobby, { turn: 0 });
    expect(wallAt(p, 17, 0)).toBeUndefined();
    expect(wallAt(p, 11, 14)).toBeUndefined();
    expect(p.walls).toHaveLength(68);
    // A floor tile still lies under each door.
    expect(p.floors.some((f) => f.x === 17 && f.y === 0)).toBe(true);
    expect(p.floors.some((f) => f.x === 11 && f.y === 14)).toBe(true);
  });

  it('lays the theme zone planes, with a floor under each door', () => {
    const p = floorParts(design, { turn: 0 });
    expect(p.floors.slice(0, 3)).toEqual([
      { x: 1, y: 1, w: 12, h: 13, color: '#a97a50' },
      { x: 13, y: 1, w: 1.5, h: 13, color: '#8a623d' },
      { x: 14.5, y: 1, w: 6.5, h: 13, color: '#9c6f47' },
    ]);
    expect(p.wallColour).toBe('#b45a41');
    expect(p.theme.name).toBe('design');
  });

  it('places every plan piece and a desk and chair at each of the twelve stations', () => {
    const p = floorParts(design, { turn: 0 });
    const stationPieces = 24;
    const featureExtra = 1; // the design easel feature is two models
    expect(p.pieces).toHaveLength(DEPARTMENT_PLAN.pieces.length + stationPieces + featureExtra);
    expect(named(p, 'desk')).toHaveLength(12);
    expect(named(p, 'chair')).toHaveLength(12);
    expect(p.screens.map((s) => s.agentId)).toEqual([1, 2, 3]);
    expect(p.rugs.map((r) => r.name)).toEqual(['rug', 'rug', 'rug', 'round-rug', 'rug']);
    expect(p.rugs[3].size).toEqual({ w: 4.7, d: 4.7 });
  });

  it('turns each desk away from its chair', () => {
    const desks = named(floorParts(design, { turn: 0 }), 'desk');
    expect(desks[0]).toMatchObject({ x: 3, y: 3.5, yaw: facingYaw('up') });
    expect(desks[2]).toMatchObject({ x: 3, y: 4.5, yaw: facingYaw('down') });
  });

  it('tucks an unowned chair 0.3 closer to its desk', () => {
    const chairs = named(floorParts(design, { turn: 0 }), 'chair');
    expect(chairs[0]).toMatchObject({ x: 3, y: 2.55 }); // owned, station 1: at its seat
    expect(chairs[4].y).toBeCloseTo(2.55 + 0.3); // unowned, station 5 (pod B), south-facing like station 1
  });

  it.each([
    ['server', [['server', -0.52], ['server', 0.52]]],
    ['easel', [['easel', -0.6], ['easel', 0.6]]],
    ['board', [['chart-board', 0]]],
    ['meeting', [['whiteboard', 0]]],
    ['shelf', [['bookshelf', 0]]],
  ] as Array<[FeatureProp, Array<[string, number]>]>)('draws the %s feature', (feature, models) => {
    const theme = { ...themeFor(design), feature };
    const p = floorParts(design, { turn: 0, theme });
    const f = DEPARTMENT_PLAN.pieces.find((x) => x.kind === 'feature')!.area;
    const cx = f.x + f.w / 2;
    const got = p.pieces.filter((x) => ['server', 'easel', 'chart-board', 'whiteboard', 'bookshelf'].includes(x.name) && x.y < 9);
    expect(got.map((x) => [x.name, Math.round((x.x - cx) * 100) / 100])).toEqual(models);
  });

  it('takes the other accent where a board draws a piece in it', () => {
    const t = themeFor(design);
    const dept = floorParts(design, { turn: 0 });
    const near = (name: string, x: number, y: number): PlacedPiece =>
      dept.pieces.find((p) => p.name === name && Math.abs(p.x - x) < 0.6 && Math.abs(p.y - y) < 0.6)!;
    // Design board: the lounge armchair is teal, the window seat beige.
    expect(near('armchair', 15.5, 10.55).tints.main).toBe(t.accent2);
    expect(near('armchair', 1.6, 6.6).tints.main).toBe(t.accent);
    // Lobby board: blue sofas, blue hiring guest chairs and a blue-grey coffee bar; gold lounge armchairs.
    const lp = floorParts(lobby, { turn: 0 });
    const lt = lp.theme;
    const all = (name: string) => named(lp, name);
    expect(all('sofa').map((p) => p.tints.main)).toEqual([lt.accent2, lt.accent2]);
    const armchairs = all('armchair');
    expect(armchairs.filter((p) => p.y < 7).map((p) => p.tints.main)).toEqual([lt.accent2, lt.accent2]);
    expect(armchairs.filter((p) => p.y > 7).every((p) => p.tints.main === lt.accent)).toBe(true);
    expect(all('coffee-counter')[0].tints.main).toBe(lt.accent2);
  });

  it('tints by colour role', () => {
    const t = themeFor(design);
    expect(tintsFor('sofa', t).main).toBe('#e8c39a');
    expect(tintsFor('chair', t).main).toBe('#2f6f6a');
    expect(tintsFor('island', t).main).toBe('#2f6f6a');
    expect(tintsFor('fridge', t).main).toBeUndefined();
    // Both boards draw the arcade and pinball in accent2.
    expect(tintsFor('arcade', t).main).toBe('#2f6f6a');
    expect(tintsFor('pinball', t).main).toBe('#2f6f6a');
    expect(tintsFor('coffee-bar', t).main).toBe('#2f6f6a');
    expect(tintsFor('rug', t)).toMatchObject({ rug: '#7a3b2e', rug_border: '#e8c39a', accent: '#e8c39a', accent2: '#2f6f6a' });
  });

  it('lights the floor warmly at the plan lights', () => {
    const p = floorParts(design, { turn: 0 });
    expect(p.lights).toHaveLength(DEPARTMENT_PLAN.lights.length);
    expect(p.lights.every((l) => l.colour === '#ffd9a0')).toBe(true);
  });

  it('sets out the lobby: reception, the hiring desk, the board at the credenza and the chandelier', () => {
    const p = floorParts(lobby, { turn: 0 });
    expect(named(p, 'reception')).toHaveLength(1);
    expect(p.hiringDesk).toMatchObject({ x: 4.45, y: 4 });
    expect(p.board!.x).toBeCloseTo(19.45);
    expect(p.board!.y).toBeCloseTo(1.325);
    expect(p.lights.some((l) => l.kind === 'chandelier')).toBe(true);
    expect(p.screens).toEqual([]);
    expect(named(p, 'desk')).toHaveLength(1); // the hiring desk
  });

  it('takes the accent from the floor colour', () => {
    expect(floorParts(floor, { turn: 0 }).accent).toBe('#123456');
    expect(floorParts({ ...floor, color: 'not a colour' }, { turn: 0 }).accent).toBe(FALLBACK_COLOUR);
  });
});

describe('four-way stations', () => {
  const withStations = (stations: FloorMap['stations']): FloorMap => ({ ...design, stations });
  const sideways = (facing: 'left' | 'right', agentId: number | null, screens: 1 | 2 = 1) => ({
    ...station(1, { x: 4, y: 4, w: 1, h: 2 }, facing, { x: facing === 'right' ? 3 : 5, y: 4 },
      { x: facing === 'right' ? 3.55 : 5.45, y: 5 }, 'desk', screens),
    agentId,
  });

  it('a right-facing station draws its desk model at the desk area centre, turned to face the chair', () => {
    const p = floorParts(withStations([sideways('right', 7)]), { turn: 0 });
    const desk = named(p, 'desk')[0];
    expect([desk.x, desk.y]).toEqual([4.5, 5]);
    expect(desk.yaw).toBeCloseTo(facingYaw('left'));
    const chair = named(p, 'chair')[0];
    expect([chair.x, chair.y]).toEqual([3.55, 5]);
  });
  it("an unowned left-facing station's chair is tucked toward its desk", () => {
    const p = floorParts(withStations([sideways('left', null)]), { turn: 0 });
    expect(named(p, 'chair')[0].x).toBeCloseTo(5.45 - TUCK);
  });
  it('a two-screen desk lights two screens 0.8 apart along its long side; an unowned one none', () => {
    const p = floorParts(withStations([sideways('right', 7, 2)]), { turn: 0 });
    expect(p.screens.map((s) => s.key)).toEqual(['7:0', '7:1']);
    expect(p.screens[0].x).toBeCloseTo(p.screens[1].x);
    expect(Math.abs(p.screens[0].y - p.screens[1].y)).toBeCloseTo(0.8);
    expect(floorParts(withStations([sideways('right', null, 2)]), { turn: 0 }).screens).toEqual([]);
  });
  it.each(['reading-desk', 'bench-desk'] as const)('a %s station draws its own model', (model) => {
    const p = floorParts(withStations([{ ...sideways('right', 7), model }]), { turn: 0 });
    expect(named(p, model)).toHaveLength(1);
    expect(named(p, 'desk')).toHaveLength(0);
  });
  it('the shared plan keeps one screen per owned desk, keyed by owner', () => {
    expect(floorParts(design, { turn: 0 }).screens.map((s) => s.key)).toEqual(['1:0', '2:0', '3:0']);
  });
});

describe('the new piece and wall kinds', () => {
  const withPlan = (plan: Partial<FloorMap['plan']>): FloorMap => ({ ...design, plan: { ...design.plan, ...plan } });
  it('a blackboard on the north wall hangs the wall-blackboard model', () => {
    const p = floorParts(withPlan({ wall: [{ kind: 'blackboard', side: 'north', from: 10.3, to: 14.6, bottom: 0.8, top: 1.9 }] }), { turn: 0 });
    expect(p.wallPieces.map((w) => [w.name, w.along])).toEqual([['wall-blackboard', expect.closeTo(4.3, 5)]]);
  });
  it('a lectern places the lectern model', () => {
    const p = floorParts(withPlan({ pieces: [{ kind: 'lectern', area: { x: 11.9, y: 2, w: 0.8, h: 0.5 }, facing: 'down', blocks: 'furniture' }] }), { turn: 0 });
    expect(named(p, 'lectern')).toHaveLength(1);
  });
  it('a glass wall is stretched along its run; other pieces keep their own size', () => {
    const p = floorParts(withPlan({ pieces: [
      { kind: 'glass-wall', area: { x: 6, y: 2, w: 0.14, h: 3 }, facing: 'right', blocks: 'furniture' },
      { kind: 'glass-wall', area: { x: 6, y: 2, w: 2.5, h: 0.14 }, facing: 'down', blocks: 'furniture' },
      { kind: 'globe', area: { x: 14.1, y: 8.3, w: 0.6, h: 0.6 }, facing: 'down', blocks: 'furniture' },
    ] }), { turn: 0 });
    expect(named(p, 'glass-wall').map((g) => g.size)).toEqual([{ w: 3, d: 0.14 }, { w: 2.5, d: 0.14 }]);
    expect(named(p, 'globe')[0].size).toBeNull();
  });
});
