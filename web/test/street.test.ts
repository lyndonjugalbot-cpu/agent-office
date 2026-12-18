import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  CAR_GAP, CAR_KINDS, CAR_SIZES, CAR_SPEED, CROSSROADS, FADE_TILES, FRONT_ROAD, FROZEN_T, GROUND, LANE_LOOP, PAVEMENTS,
  PERSON_GAP_S, PERSON_ROUTES, personDistance, SHADOW_BOX, SIDE_ROAD, STREET_FRAME, TREE_SPECIES, carsAt, lightAt, peopleAt,
  streetProps, streetTime, PAINT, WHEEL_R, carKindOf, carPaint, wheelTurn, lookProps, treeSpots, AVENUE_IN, LAWN_TREES, spanFade,
  type LookProp, type Mover, type TreeSpot,
} from '../src/office/street';
import { onIsland, onLand, roadSpan } from '../src/office/island';
import { CHARACTERS } from '../src/office/art';
import type { TileRect } from '../src/office/tiles';
import { TOWER_RECT } from '../src/office/tower';

const DT = 0.05;
const STARTS = [0, 1e6];
const TOL = 1e-6;
const TOWER = TOWER_RECT;

function samples(fn: (t: number) => void): void {
  for (const t0 of STARTS) for (let i = 0; i <= 72 / DT; i++) fn(t0 + i * DT);
}
const inside = (x: number, y: number, r: TileRect, m = 0): boolean =>
  x > r.x - m && x < r.x + r.w + m && y > r.y - m && y < r.y + r.h + m;
function dist(x: number, y: number, r: TileRect): number {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  return Math.hypot(dx, dy);
}
const mod = (a: number, m: number): number => ((a % m) + m) % m;

// Lane geometry, restated from the spec: [slots, lane line, along-lane axis, direction, entry coordinate].
const LANES = [
  { first: 0, axis: 'x', fixed: 18.5, dir: -1, entry: 46, road: 'front' as const },
  { first: 3, axis: 'x', fixed: 21.5, dir: 1, entry: -24, road: 'front' as const },
  { first: 6, axis: 'y', fixed: 25.5, dir: 1, entry: -24, road: 'side' as const },
  { first: 9, axis: 'y', fixed: 28.5, dir: -1, entry: 46, road: 'side' as const },
];
function laneS(c: Mover, lane: typeof LANES[number]): number {
  const along = lane.axis === 'x' ? c.x : c.y;
  return (along - lane.entry) * lane.dir;
}
function inCrossroads(c: Mover): boolean {
  const half = CAR_SIZES[carKindOf(c.slot)].l / 2;
  const hx = Math.abs(Math.sin(c.heading)) * half;
  const hy = Math.abs(Math.cos(c.heading)) * half;
  return c.x + hx > CROSSROADS.x + TOL && c.x - hx < CROSSROADS.x + CROSSROADS.w - TOL
    && c.y + hy > CROSSROADS.y + TOL && c.y - hy < CROSSROADS.y + CROSSROADS.h - TOL;
}
const phase = (t: number): number => mod(t, 8);

describe('street layout', () => {
  test('constants match the spec', () => {
    expect(GROUND).toEqual({ x: -24, y: -24, w: 70, h: 70 });
    expect(FRONT_ROAD).toEqual({ x: -24, y: 17, w: 70, h: 6 });
    expect(SIDE_ROAD).toEqual({ x: 24, y: -24, w: 6, h: 70 });
    expect(CROSSROADS).toEqual({ x: 24, y: 17, w: 6, h: 6 });
    expect(PAVEMENTS).toHaveLength(8);
    expect(STREET_FRAME).toEqual({ x: 0, y: 0, w: 30, h: 23 });
    expect(SHADOW_BOX).toEqual({ w: 32, d: 25 });
    expect(LANE_LOOP).toBe(72);
    expect(CAR_GAP).toBe(24);
    expect(PERSON_GAP_S).toBe(10);
    expect(FADE_TILES).toBe(2);
  });
});

