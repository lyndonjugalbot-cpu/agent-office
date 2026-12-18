import { describe, expect, it } from 'vitest';
import { coveredTiles, DEPARTMENT_PLAN, LOBBY_PLAN, type FloorPlan } from '../src/office/floorPlan';

const key = (p: { x: number; y: number }): string => `${p.x},${p.y}`;
const tilesOf = (area: { x: number; y: number; w: number; h: number }): string[] => coveredTiles(area).map(key).sort();
const rect = (x0: number, x1: number, y0: number, y1: number): string[] => {
  const out: string[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${x},${y}`);
  return out.sort();
};

describe('coveredTiles', () => {
  it('covers the tiles whose centres lie inside the area', () => {
    expect(tilesOf({ x: 14.25, y: 1.2, w: 0.5, h: 0.5 })).toEqual(['14,1']);
    expect(tilesOf({ x: 15.2, y: 5.2, w: 3.0, h: 0.9 })).toEqual(rect(15, 17, 5, 5));
  });

  it('takes the midpoint tile on an axis where no centre is inside', () => {
    expect(tilesOf({ x: 12.5, y: 2.2, w: 0.5, h: 3.6 })).toEqual(rect(12, 12, 2, 5));
    expect(tilesOf({ x: 16.55, y: 1.05, w: 0.4, h: 0.5 })).toEqual(['16,1']);
  });
});

describe('DEPARTMENT_PLAN', () => {
  const p = DEPARTMENT_PLAN;

  it('has twelve stations in pod order, numbered by fill order', () => {
    expect(p.stations.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(p.stations[0]).toMatchObject({ number: 1, desk: { x: 2, y: 3, w: 2, h: 1 }, chair: { x: 2, y: 2 }, seat: { x: 3, y: 2.55 }, facing: 'down' });
    expect(p.stations[1]).toMatchObject({ desk: { x: 4, y: 3 }, chair: { x: 4, y: 2 }, seat: { x: 5, y: 2.55 }, facing: 'down' });
    expect(p.stations[2]).toMatchObject({ desk: { x: 2, y: 4 }, chair: { x: 2, y: 5 }, seat: { x: 3, y: 5.45 }, facing: 'up' });
    expect(p.stations[3]).toMatchObject({ number: 4, desk: { x: 4, y: 4, w: 2, h: 1 }, chair: { x: 4, y: 5 }, seat: { x: 5, y: 5.45 }, facing: 'up' });
    expect(p.stations[4].desk).toMatchObject({ x: 8, y: 3 });
    expect(p.stations[8].desk).toMatchObject({ x: 2, y: 9 });
    expect(p.stations[11]).toMatchObject({ desk: { x: 4, y: 10 }, chair: { x: 4, y: 11 }, seat: { x: 5, y: 11.45 } });
  });

  it('has the spec wander spots', () => {
    const rows = p.spots.map((s) => [s.id, s.kind, s.at.x, s.at.y, s.facing, s.sit, s.seat?.x ?? null, s.seat?.y ?? null]);
    expect(rows).toEqual([
      ['coffee', 'coffee', 16, 4, 'down', false, null, null],
      ['water', 'water', 14, 2, 'up', false, null, null],
      ['tv:0', 'tv', 17, 12, 'up', true, 17.2, 12.4],
      ['tv:1', 'tv', 18, 12, 'up', true, 18.2, 12.4],
      ['arcade', 'arcade', 18, 2, 'up', false, null, null],
      ['pinball', 'pinball', 19, 3, 'up', false, null, null],
      ['lounge', 'lounge', 1, 6, 'right', true, 1.6, 6.6],
      ['window:0', 'window', 3, 1, 'up', false, null, null],
      ['window:1', 'window', 10, 1, 'up', false, null, null],
    ]);
  });

  it('has the three floor zones', () => {
    expect(p.zones).toEqual([
      { role: 'floorWork', area: { x: 1, y: 1, w: 12, h: 13 } },
      { role: 'corridor', area: { x: 13, y: 1, w: 1.5, h: 13 } },
      { role: 'floorBreak', area: { x: 14.5, y: 1, w: 6.5, h: 13 } },
    ]);
  });

  it('puts the theme feature along the team bay rug', () => {
    const f = p.pieces.filter((x) => x.kind === 'feature');
    expect(f).toHaveLength(1);
    expect(f[0].area).toEqual({ x: 8.2, y: 8.1, w: 3.4, h: 0.5 });
  });

  it('makes the sofa and window seat walkable seats', () => {
    expect(p.pieces.find((x) => x.kind === 'sofa')?.blocks).toBe('chair');
    expect(p.pieces.find((x) => x.kind === 'window-seat')?.blocks).toBe('chair');
  });

  it('has three north windows, 2.8 wide', () => {
    const w = p.wall.filter((x) => x.kind === 'window');
    expect(w.map((x) => [x.side, x.from, x.to])).toEqual([['north', 1.8, 4.6], ['north', 5.6, 8.4], ['north', 9.4, 12.2]]);
  });
});

describe('LOBBY_PLAN', () => {
  it('has no stations or spots', () => {
    expect(LOBBY_PLAN.stations).toEqual([]);
    expect(LOBBY_PLAN.spots).toEqual([]);
  });

  it('puts reception at the head of the runner and the hiring desk in its nook', () => {
    const reception = LOBBY_PLAN.pieces.find((x) => x.kind === 'reception');
    expect(reception?.area).toMatchObject({ x: 9.5, w: 4 });
    const hiring = LOBBY_PLAN.pieces.find((x) => x.kind === 'hiring-desk');
    expect(tilesOf(hiring!.area)).toEqual(rect(3, 5, 3, 4));
    expect(tilesOf(LOBBY_PLAN.pieces.find((x) => x.kind === 'credenza')!.area)).toEqual(rect(18, 20, 1, 1));
  });
});

describe.each([['department', DEPARTMENT_PLAN], ['lobby', LOBBY_PLAN]] as Array<[string, FloorPlan]>)('%s plan', (_, plan) => {
  it('never puts two blocking pieces on one tile, or one on a desk or chair', () => {
    const seen = new Map<string, string>();
    plan.stations.forEach((s) => {
      tilesOf(s.desk).forEach((t) => seen.set(t, `desk ${s.number}`));
      seen.set(key(s.chair), `chair ${s.number}`);
    });
    for (const piece of plan.pieces) {
      if (!piece.blocks) continue;
      for (const t of tilesOf(piece.area)) {
        expect(seen.get(t), `${piece.kind} on ${t}`).toBeUndefined();
        seen.set(t, piece.kind);
      }
    }
  });

  it('keeps everything inside the inner floor', () => {
    for (const piece of plan.pieces) {
      expect(piece.area.x).toBeGreaterThanOrEqual(0.5);
      expect(piece.area.y).toBeGreaterThanOrEqual(0.5);
      expect(piece.area.x + piece.area.w).toBeLessThanOrEqual(21);
      expect(piece.area.y + piece.area.h).toBeLessThanOrEqual(14);
    }
  });
});
