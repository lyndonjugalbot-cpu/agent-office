import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BOATS, clipToRect, cloudFade, fallPath, CLOUDS, CLOUD_SPAN, edgeDistance, inPolygon, ISLAND, ISLAND_BOUNDS, ISLETS, LAND, nearestOnPolygon, onIsland, onLand, ROAD_BACK,
  roadSpan, WATERFALL, WATERFALLS, type Pt,
} from '../src/office/island';

const area = (p: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q.x * r.y - r.x * q.y; }
  return Math.abs(a) / 2;
};
const cross = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const segmentsCross = (a: Pt, b: Pt, c: Pt, d: Pt): boolean =>
  cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;

describe('the island data', () => {
  it('matches the spec data file', () => {
    const j = JSON.parse(readFileSync(new URL('../../docs/superpowers/specs/2026-12-14-island-5/island-5-outline.json', import.meta.url), 'utf8'));
    expect(ISLAND.map((p) => [p.x, p.y])).toEqual(j.island);
    expect(LAND.map((p) => [p.x, p.y])).toEqual(j.land);
    expect(ISLAND).toHaveLength(56);
    expect(LAND).toHaveLength(157);
  });

  it('has the outline\'s bounds', () => {
    expect(ISLAND_BOUNDS.x).toBeCloseTo(-16.4, 6);
    expect(ISLAND_BOUNDS.y).toBeCloseTo(-17.4, 6);
    expect(ISLAND_BOUNDS.w).toBeCloseTo(53.4, 6);
    expect(ISLAND_BOUNDS.h).toBeCloseTo(47.8, 6);
  });

  it('the outline is simple: no two non-adjacent edges cross', () => {
    const n = ISLAND.length;
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      expect(segmentsCross(ISLAND[i], ISLAND[(i + 1) % n], ISLAND[j], ISLAND[(j + 1) % n])).toBe(false);
    }
  });

  it('the outline holds the tower, its plaza, the crossroads and the four traffic lights', () => {
    for (const [x, y] of [[0, 0], [22, 0], [0, 17], [22, 17], [24, 17], [30, 23], [23.5, 16.5], [30.5, 16.5], [23.5, 23.5], [30.5, 23.5]])
      expect(onIsland(x, y, 1)).toBe(true);
  });

  it('the sea lies west and north of the tower, and the land holds it', () => {
    expect(onLand(11, 7)).toBe(true);
    expect(onLand(-12, 7)).toBe(false);
    expect(onLand(11, -12)).toBe(false);
    expect(onIsland(-12, 7)).toBe(true);
    expect(onIsland(11, -12)).toBe(true);
  });
});

describe('roadSpan', () => {
  it('runs the front road from its back end to the rim', () => {
    const [lo, hi] = roadSpan('x', 20);
    expect(lo).toBe(ROAD_BACK.front);
    expect(lo).toBe(-3);
    expect(hi).toBeGreaterThan(33);
    expect(hi).toBeLessThan(37.1);
    expect(onIsland(hi - 0.01, 20)).toBe(true);
    expect(onIsland(hi + 0.01, 20)).toBe(false);
  });

  it('runs the side road from its back end to the rim', () => {
    const [lo, hi] = roadSpan('y', 27);
    expect(lo).toBe(ROAD_BACK.side);
    expect(lo).toBe(-4);
    expect(hi).toBeGreaterThan(26);
    expect(hi).toBeLessThan(30.5);
    expect(onIsland(27, hi - 0.01)).toBe(true);
    expect(onIsland(27, hi + 0.01)).toBe(false);
  });
});

