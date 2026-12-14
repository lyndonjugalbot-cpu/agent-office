// The street around the tower: layout, traffic lights, cars and people.
// Pure: every position is a function of time alone. No three.js imports.
// Tile x is world x, tile y is world z. Heading 0 faces +y (south): heading = atan2(dx, dy).
import type { TileRect } from './tiles';
import { CHARACTERS } from './art';
import { onIsland, onLand, roadSpan } from './island';

/**
 * The old square of ground. Nothing draws it since the island (spec 2026-12-14); it still sets the lanes' and routes'
 * loops, which keep their timing, and the size of the old Blender base.
 */
export const GROUND: TileRect = { x: -24, y: -24, w: 70, h: 70 };
export const FRONT_ROAD: TileRect = { x: -24, y: 17, w: 70, h: 6 };
export const SIDE_ROAD: TileRect = { x: 24, y: -24, w: 6, h: 70 };
export const CROSSROADS: TileRect = { x: 24, y: 17, w: 6, h: 6 };
/** Two tiles either side of each road, split where it meets the other road. */
export const PAVEMENTS: readonly TileRect[] = [
  { x: -24, y: 15, w: 48, h: 2 }, // north of the front road, west of the crossroads (the tower's front)
  { x: 30, y: 15, w: 16, h: 2 }, // north of the front road, east of the side road
  { x: -24, y: 23, w: 48, h: 2 }, // south of the front road, west
  { x: 30, y: 23, w: 16, h: 2 }, // south of the front road, east
  { x: 22, y: -24, w: 2, h: 39 }, // west of the side road, north of the front pavement
  { x: 22, y: 25, w: 2, h: 21 }, // west of the side road, south
  { x: 30, y: -24, w: 2, h: 39 }, // east of the side road, north
  { x: 30, y: 25, w: 2, h: 21 }, // east of the side road, south
];
export const STREET_FRAME: TileRect = { x: 0, y: 0, w: 30, h: 23 };
export const SHADOW_BOX = { w: 32, d: 25 };

export const CAR_SPEED = 3; // tiles per second
export const CYCLE_S = 8;
export const LANE_LOOP = 72; // 70 on the ground + 2 hidden
export const CAR_GAP = 24;
export const CAR_LEN = 2;
export const WALK_SPEED = 1;
export const PERSON_GAP_S = 10;
export const FADE_TILES = 2;
export const FROZEN_T = 2;

// Tree and car sizes in tiles. art/blender/dimensions.json holds the same numbers for the Blender scripts.
export type TreeSpecies = 'plane' | 'oak' | 'birch' | 'pine' | 'maple';
export const TREE_SPECIES: Record<TreeSpecies, { h: number; crown: number; crownBase: number }> = {
  plane: { h: 5, crown: 2.8, crownBase: 2.4 },
  oak: { h: 5.5, crown: 5.5, crownBase: 1.6 },
  birch: { h: 5.5, crown: 2.8, crownBase: 1.8 },
  pine: { h: 6.5, crown: 3.0, crownBase: 1.2 },
  maple: { h: 4.8, crown: 4.0, crownBase: 1.6 },
};

export const CAR_KINDS = ['hatchback', 'saloon', 'taxi', 'suv', 'pickup', 'van'] as const;
export type CarKind = (typeof CAR_KINDS)[number];
export const carKindOf = (slot: number): CarKind => CAR_KINDS[slot % 6];
/** front and rear are the axle lines' distances along the car from its centre: + is forward, - is back. */
export const CAR_SIZES: Record<CarKind, { l: number; h: number; w: number; front: number; rear: number }> = {
  hatchback: { l: 2.2, h: 0.8, w: 0.95, front: 0.7, rear: -0.68 },
  saloon: { l: 2.5, h: 0.75, w: 0.95, front: 0.8, rear: -0.76 },
  taxi: { l: 2.5, h: 0.88, w: 0.95, front: 0.8, rear: -0.76 }, // h includes the roof sign
  suv: { l: 2.5, h: 0.9, w: 1.0, front: 0.79, rear: -0.76 },
  pickup: { l: 2.8, h: 0.95, w: 1.0, front: 0.95, rear: -0.9 },
  van: { l: 2.9, h: 1.3, w: 1.05, front: 0.98, rear: -0.92 },
};
export const WHEEL_R = 0.17;