describe('cars', () => {
  test('cars from the two roads are never in the crossroads together', () => {
    samples((t) => {
      const cars = carsAt(t);
      const front = cars.slice(0, 6).some(inCrossroads);
      const side = cars.slice(6).some(inCrossroads);
      expect(front && side).toBe(false);
    });
  });

  test("a car is in the crossroads only during its road's turn", () => {
    samples((t) => {
      const cars = carsAt(t);
      const p = phase(t);
      cars.forEach((c, i) => {
        if (!inCrossroads(c)) return;
        if (i < 6) expect(p > 0 && p < 4).toBe(true);
        else expect(p > 4 && p < 8).toBe(true);
      });
    });
  });

  test("every shown car is on its lane line, moving its lane's way at 3 tiles/s", () => {
    for (const t0 of STARTS) {
      let prev = carsAt(t0);
      for (let i = 1; i <= 72 / DT; i++) {
        const cur = carsAt(t0 + i * DT);
        LANES.forEach((lane) => {
          for (let k = 0; k < 3; k++) {
            const a = prev[lane.first + k], b = cur[lane.first + k];
            const fixed = lane.axis === 'x' ? b.y : b.x;
            expect(Math.abs(fixed - lane.fixed)).toBeLessThan(TOL);
            const sa = laneS(a, lane), sb = laneS(b, lane);
            if (sb > sa) expect(sb - sa).toBeCloseTo(CAR_SPEED * DT, 5);
            // heading points along the lane
            const want = [-Math.PI / 2, Math.PI / 2, 0, Math.PI][LANES.indexOf(lane)];
            expect(Math.abs(Math.sin(b.heading - want))).toBeLessThan(1e-9);
            expect(Math.cos(b.heading - want)).toBeCloseTo(1, 9);
          }
        });
        prev = cur;
      }
    }
  });

  test('cars in a lane stay 24 tiles apart', () => {
    samples((t) => {
      const cars = carsAt(t);
      LANES.forEach((lane) => {
        for (let k = 0; k < 3; k++) {
          const a = laneS(cars[lane.first + k], lane);
          const b = laneS(cars[lane.first + (k + 1) % 3], lane);
          expect(Math.abs(mod(b - a, LANE_LOOP) - CAR_GAP)).toBeLessThan(1e-5);
        }
      });
    });
  });

  test('no car ever stops', () => {
    for (const t0 of STARTS) {
      let prev = carsAt(t0);
      for (let i = 1; i <= 72 / DT; i++) {
        const cur = carsAt(t0 + i * DT);
        LANES.forEach((lane) => {
          for (let k = 0; k < 3; k++) {
            const d = mod(laneS(cur[lane.first + k], lane) - laneS(prev[lane.first + k], lane), LANE_LOOP);
            expect(Math.abs(d - CAR_SPEED * DT)).toBeLessThan(1e-5);
          }
        });
        prev = cur;
      }
    }
  });

  test('cars and people fade at their loop\'s ends and at their road\'s ends on the island, and are solid between', () => {
    samples((t) => {
      carsAt(t).forEach((c, i) => {
        const lane = LANES[Math.floor(i / 3)];
        const s = mod(laneS(c, lane), LANE_LOOP);
        const loop = s >= 70 ? 0 : Math.min(1, Math.min(s, 70 - s) / 2);
        // The car's own span: the road's span along both lane edges, less half the car at each end.
        const { l, w } = CAR_SIZES[carKindOf(c.slot)];
        const fixed = lane.fixed, ax = lane.axis as 'x' | 'y';
        const e1 = roadSpan(ax, fixed - w / 2), e2 = roadSpan(ax, fixed + w / 2);
        const span: [number, number] = [Math.max(e1[0], e2[0]) + l / 2, Math.min(e1[1], e2[1]) - l / 2];
        const a = lane.axis === 'x' ? c.x : c.y;
        expect(c.opacity).toBeCloseTo(loop * spanFade(a, span), 9);
        if (a <= span[0] || a >= span[1]) expect(c.opacity).toBe(0);
        if (loop === 1 && a >= span[0] + 2 && a <= span[1] - 2) expect(c.opacity).toBe(1);
      });
      peopleAt(t).forEach((p, i) => {
        const L = PERSON_ROUTES[Math.floor(i / 4)].length;
        const d = personDistance(i, t);
        if (d > L) expect(p.opacity).toBe(0);
        const horizontal = Math.abs(Math.cos(p.heading)) < 1e-9;
        const a = horizontal ? p.x : p.y;
        const span = horizontal ? roadSpan('x', p.y) : roadSpan('y', p.x);
        if (a <= span[0] || a >= span[1]) expect(p.opacity).toBe(0);
      });
    });
  });

  test('a shown car is wholly on the island: all four corners of its footprint', () => {
    samples((t) => {
      for (const c of carsAt(t)) {
        if (c.opacity <= 0) continue;
        const { l, w } = CAR_SIZES[carKindOf(c.slot)];
        const fx = Math.sin(c.heading), fy = Math.cos(c.heading); // forward, in tiles
        for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const x = c.x + fx * a * l / 2 - fy * b * w / 2, y = c.y + fy * a * l / 2 + fx * b * w / 2;
          expect(onIsland(x, y), `slot ${c.slot} t ${t.toFixed(2)} corner (${x.toFixed(2)}, ${y.toFixed(2)}) at ${c.opacity}`).toBe(true);
        }
      }
    });
  });

  test('nothing shown is off the island', () => {
    samples((t) => {
      for (const m of [...carsAt(t), ...peopleAt(t)]) if (m.opacity > 0) expect(onIsland(m.x, m.y), JSON.stringify(m)).toBe(true);
    });
  });
});