describe('geometry helpers', () => {
  it('inPolygon and edgeDistance agree on a square', () => {
    const sq: Pt[] = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(inPolygon(sq, 1, 1)).toBe(true);
    expect(inPolygon(sq, 5, 1)).toBe(false);
    expect(edgeDistance(sq, 1, 2)).toBeCloseTo(1, 9);
    expect(edgeDistance(sq, 6, 2)).toBeCloseTo(2, 9);
  });

  it('nearestOnPolygon is on an edge and closer than any sampled edge point', () => {
    for (const [x, y] of [[-16, -17], [40, 30], [-20, 30], [37, -17], [10, -25]]) {
      const p = nearestOnPolygon(ISLAND, x, y);
      expect(edgeDistance(ISLAND, p.x, p.y)).toBeLessThan(1e-9);
      const d = Math.hypot(p.x - x, p.y - y);
      for (let i = 0; i < ISLAND.length; i++) {
        const a = ISLAND[i], b = ISLAND[(i + 1) % ISLAND.length];
        for (let k = 0; k <= 20; k++) {
          const t = k / 20;
          expect(d).toBeLessThanOrEqual(Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - y) + 1e-9);
        }
      }
    }
  });

  it('clipToRect keeps a rect inside the island whole, drops one outside, and cuts one across the rim', () => {
    const inner = { x: 0, y: 0, w: 10, h: 10 };
    expect(area(clipToRect(ISLAND, inner))).toBeCloseTo(100, 6);
    expect(clipToRect(ISLAND, { x: 60, y: 60, w: 5, h: 5 })).toEqual([]);
    const across = { x: 30, y: 17, w: 20, h: 6 };
    const cut = clipToRect(ISLAND, across);
    expect(area(cut)).toBeGreaterThan(20);
    expect(area(cut)).toBeLessThan(120);
    for (const p of cut) {
      expect(p.x).toBeGreaterThanOrEqual(30 - 1e-9);
      expect(p.x).toBeLessThanOrEqual(50 + 1e-9);
      expect(onIsland(p.x, p.y) || edgeDistance(ISLAND, p.x, p.y) < 1e-6).toBe(true);
    }
  });
});

describe('around the island (spec sections 3 to 5)', () => {
  it('four islets, each clear of the main island\'s outline, at the spec\'s heights', () => {
    expect(ISLETS.map((i) => [i.x, i.y, i.h, i.r])).toEqual([[-24, 21, 4, 5], [-4, 36, -14, 7.5], [32, 30, -22, 4.5], [41.5, 7, -12, 6.5]]);
    for (const i of ISLETS) {
      expect(inPolygon(ISLAND, i.x, i.y)).toBe(false);
      // An islet well below the island (10 or more down) may tuck closer in plan: the rock tapers away above it.
      expect(edgeDistance(ISLAND, i.x, i.y)).toBeGreaterThan(i.h <= -10 ? i.r * 0.6 : i.r);
      expect(i.period).toBeGreaterThanOrEqual(8); expect(i.period).toBeLessThanOrEqual(11);
    }
    expect(new Set(ISLETS.map((i) => i.phase)).size).toBe(4); // each out of step
  });

  it('the islets carry their trees, and the right one the lighthouse alone (no tree beside it), all well inside their tops', () => {
    const kinds = ISLETS.map((i) => i.trees.map((t) => t.species).sort().join(','));
    expect(kinds).toEqual(['oak,pine', 'oak,pine,pine,pine,pine', 'oak', '']);
    expect(ISLETS.map((i) => !!i.lighthouse)).toEqual([false, false, false, true]);
    for (const i of ISLETS) for (const p of [...i.trees, ...(i.lighthouse ? [i.lighthouse] : [])])
      expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(i.r * 0.6);
  });

  it('a waterfall pours from each sea corner, at the rim, facing out', () => {
    expect(WATERFALLS).toHaveLength(2);
    for (const w of WATERFALLS) {
      expect(edgeDistance(ISLAND, w.x, w.y)).toBeLessThan(1e-6);
      expect(inPolygon(ISLAND, w.x - w.nx * 0.5, w.y - w.ny * 0.5)).toBe(true); // in from the lip is the island…
      expect(inPolygon(LAND, w.x - w.nx * 0.5, w.y - w.ny * 0.5)).toBe(false); // …and its sea
      expect(Math.hypot(w.nx, w.ny)).toBeCloseTo(1, 9);
    }
    expect(WATERFALL).toEqual({ width: 2.6, drop: 22 }); // wide enough to read as a sheet at the building view's zoom
  });

  it('the two sailboats float on the sea, a tile clear of the beach and the rim', () => {
    expect(BOATS).toHaveLength(2);
    for (const b of BOATS) {
      expect(onIsland(b.x, b.y, 1), JSON.stringify(b)).toBe(true);
      expect(inPolygon(LAND, b.x, b.y)).toBe(false);
      expect(edgeDistance(LAND, b.x, b.y)).toBeGreaterThanOrEqual(1);
    }
  });

  it('one cloud cluster high behind the tower and three below the islands', () => {
    expect(CLOUDS).toHaveLength(4);
    expect(CLOUDS.filter((c) => c.h > 10)).toHaveLength(1);
    expect(CLOUDS.filter((c) => c.h < -20)).toHaveLength(3);
    for (const c of CLOUDS) { expect(c.puffs.length).toBeGreaterThanOrEqual(3); expect(c.alpha).toBeGreaterThanOrEqual(0.35); expect(c.alpha).toBeLessThanOrEqual(0.4); }
  });
});