const GROUND_LEN = 70;

const mod = (a: number, m: number): number => ((a % m) + m) % m;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export type Road = 'front' | 'side';
export type LightState = 'green' | 'amber' | 'red';

/** The front road's turn is [0,4) of each cycle, the side road's [4,8). Green 3 s, amber 1 s, then red. */
export function lightAt(road: Road, t: number): LightState {
  const p = mod(t - (road === 'front' ? 0 : CYCLE_S / 2), CYCLE_S);
  if (p < 3) return 'green';
  if (p < 4) return 'amber';
  return 'red';
}

export interface StreetProp { kind: 'lamp' | 'trafficLight'; x: number; y: number; yaw: number; variant: number }

// Each strip runs along a kerb LAMP_IN from its road, with the lamps on it. yaw faces the road.
const LAMP_IN = 0.3;
const STRIPS: { fixed: number; horizontal: boolean; from: number; to: number; yaw: number }[] = [
  { fixed: 16.7, horizontal: true, from: -21, to: 21, yaw: 0 }, // x -21..21, kerb y 16.7
  { fixed: 16.7, horizontal: true, from: 34, to: 40, yaw: 0 },
  { fixed: 23.3, horizontal: true, from: -21, to: 21, yaw: Math.PI },
  { fixed: 23.3, horizontal: true, from: 34, to: 40, yaw: Math.PI },
  { fixed: 23.7, horizontal: false, from: -21, to: 9, yaw: Math.PI / 2 }, // y positions, kerb x 23.7
  { fixed: 23.7, horizontal: false, from: 28, to: 40, yaw: Math.PI / 2 },
  { fixed: 30.3, horizontal: false, from: -21, to: 9, yaw: -Math.PI / 2 },
  { fixed: 30.3, horizontal: false, from: 28, to: 40, yaw: -Math.PI / 2 },
];
/**
 * The avenue trees stand AVENUE_IN from the road, nearer it than the lamps. People walk the pavement 0.6 in from the
 * road, and a figure's head reaches 0.3 to its side and a plane trunk's root flare about 0.25 round it, so trunks on the
 * lamps' line would brush the people passing.
 */
export const AVENUE_IN = 0.1;

/** A post on a kerb line: within its road's span on the island with a tile to spare at each end, and on land. */
function lampOnIsland(x: number, y: number, horizontal: boolean): boolean {
  const [lo, hi] = horizontal ? roadSpan('x', y) : roadSpan('y', x);
  const a = horizontal ? x : y;
  return a >= lo + 1 && a <= hi - 1 && onLand(x, y, 1);
}

function buildProps(): StreetProp[] {
  const props: StreetProp[] = [];
  for (const s of STRIPS) {
    let i = 0;
    for (let a = s.from; a <= s.to; a += 6, i++) {
      const x = s.horizontal ? a : s.fixed;
      const y = s.horizontal ? s.fixed : a;
      // keep the lobby doorway (x 10-13 on the front pavement) clear
      if (s.horizontal && s.fixed === 16.7 && x >= 9 && x <= 14) continue;
      if (i % 2 === 1) continue; // odd slots are the avenue trees (see treeSpots)
      if (!lampOnIsland(x, y, s.horizontal)) continue;
      props.push({ kind: 'lamp', x, y, yaw: s.yaw, variant: 0 });
    }
  }
  // One light per crossroads corner. variant 0: controls the front road, 1: the side road.
  props.push({ kind: 'trafficLight', x: 23.5, y: 16.5, yaw: -Math.PI / 2, variant: 0 }); // faces eastbound cars
  props.push({ kind: 'trafficLight', x: 30.5, y: 16.5, yaw: Math.PI, variant: 1 }); // faces southbound cars
  props.push({ kind: 'trafficLight', x: 23.5, y: 23.5, yaw: 0, variant: 1 }); // faces northbound cars
  props.push({ kind: 'trafficLight', x: 30.5, y: 23.5, yaw: Math.PI / 2, variant: 0 }); // faces westbound cars
  return props;
}
const PROPS: readonly StreetProp[] = buildProps();
export function streetProps(): readonly StreetProp[] { return PROPS; }

