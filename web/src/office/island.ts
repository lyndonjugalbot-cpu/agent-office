// The main island of Island 5 · Archipelago (spec 2026-12-14): its outline and its shoreline, in tiles, copied
// verbatim from docs/superpowers/specs/2026-12-14-island-5/island-5-outline.json, and the geometry the street and the
// drawing need. Pure: no three.js imports. Tile x is world x, tile y is world z.
import type { Pt, TileRect } from './tiles';

export type { Pt };

const toPts = (a: readonly (readonly [number, number])[]): readonly Pt[] => a.map(([x, y]) => ({ x, y }));

/** The island's rim: everything on the ground is drawn inside it. */
export const ISLAND: readonly Pt[] = toPts([
  [35.9, 6.2], [36.7, 8.8], [37, 11.5], [36.7, 14.3], [35.9, 17], [34.9, 21.1], [33.4, 24.2], [31.2, 26.3],
  [27.1, 27.5], [22.6, 27.9], [19.5, 28.1], [16.8, 28.4], [14.3, 29.1], [11.8, 29.8], [9.1, 30.3], [6.4, 30.4],
  [3.6, 30.3], [0.7, 30.1], [-2.3, 29.9], [-5.3, 29.2], [-8.1, 27.9], [-10.2, 25.9], [-11.8, 23.5], [-13.3, 20.1],
  [-14.7, 16.7], [-15.8, 14.2], [-16.4, 11.5], [-16.1, 8.8], [-15.3, 6.2], [-14.5, 3.8], [-13.9, 1.4], [-13.5, -1.1],
  [-13, -3.6], [-12, -6], [-10.6, -8.2], [-9, -10.4], [-7.3, -12.7], [-5.3, -14.9], [-2.9, -16.6], [0.1, -17.4],
  [3.2, -17.4], [6.3, -16.9], [9.1, -16.5], [11.9, -16.3], [14.7, -16.2], [17.5, -15.8], [20.1, -14.8],
  [22.6, -13.6], [25.8, -12.2], [29.9, -10.7], [32.1, -8.9], [33.6, -6.5], [34.2, -3.9], [34.4, -1.1], [34.5, 1.4],
  [35, 3.8],
]);

/** The shoreline: grass inside it, the beach and the sea between it and the rim. It runs past the rim at the front. */
export const LAND: readonly Pt[] = toPts([
  [-4.8, 64.4], [-5.4, 63.4], [-6.2, 62.4], [-6.9, 61.4], [-6.9, 60.4], [-6.3, 59.4], [-5.4, 58.4], [-4.9, 57.4],
  [-4.9, 56.4], [-5.2, 55.4], [-5.2, 54.4], [-4.8, 53.4], [-4, 52.4], [-3.5, 51.4], [-3.6, 50.4], [-4.4, 49.4],
  [-5.4, 48.4], [-5.9, 47.4], [-5.8, 46.4], [-5.5, 45.4], [-5.4, 44.4], [-5.8, 43.4], [-6.5, 42.4], [-6.8, 41.4],
  [-6.5, 40.4], [-5.6, 39.4], [-4.6, 38.4], [-4.1, 37.4], [-4.3, 36.4], [-4.7, 35.4], [-4.9, 34.4], [-4.5, 33.4],
  [-4, 32.4], [-3.8, 31.4], [-4.3, 30.4], [-5.3, 29.4], [-6.2, 28.4], [-6.6, 27.4], [-6.3, 26.4], [-5.8, 25.4],
  [-5.5, 24.4], [-5.8, 23.4], [-6.2, 22.1], [-6.3, 20.6], [-5.7, 19.1], [-4.7, 17.6], [-3.8, 16.4], [-3.6, 15.4],
  [-4, 14.4], [-4.7, 13.4], [-5, 12.4], [-4.8, 11.4], [-4.5, 10.4], [-4.5, 9.4], [-5.1, 8.4], [-6.1, 7.4],
  [-6.8, 6.4], [-6.9, 5.4], [-6.3, 4.4], [-5.6, 3.4], [-5.2, 2.4], [-5.3, 1.4], [-5.6, 0.4], [-5.5, -0.6],
  [-4.9, -1.6], [-4.6, -3.3], [-4.5, -4.1], [-4.2, -5], [-3.8, -5.7], [-3.3, -6.4], [-2.6, -6.9], [-1.8, -7.3],
  [-1, -7.6], [-0.2, -7.7], [0.2, -7.7], [1.2, -7.3], [2.2, -6.9], [3.2, -6.8], [4.2, -7.1], [5.2, -7.5],
  [6.2, -7.6], [7.2, -7.2], [8.2, -6.4], [9.2, -5.5], [10.2, -5], [11.2, -5], [12.2, -5.4], [13.2, -5.9],
  [14.2, -6.1], [15.2, -5.9], [16.2, -5.5], [17.2, -5.4], [18.2, -5.7], [19.2, -6.5], [20.2, -7.4], [21.2, -7.9],
  [22.2, -7.9], [23.2, -7.5], [24.3, -6.9], [26, -6.6], [27.7, -6.8], [29.3, -7.1], [30.6, -7.3], [31.6, -6.9],
  [32.6, -6.2], [33.6, -5.3], [34.6, -4.8], [35.6, -4.8], [36.6, -5.3], [37.6, -5.9], [38.6, -6.3], [39.6, -6.2],
  [40.6, -5.9], [41.6, -5.7], [42.6, -6], [43.6, -6.7], [44.6, -7.6], [45.6, -8.1], [46.6, -8.1], [47.6, -7.5],
  [48.6, -6.9], [49.6, -6.4], [50.6, -6.4], [51.6, -6.7], [52.6, -6.9], [53.6, -6.6], [54.6, -6], [55.6, -5.2],
  [56.6, -4.7], [57.6, -4.7], [58.6, -5.2], [59.6, -6], [60.6, -6.5], [61.6, -6.6], [62.6, -6.3], [63.6, -6.1],
  [64.6, -6.3], [65.6, -6.9], [66.6, -7.6], [67.6, -8.1], [68.6, -8.1], [69.6, -7.5], [70.6, -6.7], [71.6, -6.2],
  [72.6, -6], [73.6, -6.2], [74.6, -6.5], [75.6, -6.4], [76.6, -5.9], [77.6, -5.2], [78.6, -4.7], [79.6, -4.7],
  [80.6, -5.3], [81.6, -6.1], [82.6, -6.8], [83.6, -7], [84, 64.4],
]);