describe('people', () => {
  test('no person ever stands on a road', () => {
    samples((t) => {
      peopleAt(t).forEach((p) => {
        expect(inside(p.x, p.y, FRONT_ROAD)).toBe(false);
        expect(inside(p.x, p.y, SIDE_ROAD)).toBe(false);
        expect(PAVEMENTS.some((r) => inside(p.x, p.y, r, 1e-9) || (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h))).toBe(true);
      });
    });
  });

  test('people walking opposite ways on a route are on opposite sides of its middle', () => {
    samples((t) => {
      const people = peopleAt(t);
      PERSON_ROUTES.forEach((route, r) => {
        const side = [0, 0];
        for (let j = 0; j < 4; j++) {
          const p = people[r * 4 + j];
          if (p.opacity === 0) continue;
          const pts = route.points;
          // distance of p from the nearest middle line, signed relative to the route's forward direction
          let found: number | null = null;
          for (let i = 0; i + 1 < pts.length; i++) {
            const a = pts[i], b = pts[i + 1];
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
            const along = (p.x - a.x) * ux + (p.y - a.y) * uy;
            const off = -(p.x - a.x) * uy + (p.y - a.y) * ux;
            if (along > 0.5 && along < len - 0.5 && Math.abs(off) < 0.5) found = off;
          }
          if (found === null) continue; // near the corner
          expect(Math.abs(Math.abs(found) - 0.4)).toBeLessThan(1e-6);
          side[j % 2] = Math.sign(found);
        }
        if (side[0] !== 0 && side[1] !== 0) expect(side[0]).toBe(-side[1]);
      });
    });
  });

  test('no two people on a route share a character, and each slot keeps its model', () => {
    const first = peopleAt(0).map((p) => p.model);
    for (let r = 0; r < 4; r++) expect(new Set(first.slice(r * 4, r * 4 + 4)).size).toBe(4);
    first.forEach((m) => { expect(m).toBeGreaterThanOrEqual(0); expect(m).toBeLessThan(CHARACTERS.length); });
    samples((t) => { expect(peopleAt(t).map((p) => p.model)).toEqual(first); });
    const cars = carsAt(0).map((c) => c.model);
    cars.forEach((m) => expect(m).toBeLessThan(CAR_KINDS.length));
    for (let l = 0; l < 4; l++) expect(new Set(cars.slice(l * 3, l * 3 + 3)).size).toBe(3);
  });

  test('each route has exactly 2 people walking each way', () => {
    // even slots walk the route's listed way, odd slots the reverse: check by heading of the first segment
    PERSON_ROUTES.forEach((route, r) => {
      let fwd = 0, back = 0;
      for (let j = 0; j < 4; j++) {
        // find a time when this person is on the first segment, away from the ends
        let t = 0;
        while (true) {
          const d = personDistance(r * 4 + j, t);
          const seg1 = Math.hypot(route.points[1].x - route.points[0].x, route.points[1].y - route.points[0].y);
          if (d > 5 && d < Math.min(route.length, seg1) - 5) break;
          t += 1;
        }
        const h = peopleAt(t)[r * 4 + j].heading;
        const a = route.points[0], b = route.points[1];
        const want = Math.atan2(b.x - a.x, b.y - a.y);
        if (Math.abs(Math.sin(h - want)) < 1e-9 && Math.cos(h - want) > 0) fwd++; else back++;
      }
      expect([fwd, back]).toEqual([2, 2]);
    });
  });

  test('there are 12 cars and 16 people at every t', () => {
    samples((t) => {
      expect(carsAt(t)).toHaveLength(12);
      expect(peopleAt(t)).toHaveLength(16);
      expect(carsAt(t).map((c) => c.slot)).toEqual([...Array(12).keys()]);
      expect(peopleAt(t).map((c) => c.slot)).toEqual([...Array(16).keys()]);
    });
  });

  test('people keep their pace and hide for the gap after a route, and wherever their pavement is off the island', () => {
    for (let r = 0; r < 4; r++) {
      const L = PERSON_ROUTES[r].length;
      for (let t = 0; t < 2 * (L + PERSON_GAP_S); t += 0.5) {
        const p = peopleAt(t)[r * 4];
        const d = personDistance(r * 4, t);
        const horizontal = Math.abs(Math.cos(p.heading)) < 1e-9;
        const a = horizontal ? p.x : p.y;
        const span = horizontal ? roadSpan('x', p.y) : roadSpan('y', p.x);
        expect(p.opacity === 0).toBe(d > L || d < 1e-9 || Math.abs(d - L) < 1e-9 || spanFade(a, span) === 0);
      }
    }
  });
});

