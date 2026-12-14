import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  clipToRect, edgeDistance, inPolygon, ISLAND, ISLAND_BOUNDS, LAND, nearestOnPolygon, onIsland, onLand, ROAD_BACK, roadSpan, type Pt,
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