function boundsOf(p: readonly Pt[]): TileRect {
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
/** The outline's bounding box. */
export const ISLAND_BOUNDS: TileRect = boundsOf(ISLAND);

/** Even-odd rule. */
export function inPolygon(poly: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function nearestOnSegment(a: Pt, b: Pt, x: number, y: number): Pt {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / len2));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/** The point on the polygon's edges nearest (x, y). */
export function nearestOnPolygon(poly: readonly Pt[], x: number, y: number): Pt {
  let best: Pt = poly[0], bd = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = nearestOnSegment(poly[i], poly[(i + 1) % poly.length], x, y);
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** Distance from (x, y) to the polygon's nearest edge, inside or out. */
export function edgeDistance(poly: readonly Pt[], x: number, y: number): number {
  const p = nearestOnPolygon(poly, x, y);
  return Math.hypot(p.x - x, p.y - y);
}

/** Inside the island's rim, and at least `margin` tiles in from it. */
export const onIsland = (x: number, y: number, margin = 0): boolean =>
  inPolygon(ISLAND, x, y) && (margin <= 0 || edgeDistance(ISLAND, x, y) >= margin);

/** On the island's grass: inside the shoreline as well as `margin` in from the rim. */
export const onLand = (x: number, y: number, margin = 0): boolean => onIsland(x, y, margin) && inPolygon(LAND, x, y);

/** Where the roads stop at the back, with a kerb, short of the beach: the front road at x -3, the side road at y -4. */
export const ROAD_BACK = { front: -3, side: -4 } as const;
/** The crossroads' centre, which every road span holds. */
const CROSS_CENTRE: Pt = { x: 27, y: 20 };

/**
 * The stretch of the line `axis` = along, other = `fixed` that is on the island and holds the crossroads (x for the
 * front road's lines, y for the side road's), with its low end raised to the road's back end.
 */
export function roadSpan(axis: 'x' | 'y', fixed: number): [number, number] {
  const hits: number[] = [];
  for (let i = 0; i < ISLAND.length; i++) {
    const a = ISLAND[i], b = ISLAND[(i + 1) % ISLAND.length];
    const [ao, bo, aa, ba] = axis === 'x' ? [a.y, b.y, a.x, b.x] : [a.x, b.x, a.y, b.y];
    if ((ao > fixed) !== (bo > fixed)) hits.push(aa + ((fixed - ao) / (bo - ao)) * (ba - aa));
  }
  hits.sort((p, q) => p - q);
  const c = axis === 'x' ? CROSS_CENTRE.x : CROSS_CENTRE.y;
  let lo = -Infinity, hi = Infinity;
  for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i] <= c && c <= hits[i + 1]) { lo = hits[i]; hi = hits[i + 1]; }
  const back = axis === 'x' ? ROAD_BACK.front : ROAD_BACK.side;
  return [Math.max(lo, back), hi];
}

