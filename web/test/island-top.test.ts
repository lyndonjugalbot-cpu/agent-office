import { describe, expect, it } from 'vitest';
import { edgeDistance, inPolygon, ISLAND, LAND, onIsland, ROAD_BACK, roadSpan, type Pt } from '../src/office/island';
import { dashCentres, kerbPolys, roadPolys, SHORE_BANDS, shoreLines } from '../src/office/islandTop';
import { CROSSROADS, FRONT_ROAD, SIDE_ROAD } from '../src/office/street';

const area = (p: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q.x * r.y - r.x * q.y; }
  return Math.abs(a) / 2;
};
const onOrIn = (q: Pt): boolean => onIsland(q.x, q.y) || edgeDistance(ISLAND, q.x, q.y) < 1e-6;

describe('the island top', () => {
  it('road pieces lie inside the island and start at the back ends', () => {
    const roads = roadPolys();
    expect(roads.length).toBe(3);
    for (const p of roads) for (const q of p) expect(onOrIn(q), JSON.stringify(q)).toBe(true);
    const [front, north] = roads;
    expect(Math.min(...front.map((q) => q.x))).toBeCloseTo(ROAD_BACK.front, 6);
    expect(Math.min(...north.map((q) => q.y))).toBeCloseTo(ROAD_BACK.side, 6);
    // The rim runs at a slant across the road, so the road reaches at least as far as its centre line's rim.
    expect(Math.max(...front.map((q) => q.x))).toBeGreaterThanOrEqual(roadSpan('x', FRONT_ROAD.y + FRONT_ROAD.h / 2)[1] - 1e-9);
  });

  it('no road or kerb piece is degenerate', () => {
    for (const p of [...roadPolys(), ...kerbPolys()]) expect(area(p)).toBeGreaterThan(0.5);
  });

  it('kerb pieces lie inside the island and behind the roads\' back ends', () => {
    for (const p of kerbPolys()) for (const q of p) {
      expect(onOrIn(q), JSON.stringify(q)).toBe(true);
      expect(q.x >= ROAD_BACK.front - 1e-9 || q.y >= ROAD_BACK.side - 1e-9).toBe(true);
    }
  });

  it('every dash lies within its road span, half a gap clear of each end and of the crossroads', () => {
    const { front, side } = dashCentres();
    const fz = FRONT_ROAD.y + FRONT_ROAD.h / 2, sx = SIDE_ROAD.x + SIDE_ROAD.w / 2;
    const [flo, fhi] = roadSpan('x', fz), [slo, shi] = roadSpan('y', sx);
    expect(front.length).toBeGreaterThan(10);
    expect(side.length).toBeGreaterThan(10);
    for (const x of front) {
      expect(x - 0.5).toBeGreaterThanOrEqual(flo + 0.5 - 1e-9);
      expect(x + 0.5).toBeLessThanOrEqual(fhi - 0.5 + 1e-9);
      expect(x + 0.5 <= CROSSROADS.x - 0.5 + 1e-9 || x - 0.5 >= CROSSROADS.x + CROSSROADS.w + 0.5 - 1e-9).toBe(true);
    }
    for (const z of side) {
      expect(z - 0.5).toBeGreaterThanOrEqual(slo + 0.5 - 1e-9);
      expect(z + 0.5).toBeLessThanOrEqual(shi - 0.5 + 1e-9);
      expect(z + 0.5 <= CROSSROADS.y - 0.5 + 1e-9 || z - 0.5 >= CROSSROADS.y + CROSSROADS.h + 0.5 - 1e-9).toBe(true);
    }
  });

  it('the shore bands are widest first: 5.2, 3.4, 2.3, 1.9', () => {
    expect(SHORE_BANDS.map((b) => b.width)).toEqual([5.2, 3.4, 2.3, 1.9]);
    expect(SHORE_BANDS.map((b) => b.colour)).toEqual(['#8fe0dc', '#a8ece4', '#ffffff', '#c8b79a']);
  });

  it('the shore is drawn only where the shoreline is on the island, so the front stays grass to the rim', () => {
    const lines = shoreLines();
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l.length).toBeGreaterThanOrEqual(2);
      for (const q of l) expect(inPolygon(ISLAND, q.x, q.y), JSON.stringify(q)).toBe(true);
    }
    const drawn = lines.flat().length;
    const inside = LAND.filter((q) => inPolygon(ISLAND, q.x, q.y)).length;
    expect(drawn).toBe(inside);
  });
});
