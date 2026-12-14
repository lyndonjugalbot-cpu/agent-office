/**
 * The island's top as shapes in tiles, for the drawing (Island 5 spec 2026-12-14, section 1): the roads and pavements
 * cut to the island and to their back ends, the centre-line dashes within each road's span, and the shore bands that
 * run along the shoreline under the grass. Pure: no three.js.
 */
import { clipToRect, inPolygon, ISLAND, LAND, ROAD_BACK, roadSpan, type Pt } from './island';
import { CROSSROADS, FRONT_ROAD, PAVEMENTS, SIDE_ROAD } from './street';
import type { TileRect } from './tiles';

/** The sea and the shore, painted on the island's top: the sea's gradient runs north to south. */
export const SEA = { north: '#2f6f9c', south: '#4c9bb8' } as const;
/** Today's lawn colour, so the island's grass matches the lit lawns of the street. */
export const GRASS = '#a9c8a0';
/** Bands either side of the shoreline, widest first, each drawn as a stroke this many tiles wide each side. */
export const SHORE_BANDS: readonly { colour: string; alpha: number; width: number }[] = [
  { colour: '#8fe0dc', alpha: 0.2, width: 5.2 },
  { colour: '#a8ece4', alpha: 0.3, width: 3.4 },
  { colour: '#ffffff', alpha: 0.55, width: 2.3 },
  { colour: '#c8b79a', alpha: 1, width: 1.9 },
];
/** Pixels per tile of the painted top. */
export const ISLAND_TEXTURE_PX = 24;
/** The plain dark slab under the island until PR B's rock. */
export const UNDERSIDE = { depth: 3, colour: '#2f2a38' } as const;

/** Centre-line dashes: 1 tile long with 1-tile gaps. */
const DASH = 1, DASH_GAP = 1;

const cutBack = (r: TileRect, horizontal: boolean): TileRect => {
  if (horizontal) {
    const x0 = Math.max(r.x, ROAD_BACK.front);
    return { x: x0, y: r.y, w: r.x + r.w - x0, h: r.h };
  }
  const y0 = Math.max(r.y, ROAD_BACK.side);
  return { x: r.x, y: y0, w: r.w, h: r.y + r.h - y0 };
};

/** The front road, then the side road north and south of the crossroads, each cut to the island. */
export function roadPolys(): Pt[][] {
  const sideNorth: TileRect = { x: SIDE_ROAD.x, y: SIDE_ROAD.y, w: SIDE_ROAD.w, h: CROSSROADS.y - SIDE_ROAD.y };
  const southY = CROSSROADS.y + CROSSROADS.h;
  const sideSouth: TileRect = { x: SIDE_ROAD.x, y: southY, w: SIDE_ROAD.w, h: SIDE_ROAD.y + SIDE_ROAD.h - southY };
  return [cutBack(FRONT_ROAD, true), cutBack(sideNorth, false), sideSouth]
    .map((r) => clipToRect(ISLAND, r)).filter((p) => p.length >= 3);
}

/** The pavements, each cut to its road's back end and to the island. */
export function kerbPolys(): Pt[][] {
  return PAVEMENTS.map((r) => clipToRect(ISLAND, cutBack(r, r.w >= r.h))).filter((p) => p.length >= 3);
}

function dashes(from: number, to: number): number[] {
  const out: number[] = [];
  for (let a = from + DASH_GAP / 2; a + DASH <= to - DASH_GAP / 2 + 1e-9; a += DASH + DASH_GAP) out.push(a + DASH / 2);
  return out;
}

/** Dash centres: x along the front road's centre line, z along the side road's, within each road's span. */
export function dashCentres(): { front: number[]; side: number[] } {
  const [flo, fhi] = roadSpan('x', FRONT_ROAD.y + FRONT_ROAD.h / 2);
  const [slo, shi] = roadSpan('y', SIDE_ROAD.x + SIDE_ROAD.w / 2);
  return {
    front: [...dashes(flo, CROSSROADS.x), ...dashes(CROSSROADS.x + CROSSROADS.w, fhi)],
    side: [...dashes(slo, CROSSROADS.y), ...dashes(CROSSROADS.y + CROSSROADS.h, shi)],
  };
}

/**
 * The shoreline where it is on the island, as runs of points: the shore is stroked along these only, so the stretch
 * of LAND that runs past the rim at the front draws no beach there.
 */
export function shoreLines(): Pt[][] {
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  for (const p of LAND) {
    if (inPolygon(ISLAND, p.x, p.y)) cur.push(p);
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) {
    // The outline is closed: a run that reaches the end joins the one at the start.
    if (runs.length && inPolygon(ISLAND, LAND[0].x, LAND[0].y)) runs[0] = [...cur, ...runs[0]];
    else runs.push(cur);
  }
  return runs.filter((r) => r.length >= 2);
}