/** Sutherland–Hodgman: the part of `poly` inside the rect (a convex window, so a concave `poly` clips correctly). */
export function clipToRect(poly: readonly Pt[], r: TileRect): Pt[] {
  const edges: ((p: Pt) => number)[] = [
    (p) => p.x - r.x, (p) => r.x + r.w - p.x, (p) => p.y - r.y, (p) => r.y + r.h - p.y,
  ];
  let out: Pt[] = [...poly];
  for (const inside of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const cur = src[i], prev = src[(i + src.length - 1) % src.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci >= 0) {
        if (pi < 0) out.push(lerpAt(prev, cur, pi / (pi - ci)));
        out.push(cur);
      } else if (pi >= 0) out.push(lerpAt(prev, cur, pi / (pi - ci)));
    }
    if (out.length === 0) return [];
  }
  return out.length >= 3 ? out : [];
}
const lerpAt = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

// ---------------------------------------------------------------------------------------------------------------------
// Around the island (spec sections 3 to 5). Positions are read off the board and approximate; the screenshot check
// settles them.

/** An islet's model file stem (island.py), centre, grass-top height and radius, its slow bob, and what stands on it. */
export interface Islet {
  file: 'islet-1' | 'islet-2' | 'islet-3' | 'islet-4';
  x: number; y: number; h: number; r: number;
  /** Seconds for one bob of 0.3 tiles up and down, and where in it the islet starts. */
  period: number; phase: number;
  /** Trees, relative to the islet's centre. */
  trees: readonly { species: 'oak' | 'pine'; x: number; y: number }[];
  lighthouse?: Pt;
}
export const ISLET_BOB = 0.3;
export const ISLETS: readonly Islet[] = [
  { file: 'islet-1', x: -24, y: 21, h: 4, r: 5, period: 9, phase: 0,
    trees: [{ species: 'oak', x: -0.6, y: 0.4 }, { species: 'pine', x: 1.2, y: -0.8 }] },
  { file: 'islet-2', x: -4, y: 36, h: -14, r: 7.5, period: 11, phase: 1.7,
    trees: [
      { species: 'pine', x: -2.4, y: -1 }, { species: 'pine', x: -1, y: -2.6 }, { species: 'pine', x: 1.6, y: -1.8 },
      { species: 'pine', x: -2, y: 1.6 }, { species: 'oak', x: 1, y: 1.2 },
    ] },
  { file: 'islet-3', x: 32, y: 30, h: -22, r: 4.5, period: 8, phase: 3.4, trees: [{ species: 'oak', x: 0, y: 0 }] },
  { file: 'islet-4', x: 41.5, y: 7, h: -12, r: 6.5, period: 10, phase: 5.1,
    trees: [], lighthouse: { x: 0, y: 0 } }, // the lighthouse stands alone in the middle of its islet
];

/** The lighthouse's beam turns once in this many seconds. */
export const BEAM_PERIOD = 12;

/** A waterfall's size, in tiles. */
export const WATERFALL = { width: 2.6, drop: 22 } as const;
/**
 * Where each fall pours over the rim (on the outline) and the way it faces (outward, unit): the island's left and right
 * corners at turn 0, where the sea meets the front, as the board draws them.
 */
export const WATERFALLS: readonly { x: number; y: number; nx: number; ny: number }[] = [[-10.2, 25.9], [32.1, -8.9]].map(([x, y]) => {
  const p = nearestOnPolygon(ISLAND, x, y);
  // Outward is away from the island: from a point just inside toward the lip.
  let best = 0, bd = Infinity;
  for (let i = 0; i < ISLAND.length; i++) {
    const a = ISLAND[i], b = ISLAND[(i + 1) % ISLAND.length];
    const q = nearestOnPolygon([a, b], p.x, p.y);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = i; }
  }
  const a = ISLAND[best], b = ISLAND[(best + 1) % ISLAND.length];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  let nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len;
  if (inPolygon(ISLAND, p.x + nx * 0.1, p.y + ny * 0.1)) { nx = -nx; ny = -ny; }
  return { x: p.x, y: p.y, nx, ny };
});

/** The two sailboats, rocking in place on the sea, bow along `yaw` (radians, 0 = +x). */
export const BOATS: readonly { x: number; y: number; yaw: number }[] = [
  { x: -10, y: 2, yaw: 0.5 },
  { x: 29, y: -9, yaw: -0.4 },
];

