import { describe, expect, test } from 'vitest';
import {
  CAR_GAP, CAR_LEN, CAR_SPEED, CROSSROADS, FADE_TILES, FRONT_ROAD, FROZEN_T, GROUND, LANE_LOOP, PAVEMENTS,
  PERSON_GAP_S, PERSON_ROUTES, personDistance, SHADOW_BOX, SIDE_ROAD, STREET_FRAME, TREE_CLUSTERS, carsAt, lightAt, peopleAt,
  streetProps, streetTime, type Mover,
} from '../src/office/street';
import { CAR_MODELS, CHARACTERS } from '../src/office/art';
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
  const hx = Math.abs(Math.sin(c.heading)) * CAR_LEN / 2;
  const hy = Math.abs(Math.cos(c.heading)) * CAR_LEN / 2;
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

  test('cars and people are fully opaque more than 2 tiles inside the ground, fading only at the ends', () => {
    samples((t) => {
      carsAt(t).forEach((c, i) => {
        const lane = LANES[Math.floor(i / 3)];
        const s = mod(laneS(c, lane), LANE_LOOP);
        if (s >= 70) expect(c.opacity).toBe(0);
        else if (s > 2 && s < 68) expect(c.opacity).toBe(1);
        else expect(c.opacity).toBeCloseTo(Math.min(s, 70 - s) / 2, 5);
      });
      peopleAt(t).forEach((p, i) => {
        const L = PERSON_ROUTES[Math.floor(i / 4)].length;
        const d = personDistance(i, t);
        if (d > L) expect(p.opacity).toBe(0);
        else if (d > 2 + 1e-6 && d < L - 2 - 1e-6) expect(p.opacity).toBe(1);
        else expect(p.opacity).toBeCloseTo(Math.min(d, L - d) / 2, 5);
      });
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
    cars.forEach((m) => expect(m).toBeLessThan(CAR_MODELS.length));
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

  test('people keep their pace and hide for the gap after a route', () => {
    for (let r = 0; r < 4; r++) {
      const L = PERSON_ROUTES[r].length;
      let hidden = 0, n = 0;
      for (let t = 0; t < 2 * (L + PERSON_GAP_S); t += 0.5) {
        const p = peopleAt(t)[r * 4];
        n++;
        if (p.opacity === 0) hidden++;
      }
      expect(Math.abs(hidden / n - PERSON_GAP_S / (L + PERSON_GAP_S))).toBeLessThan(0.03);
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
    expect(props.length).toBeGreaterThan(20);
    for (const p of props) {
      expect(inside(p.x, p.y, FRONT_ROAD)).toBe(false);
      expect(inside(p.x, p.y, SIDE_ROAD)).toBe(false);
      expect(p.x >= lobby.x && p.x <= lobby.x + lobby.w && p.y >= lobby.y && p.y <= lobby.y + lobby.h).toBe(false);
      expect(dist(p.x, p.y, CROSSROADS)).toBeGreaterThanOrEqual(2);
      expect(inside(p.x, p.y, TOWER)).toBe(false);
      if (p.kind === 'tree') expect(p.variant).toBeLessThan(3);
    }
    const lights = streetProps().filter((p) => p.kind === 'trafficLight').map((p) => [p.x, p.y]);
    expect(lights).toEqual(expect.arrayContaining([[23.5, 16.5], [30.5, 16.5], [23.5, 23.5], [30.5, 23.5]]));
    expect(lights).toHaveLength(4);
    expect(props.filter((p) => p.kind === 'lamp').length).toBeGreaterThan(5);
  });

  test('tree clusters stay 2 tiles clear of roads and pavements and outside the tower', () => {
    expect(TREE_CLUSTERS.length).toBeGreaterThanOrEqual(10);
    for (const c of TREE_CLUSTERS) {
      for (const r of [FRONT_ROAD, SIDE_ROAD, ...PAVEMENTS]) expect(dist(c.x, c.y, r)).toBeGreaterThanOrEqual(2);
      expect(dist(c.x, c.y, TOWER)).toBeGreaterThan(0);
      expect(inside(c.x, c.y, GROUND)).toBe(true);
    }
    const all = streetProps();
    for (const c of TREE_CLUSTERS) expect(all.some((p) => p.kind === 'tree' && p.x === c.x && p.y === c.y)).toBe(true);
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