/**
 * The lawn trees, where the Island 5 board draws them (spec 2026-12-14; the board wins over the old groves, which stood
 * mostly where the sea and the sky are now): two by the west beach, two behind the tower, two on the east lawn and
 * four on the south lawn. Species are the board's round crowns (oak, maple, birch) and its two pines.
 */
export const LAWN_TREES: readonly { species: TreeSpecies; x: number; y: number }[] = [
  { species: 'maple', x: -2.7, y: 5.2 }, { species: 'pine', x: -1.8, y: 6.6 },
  { species: 'oak', x: 8.9, y: -3.2 }, { species: 'birch', x: 15.2, y: -2.5 },
  { species: 'maple', x: 33.3, y: 4.9 }, { species: 'pine', x: 34.3, y: 8.8 },
  { species: 'oak', x: 3.8, y: 28.2 }, { species: 'maple', x: 7.7, y: 28.6 },
  { species: 'oak', x: 12.8, y: 27.0 }, { species: 'birch', x: 14.8, y: 27.6 },
];

export type LookPropKind = 'bench' | 'bollard' | 'flowerBedRound' | 'flowerBedLong' | 'hedge' | 'rockA' | 'rockB' | 'crossing';
/** A Blender-made prop (heading 0 faces +y; -PI/2 faces west). */
export interface LookProp { kind: LookPropKind; x: number; y: number; yaw: number }

const PI = Math.PI;
const at = (kind: LookPropKind, yaw: number, spots: readonly (readonly [number, number])[]): LookProp[] =>
  spots.map(([x, y]) => ({ kind, x, y, yaw }));

/**
 * Benches, flower beds, hedges, rocks, bollards and crossings, fixed by hand. The land props (all but bollards and
 * crossings) keep 2+ tiles from roads and pavements, 1.5+ from trees and from other groups, and out of the tower and
 * its doorway; bollards stand on the pavements; each crossing is on road just outside the crossroads, one per arm.
 */
const ALL_LOOK_PROPS: readonly LookProp[] = [
  ...at('bench', 0, [[-6, 12.5], [-18, 12.5]]),
  ...at('bench', PI, [[-8, 27.5], [12, 27.5]]),
  ...at('bench', -PI / 2, [[34.5, 0], [34.5, 31]]),
  ...at('flowerBedRound', 0, [[-3, 11], [2, 28], [36, 10]]),
  ...at('flowerBedLong', 0, [[-12, 12.5], [-18, 28], [38, 27.5]]),
  ...at('hedge', 0, [[-22.5, 13], [-21.5, 13], [16.5, 27], [17.5, 27], [18.5, 27], [19.5, 27]]),
  ...at('hedge', PI / 2, [[34, -16.5], [34, -15.5], [34, -14.5], [44, 28.5], [44, 29.5], [44, 30.5], [44, 31.5]]),
  ...at('rockA', 0, [[-20, 2], [10, -6], [-4, 40]]),
  ...at('rockB', 0, [[-19.2, 2.7], [35, -20], [43, 40]]),
  // 4 at the lobby, 2 at each crossroads corner
  ...at('bollard', 0, [[6, 16.85], [9.3, 16.85], [13.7, 16.85], [17, 16.85],
    [22.2, 16.85], [23.85, 15.2], [31.8, 16.85], [30.15, 15.2], [22.2, 23.15], [23.85, 24.8], [31.8, 23.15], [30.15, 24.8]]),
  ...at('crossing', 0, [[27, 16], [27, 24]]),
  ...at('crossing', PI / 2, [[23, 20], [31, 20]]),
];
/** Land props stand on the island's grass, a tile in from the rim; bollards and crossings anywhere on the island. */
const LOOK_PROPS: readonly LookProp[] = ALL_LOOK_PROPS.filter((p) =>
  (p.kind === 'bollard' || p.kind === 'crossing'
    ? onIsland(p.x, p.y, 1)
    : onLand(p.x, p.y, 1) && LAWN_TREES.every((l) => Math.hypot(l.x - p.x, l.y - p.y) >= 1.5)));