describe('lights', () => {
  test('lights: front green [0,3) amber [3,4) red [4,8); side green [4,7) amber [7,8) red [0,4)', () => {
    const front = ['green', 'green', 'green', 'amber', 'red', 'red', 'red', 'red'];
    const side = ['red', 'red', 'red', 'red', 'green', 'green', 'green', 'amber'];
    for (let s = 0; s < 8; s++) {
      for (const base of [0, 8, 1e6 - (1e6 % 8)]) {
        expect(lightAt('front', base + s + 0.5)).toBe(front[s]);
        expect(lightAt('side', base + s + 0.5)).toBe(side[s]);
      }
    }
    expect(lightAt('front', 0)).toBe('green');
    expect(lightAt('front', 3)).toBe('amber');
    expect(lightAt('front', 4)).toBe('red');
    expect(lightAt('side', 4)).toBe('green');
    expect(lightAt('side', 7)).toBe('amber');
    expect(lightAt('side', 8)).toBe('red');
  });
});

describe('props', () => {
  const lobby: TileRect = { x: 10, y: 15, w: 3, h: 2 };
  const nonLights = () => streetProps().filter((p) => p.kind !== 'trafficLight');

  test('no prop stands on a road, in the lobby doorway, or within 2 tiles of the crossroads (traffic lights excepted)', () => {
    const props = nonLights();
    expect(props).toHaveLength(7);
    for (const p of props) {
      expect(inside(p.x, p.y, FRONT_ROAD)).toBe(false);
      expect(inside(p.x, p.y, SIDE_ROAD)).toBe(false);
      expect(p.x >= lobby.x && p.x <= lobby.x + lobby.w && p.y >= lobby.y && p.y <= lobby.y + lobby.h).toBe(false);
      expect(dist(p.x, p.y, CROSSROADS)).toBeGreaterThanOrEqual(2);
      expect(inside(p.x, p.y, TOWER)).toBe(false);
    }
    const lights = streetProps().filter((p) => p.kind === 'trafficLight').map((p) => [p.x, p.y]);
    expect(lights).toEqual(expect.arrayContaining([[23.5, 16.5], [30.5, 16.5], [23.5, 23.5], [30.5, 23.5]]));
    expect(lights).toHaveLength(4);
    expect(props.filter((p) => p.kind === 'lamp').length).toBeGreaterThan(5);
  });
});

const BASE = JSON.parse(readFileSync(new URL('../../art/blender/dimensions.json', import.meta.url), 'utf8')).base as
  { x: number; y: number; w: number; h: number; r: number };