/** Cloud clusters: overlapping flat ellipses, pale and see-through, drifting slowly sideways. */
export interface Cloud { x: number; y: number; h: number; alpha: number; puffs: readonly { dx: number; dy: number; rx: number; ry: number }[] }
export const CLOUD_COLOUR = '#fff6ee';
export const CLOUDS: readonly Cloud[] = [
  { x: -8, y: -22, h: 18, alpha: 0.38, puffs: [{ dx: 0, dy: 0, rx: 5, ry: 2.6 }, { dx: 3.5, dy: 0.6, rx: 3.6, ry: 2 }, { dx: -3.4, dy: 0.4, rx: 3, ry: 1.7 }] },
  { x: -18, y: 40, h: -30, alpha: 0.36, puffs: [{ dx: 0, dy: 0, rx: 4.4, ry: 2.2 }, { dx: 3, dy: 0.5, rx: 3, ry: 1.6 }, { dx: -2.8, dy: 0.3, rx: 2.6, ry: 1.4 }] },
  { x: 14, y: 44, h: -34, alpha: 0.38, puffs: [{ dx: 0, dy: 0, rx: 5.2, ry: 2.4 }, { dx: 3.8, dy: 0.4, rx: 3.4, ry: 1.8 }, { dx: -3.6, dy: 0.6, rx: 3.2, ry: 1.6 }, { dx: 1, dy: -1, rx: 2.4, ry: 1.3 }] },
  { x: 44, y: 22, h: -28, alpha: 0.35, puffs: [{ dx: 0, dy: 0, rx: 3.8, ry: 2 }, { dx: 2.8, dy: 0.4, rx: 2.8, ry: 1.5 }, { dx: -2.6, dy: 0.3, rx: 2.4, ry: 1.3 }] },
];
/** Clouds drift this many tiles a second along +x and wrap round within this span. */
export const CLOUD_DRIFT = 0.15, CLOUD_SPAN = 120;
/** Tiles at each end of a cloud's drift over which it fades, and past the island's middle over which a high one does. */
export const CLOUD_FADE_TILES = 10;

/**
 * How visible a cloud is, 0 to 1. Every cloud fades out at the ends of its drift (`offset` from its home, in
 * [-CLOUD_SPAN / 2, CLOUD_SPAN / 2]) so it never jumps when it wraps. A high cloud (h > 0) is meant to hang behind the
 * tower, so it also fades out as it comes nearer the camera than the island's middle: `forward` is the camera's view
 * direction on the ground (unit), `at` is where the cloud is now.
 */
export function cloudFade(h: number, at: Pt, forward: Pt, offset: number): number {
  const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
  let alpha = clamp01((CLOUD_SPAN / 2 - Math.abs(offset)) / CLOUD_FADE_TILES);
  if (h > 0) {
    const mid = { x: ISLAND_BOUNDS.x + ISLAND_BOUNDS.w / 2, y: ISLAND_BOUNDS.y + ISLAND_BOUNDS.h / 2 };
    const beyond = (at.x - mid.x) * forward.x + (at.y - mid.y) * forward.y; // > 0: farther from the camera
    alpha *= clamp01(beyond / CLOUD_FADE_TILES);
  }
  return alpha;
}

/**
 * A fall's lip: the stretch of the island's outline it pours over, WATERFALL.width long and centred on its anchor,
 * as points along the rim (the outline's own corners in between included), so the water hugs the edge.
 */
export function fallPath(w: Pt): Pt[] {
  const n = ISLAND.length;
  const seg = ISLAND.map((a, i) => { const b = ISLAND[(i + 1) % n]; return Math.hypot(b.x - a.x, b.y - a.y); });
  const total = seg.reduce((t, l) => t + l, 0);
  const start: number[] = [];
  seg.reduce((t, l, i) => { start[i] = t; return t + l; }, 0);
  // The anchor's arc position: along its nearest edge.
  let at = 0, bd = Infinity;
  for (let i = 0; i < n; i++) {
    const a = ISLAND[i], b = ISLAND[(i + 1) % n], q = nearestOnPolygon([a, b], w.x, w.y);
    const d = Math.hypot(q.x - w.x, q.y - w.y);
    if (d < bd) { bd = d; at = start[i] + Math.hypot(q.x - a.x, q.y - a.y); }
  }
  const pointAt = (u: number): Pt => {
    const s = ((u % total) + total) % total;
    let i = 0;
    while (i < n - 1 && start[i + 1] <= s) i++;
    const a = ISLAND[i], b = ISLAND[(i + 1) % n], f = seg[i] ? (s - start[i]) / seg[i] : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  const from = at - WATERFALL.width / 2, to = at + WATERFALL.width / 2;
  const cuts = [from];
  for (let k = -1; k <= 1; k++) for (const s0 of start) { const u = s0 + k * total; if (u > from && u < to) cuts.push(u); }
  cuts.push(to);
  return cuts.sort((p, q) => p - q).map(pointAt);
}