export function lookProps(): readonly LookProp[] { return LOOK_PROPS; }

/** mulberry32: a small seeded generator, 0 <= value < 1. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One tree: scale multiplies the species' size, yaw is radians in [0, 2π), variant picks one of two models. */
export interface TreeSpot { species: TreeSpecies; variant: 0 | 1; x: number; y: number; yaw: number; scale: number; avenue: boolean }


const rectDist = (x: number, y: number, r: TileRect): number =>
  Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));
const TAU = 2 * Math.PI;

function buildTreeSpots(): TreeSpot[] {
  const out: TreeSpot[] = [];
  const posts = [...PROPS, ...LOOK_PROPS.filter((p) => p.kind === 'bollard')];
  const clearOfPosts = (x: number, y: number): boolean => posts.every((p) => Math.hypot(p.x - x, p.y - y) >= 0.8);
  const avenueOk = (x: number, y: number): boolean =>
    !(x >= 9 && x <= 14 && y > 15 && y < 17) && rectDist(x, y, CROSSROADS) >= 2 && clearOfPosts(x, y);
  const rng = seeded(1);
  // The same eight strips as buildProps: a tree at from + 3 + 6k along each, on the strip's kerb moved towards the
  // road (the way the strip faces) to AVENUE_IN from it.
  for (const s of STRIPS) {
    const line = s.fixed + (LAMP_IN - AVENUE_IN) * (s.horizontal ? Math.cos(s.yaw) : Math.sin(s.yaw));
    for (let a = s.from + 3; a <= s.to; a += 6) {
      // Each avenue tree stands 3 along from one lamp (the strip's even slots): it stays only while that lamp does.
      const slot = Math.round((a - 3 - s.from) / 6);
      const partner = s.from + 6 * (slot % 2 === 0 ? slot : slot + 1);
      const px = s.horizontal ? partner : s.fixed, py = s.horizontal ? s.fixed : partner;
      if (!PROPS.some((p) => p.kind === 'lamp' && Math.abs(p.x - px) < 1e-9 && Math.abs(p.y - py) < 1e-9)) continue;
      let spot: { x: number; y: number } | null = null;
      for (let d = 0; d <= 1.5 + 1e-9 && !spot; d = Math.round((d + 0.1) * 10) / 10) {
        for (const sign of d === 0 ? [0] : [-1, 1]) {
          const x = s.horizontal ? a + sign * d : line, y = s.horizontal ? line : a + sign * d;
          if (avenueOk(x, y) && onLand(x, y, 1)) { spot = { x, y }; break; }
        }
      }
      if (!spot) continue;
      const scale = 0.9 + 0.2 * rng(), yaw = rng() * TAU;
      out.push({ species: 'plane', variant: (out.length % 2) as 0 | 1, x: spot.x, y: spot.y, yaw, scale, avenue: true });
    }
  }
  // The lawn trees: fixed spots, with their scale and yaw from seeded(200).
  const lrng = seeded(200);
  LAWN_TREES.forEach((l, i) => {
    const scale = 0.9 + 0.2 * lrng(), yaw = lrng() * TAU;
    out.push({ species: l.species, variant: (i % 2) as 0 | 1, x: l.x, y: l.y, yaw, scale, avenue: false });
  });
  return out;
}
const TREE_SPOTS: readonly TreeSpot[] = buildTreeSpots();
/** About 100 trees, worked out once: the avenue plane trees first, then the groves. */
export function treeSpots(): readonly TreeSpot[] { return TREE_SPOTS; }