describe('cloud fades', () => {
  // The camera looks along `forward` on the ground (unit): at turn 0 that is toward -x, -y... any unit vector will do.
  const fwd = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
  const c = { x: ISLAND_BOUNDS.x + ISLAND_BOUNDS.w / 2, y: ISLAND_BOUNDS.y + ISLAND_BOUNDS.h / 2 };
  it('a high cloud beyond the island from the camera shows in full', () => {
    expect(cloudFade(18, { x: c.x - 30, y: c.y - 30 }, fwd, 0)).toBe(1);
  });
  it('a high cloud nearer the camera than the island is hidden', () => {
    expect(cloudFade(18, { x: c.x + 10, y: c.y + 10 }, fwd, 0)).toBe(0);
    expect(cloudFade(18, { x: c.x, y: c.y }, fwd, 0)).toBe(0);
  });
  it('a low cloud is never hidden for being near the camera (it is under the rock)', () => {
    expect(cloudFade(-30, { x: c.x + 10, y: c.y + 10 }, fwd, 0)).toBe(1);
  });
  it('every cloud fades out at both ends of its drift instead of jumping', () => {
    expect(cloudFade(-30, c, fwd, CLOUD_SPAN / 2)).toBe(0);
    expect(cloudFade(-30, c, fwd, -CLOUD_SPAN / 2)).toBe(0);
    expect(cloudFade(-30, c, fwd, CLOUD_SPAN / 2 - 5)).toBeGreaterThan(0);
    expect(cloudFade(-30, c, fwd, CLOUD_SPAN / 2 - 5)).toBeLessThan(1);
    expect(cloudFade(-30, c, fwd, 0)).toBe(1);
  });
});

describe('the waterfall pours along the rim', () => {
  it('each fall\'s lip runs along the outline, centred on its anchor, as wide as the fall', () => {
    for (const w of WATERFALLS) {
      const lip = fallPath(w);
      expect(lip.length).toBeGreaterThanOrEqual(2);
      let len = 0;
      for (let i = 1; i < lip.length; i++) len += Math.hypot(lip[i].x - lip[i - 1].x, lip[i].y - lip[i - 1].y);
      expect(len).toBeCloseTo(WATERFALL.width, 1);
      for (const p of lip) expect(edgeDistance(ISLAND, p.x, p.y)).toBeLessThan(0.01); // on the rim, not hanging off it
      const mid = lip.reduce((a, p) => ({ x: a.x + p.x / lip.length, y: a.y + p.y / lip.length }), { x: 0, y: 0 });
      expect(Math.hypot(mid.x - w.x, mid.y - w.y)).toBeLessThan(WATERFALL.width / 2);
    }
  });
});