/** The base's rounded rectangle, pulled in by `margin` (the corner radius is respected). */
function insideBase(p: { x: number; y: number }, margin: number): boolean {
  const x0 = BASE.x + margin, y0 = BASE.y + margin, x1 = BASE.x + BASE.w - margin, y1 = BASE.y + BASE.h - margin;
  if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) return false;
  const r = Math.max(BASE.r - margin, 0);
  const cx = Math.min(Math.max(p.x, x0 + r), x1 - r), cy = Math.min(Math.max(p.y, y0 + r), y1 - r);
  return Math.hypot(p.x - cx, p.y - cy) <= r + 1e-9;
}
const distToRect = (p: { x: number; y: number }, r: TileRect): number => dist(p.x, p.y, r);
function minDistToRoutes(p: { x: number; y: number }): number {
  let best = Infinity;
  for (const route of PERSON_ROUTES) {
    for (let i = 0; i + 1 < route.points.length; i++) {
      const a = route.points[i], b = route.points[i + 1];
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
      best = Math.min(best, Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y))));
    }
  }
  return best;
}

describe('look props', () => {
  const props = lookProps();
  const LAND = ['bench', 'flowerBedRound', 'flowerBedLong', 'hedge', 'rockA', 'rockB'];
  const land = props.filter((p) => LAND.includes(p.kind));
  const group = (p: LookProp): string => (p.kind === 'rockA' || p.kind === 'rockB' ? 'rock' : p.kind);

  test('the table is complete', () => {
    const count = (k: string): number => props.filter((p) => p.kind === k).length;
    expect([count('bench'), count('flowerBedRound'), count('flowerBedLong'), count('hedge'), count('rockA'), count('rockB'),
      count('bollard'), count('crossing')]).toEqual([0, 2, 0, 4, 0, 0, 12, 4]);
  });

  test('land props keep 2+ tiles from roads and pavements, 1.5+ from trees, and out of the tower', () => {
    for (const p of land) {
      expect(Math.min(...[FRONT_ROAD, SIDE_ROAD, ...PAVEMENTS].map((r) => distToRect(p, r))), JSON.stringify(p)).toBeGreaterThanOrEqual(2);
      expect(Math.min(...treeSpots().map((t) => Math.hypot(p.x - t.x, p.y - t.y))), JSON.stringify(p)).toBeGreaterThanOrEqual(1.5);
      expect(p.x >= -1 && p.x <= 23 && p.y >= -1 && p.y <= 16, JSON.stringify(p)).toBe(false);
      expect(onLand(p.x, p.y, 1), JSON.stringify(p)).toBe(true);
    }
  });

  test('land props of different groups keep 1.5 apart', () => {
    for (const a of land) for (const b of land) {
      if (group(a) === group(b)) continue;
      expect(Math.hypot(a.x - b.x, a.y - b.y), `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBeGreaterThanOrEqual(1.5);
    }
  });

  test('bollards stand on a pavement, clear of the doorway, routes and other street furniture', () => {
    for (const b of props.filter((p) => p.kind === 'bollard')) {
      expect(PAVEMENTS.some((r) => distToRect(b, r) === 0), JSON.stringify(b)).toBe(true);
      expect(b.y > 15 && b.y < 17 && b.x >= 10 && b.x <= 13, JSON.stringify(b)).toBe(false);
      expect(minDistToRoutes(b), JSON.stringify(b)).toBeGreaterThanOrEqual(0.8);
      expect(Math.min(...streetProps().map((s) => Math.hypot(b.x - s.x, b.y - s.y))), JSON.stringify(b)).toBeGreaterThanOrEqual(0.8);
    }
  });

  test('crossings lie on road just outside the crossroads, one per arm', () => {
    const crossings = props.filter((p) => p.kind === 'crossing');
    expect(crossings).toHaveLength(4);
    for (const c of crossings) {
      expect(inside(c.x, c.y, FRONT_ROAD) || inside(c.x, c.y, SIDE_ROAD), JSON.stringify(c)).toBe(true);
      expect(inside(c.x, c.y, CROSSROADS), JSON.stringify(c)).toBe(false);
    }
    // each crossing sits on a different arm (north, south, west, east of the crossroads' centre)
    expect(new Set(crossings.map((c) => `${Math.sign(c.x - 27)}${Math.sign(c.y - 20)}`)).size).toBe(4);
  });
});

describe('street time', () => {
  test('streetTime is frozen at FROZEN_T under reduced motion and follows the clock otherwise', () => {
    expect(FROZEN_T).toBe(2);
    expect(streetTime(123456, true)).toBe(FROZEN_T);
    expect(streetTime(0, true)).toBe(FROZEN_T);
    expect(streetTime(1500, false)).toBe(1.5);
  });
});

describe('tree spots', () => {
  const spots = treeSpots();
  const avenue = spots.filter((s) => s.avenue), groves = spots.filter((s) => !s.avenue);
  const crownR = (s: TreeSpot) => (TREE_SPECIES[s.species].crown / 2) * s.scale;
  const posts = [...streetProps(), ...lookProps().filter((p) => p.kind === 'bollard')];
  test('the island keeps 11 avenue plane trees and the board\'s 10 lawn trees', () => {
    expect(avenue).toHaveLength(11); expect(avenue.every((s) => s.species === 'plane')).toBe(true);
    expect(groves.map((s) => [s.species, s.x, s.y])).toEqual(LAWN_TREES.map((l) => [l.species, l.x, l.y]));
    expect(new Set(groves.map((s) => s.species))).toEqual(new Set(['oak', 'birch', 'pine', 'maple']));
    for (const s of spots) expect(onLand(s.x, s.y, 1), JSON.stringify(s)).toBe(true);
  });
  test('avenue trees stand on their kerb lines, 3 along from the lamps, clear of the doorway, crossroads and posts', () => {
    // The trees' kerb lines run AVENUE_IN in from each road's two edges: y 16.9 and 23.1 by the front road, x 23.9 and
    // 30.1 by the side road. The lamps' lines are 0.3 in from the road.
    const frontLines = [FRONT_ROAD.y - AVENUE_IN, FRONT_ROAD.y + FRONT_ROAD.h + AVENUE_IN];
    const sideLines = [SIDE_ROAD.x - AVENUE_IN, SIDE_ROAD.x + SIDE_ROAD.w + AVENUE_IN];
    expect([...frontLines, ...sideLines].map((l) => +l.toFixed(9))).toEqual([16.9, 23.1, 23.9, 30.1]);
    const lamps = streetProps().filter((p) => p.kind === 'lamp');
    // The one spot moved along its kerb: x 6 is too near the lobby's bollard at (6, 16.85), so that tree stands at 5.2.
    const shifted = (s: TreeSpot): boolean => Math.abs(s.x - 5.2) < 1e-9 && Math.abs(s.y - frontLines[0]) < 1e-9;
    expect(avenue.filter(shifted)).toHaveLength(1);
    for (const s of avenue) {
      const msg = JSON.stringify(s);
      const byFront = frontLines.some((l) => Math.abs(s.y - l) < 1e-9);
      const bySide = sideLines.some((l) => Math.abs(s.x - l) < 1e-9);
      expect(byFront !== bySide, msg).toBe(true); // on exactly one kerb line
      const near = lamps.reduce((a, b) => (Math.hypot(b.x - s.x, b.y - s.y) < Math.hypot(a.x - s.x, a.y - s.y) ? b : a));
      if (shifted(s)) {
        expect(Math.hypot(near.x - s.x, near.y - s.y), msg).toBeGreaterThanOrEqual(1.5);
      } else {
        // 3 along the kerb from its nearest lamp, and 0.3 - AVENUE_IN nearer the road than the lamp's line
        expect(Math.abs(byFront ? near.x - s.x : near.y - s.y), msg).toBeCloseTo(3, 9);
        expect(Math.abs(byFront ? near.y - s.y : near.x - s.x), msg).toBeCloseTo(0.3 - AVENUE_IN, 9);
      }
      expect(dist(s.x, s.y, CROSSROADS)).toBeGreaterThanOrEqual(2);
      expect(s.x >= 9 && s.x <= 14 && s.y > 15 && s.y < 17).toBe(false);
      expect(Math.min(...posts.map((p) => Math.hypot(p.x - s.x, p.y - s.y)))).toBeGreaterThanOrEqual(0.8);
    }
    expect(lamps).toHaveLength(7); // the lamps that stay on the island don't move
  });
  test('people pass 0.45 or more from every avenue trunk', () => {
    // A figure's head reaches 0.3 to its side, and a plane trunk is up to about 0.15 round at head height. Every route
    // takes at most 97 s to come round, so 100 s sees each person pass each tree on their way.
    let least = Infinity;
    for (let t = 0; t <= 100; t += DT) {
      for (const p of peopleAt(t)) if (p.opacity > 0) for (const s of avenue) least = Math.min(least, Math.hypot(p.x - s.x, p.y - s.y));
    }
    expect(least).toBeGreaterThanOrEqual(0.45);
  });
  test('lawn trunks keep clear of the roads, props and each other', () => {
    const land = lookProps().filter((p) => ['bench', 'flowerBedRound', 'flowerBedLong', 'hedge', 'rockA', 'rockB'].includes(p.kind));
    for (const s of groves) {
      const msg = JSON.stringify(s);
      for (const r of [FRONT_ROAD, SIDE_ROAD, ...PAVEMENTS]) expect(dist(s.x, s.y, r), msg).toBeGreaterThanOrEqual(1);
      for (const p of land) expect(Math.hypot(p.x - s.x, p.y - s.y), msg).toBeGreaterThanOrEqual(1.5);
      for (const o of spots) if (o !== s) expect(Math.hypot(o.x - s.x, o.y - s.y), msg).toBeGreaterThanOrEqual(1.4);
    }
  });
  test('no crown reaches the tower, the lobby canopy or the doorway', () => {
    for (const s of spots) {
      expect(dist(s.x, s.y, TOWER)).toBeGreaterThanOrEqual(crownR(s) + 0.05);
      expect(dist(s.x, s.y, { x: 9.7, y: 15, w: 3.6, h: 1.2 })).toBeGreaterThanOrEqual(crownR(s)); // canopy (Review Focus 4)
    }
  });
  test('yaw and scale are fixed and within range', () => {
    // Pinned: the first avenue tree, the first lawn tree and the last. A change to the seeds, the draw order or the
    // placement rules moves them.
    const pinned: [number, Pick<TreeSpot, 'species' | 'x' | 'y' | 'yaw' | 'scale'>][] = [
      [0, { species: 'plane', x: 0, y: 16.9, yaw: 0.017189043124, scale: 1.025414788118 }],
      [11, { species: 'maple', x: -2.7, y: 5.2, yaw: 3.827501360121, scale: 0.961399807781 }],
      [20, { species: 'birch', x: 14.8, y: 27.6, yaw: 1.238644934510, scale: 1.087417741166 }],
    ];
    for (const [i, want] of pinned) {
      const s = spots[i];
      expect(s.species, `spot ${i}`).toBe(want.species);
      for (const k of ['x', 'y', 'yaw', 'scale'] as const) expect(s[k], `spot ${i} ${k}`).toBeCloseTo(want[k], 9);
    }
    for (const s of spots) { expect(s.scale).toBeGreaterThanOrEqual(0.9); expect(s.scale).toBeLessThanOrEqual(1.1); expect(s.yaw).toBeGreaterThanOrEqual(0); expect(s.yaw).toBeLessThan(2 * Math.PI); }
  });
});

describe('paint and wheels', () => {
  test('the taxi is yellow, the van white, a lane\'s three cars differ, and a model\'s two cars differ', () => {
    for (let s = 0; s < 12; s++) {
      if (carKindOf(s) === 'taxi') expect(carPaint(s)).toBe(PAINT.taxiYellow);
      if (carKindOf(s) === 'van') expect(carPaint(s)).toBe(PAINT.white);
    }
    for (let l = 0; l < 4; l++) expect(new Set([0, 1, 2].map((k) => carPaint(l * 3 + k))).size).toBe(3);
    for (let s = 0; s < 6; s++) if (!['taxi', 'van'].includes(carKindOf(s))) expect(carPaint(s)).not.toBe(carPaint(s + 6));
    expect(new Set(Array.from({ length: 12 }, (_, s) => carPaint(s)))).toEqual(new Set(Object.values(PAINT)));
  });
  test('wheels turn by distance over radius', () => {
    expect(wheelTurn(0, WHEEL_R)).toBe(0);
    expect(wheelTurn(Math.PI * WHEEL_R, WHEEL_R)).toBeCloseTo(Math.PI, 9);
    expect(wheelTurn(2 * Math.PI * WHEEL_R + 0.1, WHEEL_R)).toBeCloseTo(0.1 / WHEEL_R, 9);
  });
  test('over a whole loop, travelled stays in the lane and the wheels stay in range (Review Focus 3)', () => {
    for (let t = 0; t <= LANE_LOOP / CAR_SPEED + 1; t += 0.05) for (const c of carsAt(t)) {
      expect(c.travelled).toBeGreaterThanOrEqual(0); expect(c.travelled).toBeLessThan(LANE_LOOP);
      const a = wheelTurn(c.travelled, WHEEL_R); expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(2 * Math.PI);
    }
  });
});