/**
 * One car or person. `model` indexes CAR_KINDS (cars) or CHARACTERS (people). `travelled` is the distance
 * driven or walked along the lane or route, which turns the wheels. Hidden: opacity 0.
 */
export interface Mover { slot: number; model: number; x: number; y: number; heading: number; opacity: number; travelled: number }

/** Car paints (spec 4.3). */
export const PAINT = {
  white: '#f2f2ef', black: '#121316', silver: '#a7abb0', graphite: '#4a4e54', deepBlue: '#1f3a68',
  red: '#9e1b22', darkGreen: '#1f4a3a', champagne: '#b9a37e', taxiYellow: '#f2b705',
} as const;
const PAINT_BY_SLOT = ['deepBlue', 'white', 'taxiYellow', 'graphite', 'red', 'white', 'champagne', 'black', 'taxiYellow', 'darkGreen', 'silver', 'white'] as const;
/** The paint of car slot 0..11, a hex value. Taxis (slots 2, 8) are yellow and vans (5, 11) white. */
export const carPaint = (slot: number): string => PAINT[PAINT_BY_SLOT[slot % 12]];
/** How far a wheel has turned after rolling `travelled` tiles: travelled / radius, in [0, 2π). */
export const wheelTurn = (travelled: number, radius: number): number => mod(travelled / radius, 2 * Math.PI);

// Cars. A car is in the crossroads while its centre is within 1 tile of the crossroads along its lane
// (about 8/3 s). The offsets centre that time in the road's turn:
//  front westbound  x = 46 - s,  in while s in (15, 23): at t0 = 0.667 s,  3*t0 + 13 = 15 -> offset 13
//  front eastbound  x = -24 + s, in while s in (47, 55): 3*0.667 + 45 = 47 -> offset 45
//  side southbound  y = -24 + s, in while s in (40, 48): 3*4.667 + 26 = 40 -> offset 26
//  side northbound  y = 46 - s,  in while s in (22, 30): 3*4.667 + 8 = 22  -> offset 8
// The front road is then in the crossroads from 0.667 to 3.333 s, the side road from 4.667 to 7.333 s.
const LANES = [
  { x0: 46, y0: 18.5, dx: -1, dy: 0, offset: 13 },
  { x0: -24, y0: 21.5, dx: 1, dy: 0, offset: 45 },
  { x0: 25.5, y0: -24, dx: 0, dy: 1, offset: 26 },
  { x0: 28.5, y0: 46, dx: 0, dy: -1, offset: 8 },
] as const;

/** 1 well inside [lo, hi], fading to 0 over FADE_TILES at each end, and 0 past them. */
export const spanFade = (a: number, [lo, hi]: [number, number]): number => clamp01(Math.min(a - lo, hi - a) / FADE_TILES);

/**
 * Where a car's centre may be on its lane with all of it on the island: the narrower of the road spans along the
 * lane's two edges (the rim runs at a slant), pulled in by half the car's length at each end.
 */
function carSpan(lane: typeof LANES[number], slot: number): [number, number] {
  const { l, w } = CAR_SIZES[carKindOf(slot)];
  const horizontal = lane.dy === 0, fixed = horizontal ? lane.y0 : lane.x0;
  const a = roadSpan(horizontal ? 'x' : 'y', fixed - w / 2), b = roadSpan(horizontal ? 'x' : 'y', fixed + w / 2);
  return [Math.max(a[0], b[0]) + l / 2, Math.min(a[1], b[1]) - l / 2];
}

export function carsAt(t: number): Mover[] {
  const out: Mover[] = [];
  LANES.forEach((lane, li) => {
    for (let k = 0; k < 3; k++) {
      const slot = li * 3 + k;
      const s = mod(CAR_SPEED * t + lane.offset + CAR_GAP * k, LANE_LOOP);
      const x = lane.x0 + lane.dx * s, y = lane.y0 + lane.dy * s;
      const horizontal = lane.dy === 0;
      const onRoad = spanFade(horizontal ? x : y, carSpan(lane, slot));
      const opacity = s >= GROUND_LEN ? 0 : clamp01(Math.min(s, GROUND_LEN - s) / FADE_TILES) * onRoad;
      out.push({
        slot, model: slot % CAR_KINDS.length, travelled: s,
        x, y, heading: Math.atan2(lane.dx, lane.dy), opacity,
      });
    }
  });
  return out;
}

// People. Routes run along the pavement middles. Each has 4 people: even slots walk the listed way,
// odd slots the reverse. They keep 0.4 tiles to the right of their walking direction.
interface Pt2 { x: number; y: number }
export const PERSON_ROUTES: readonly { points: readonly Pt2[]; length: number }[] = [
  [{ x: -24, y: 16 }, { x: 23, y: 16 }, { x: 23, y: -24 }], // tower corner: 47 + 40 = 87
  [{ x: -24, y: 24 }, { x: 23, y: 24 }, { x: 23, y: 46 }], // south-west: 47 + 22 = 69
  [{ x: 31, y: -24 }, { x: 31, y: 16 }, { x: 46, y: 16 }], // north-east: 40 + 15 = 55
  [{ x: 46, y: 24 }, { x: 31, y: 24 }, { x: 31, y: 46 }], // south-east: 15 + 22 = 37
].map((points) => {
  let length = 0;
  for (let i = 0; i + 1 < points.length; i++) length += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  return { points, length };
});

const SIDE = 0.4;
/** Fixed, uneven start offsets as fractions of each route's period (length + hidden gap). */
const PERSON_PHASE = [0.04, 0.31, 0.57, 0.83, 0.12, 0.46, 0.69, 0.93, 0.21, 0.38, 0.77, 0.61, 0.09, 0.52, 0.88, 0.27];

/** Distance a person has walked along their route at time t (0..L+gap). Past L they are hidden. */
export function personDistance(slot: number, t: number): number {
  const route = PERSON_ROUTES[Math.floor(slot / 4)];
  const period = route.length + PERSON_GAP_S * WALK_SPEED;
  return mod(WALK_SPEED * t + PERSON_PHASE[slot] * period, period);
}

export function peopleAt(t: number): Mover[] {
  const out: Mover[] = [];
  PERSON_ROUTES.forEach((route, r) => {
    const period = route.length + PERSON_GAP_S * WALK_SPEED;
    for (let j = 0; j < 4; j++) {
      const slot = r * 4 + j;
      const reverse = j % 2 === 1;
      const pts = reverse ? [...route.points].reverse() : route.points;
      const d = personDistance(slot, t);
      const shown = d <= route.length;
      const dd = Math.min(d, route.length);
      // find the segment holding dd
      let acc = 0;
      let seg = 0;
      for (; seg < pts.length - 2; seg++) {
        const len = Math.hypot(pts[seg + 1].x - pts[seg].x, pts[seg + 1].y - pts[seg].y);
        if (dd <= acc + len) break;
        acc += len;
      }
      const a = pts[seg], b = pts[seg + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      const along = dd - acc;
      const x = a.x + ux * along - uy * SIDE, y = a.y + uy * along + ux * SIDE; // right of travel (y grows south)
      const horizontal = Math.abs(uy) < 1e-9;
      const onPavement = spanFade(horizontal ? x : y, horizontal ? roadSpan('x', y) : roadSpan('y', x));
      out.push({
        slot, model: (slot * 3) % CHARACTERS.length, x, y,
        heading: Math.atan2(ux, uy), travelled: d,
        opacity: shown ? clamp01(Math.min(d, route.length - d) / FADE_TILES) * onPavement : 0,
      });
    }
  });
  return out;
}

export function streetTime(nowMs: number, reduced: boolean): number {
  return reduced ? FROZEN_T : nowMs / 1000;
}
