/**
 * A floor's plan turned into placed 3D pieces in its theme. Pure: no three.js, so it can be unit-tested.
 * World units are tiles: a placed point (x, y) is world (x, 0, y); yaw turns a model that faces +z (iso.ts).
 * Every kit model's front is +z (app +y), except the chair, which faces -z (toward its desk).
 */
import { KIT_SCREEN, type InteriorName } from '../art';
import { FALLBACK_COLOUR, normaliseColour } from '../colour';
import type { DeskModel, Light, Piece, PieceKind, PieceTint, WallKind, WallPiece } from '../floorPlan';
import { facingYaw, nearSides, WALL_HIGH, type Facing, type Side } from '../iso';
import type { FloorMap, Station } from '../layout';
import { themeFor, type FeatureProp, type FloorTheme } from '../theme';
import type { TileRect } from '../tiles';

export interface Placed { x: number; y: number; yaw: number }

export interface PlacedPiece {
  name: InteriorName; x: number; y: number; yaw: number; tints: Record<string, string>;
  /** Rugs and stretched pieces (glass walls): the footprint the model is stretched to (x by w, z by d); null keeps the model's own size. */
  size: { w: number; d: number } | null;
}
/** A piece hung on the inner face of a wall: centred at (x, y), `along` wide, its bottom at height `bottom`. */
export interface PlacedWall {
  name: InteriorName; side: Side; x: number; y: number; yaw: number; along: number; bottom: number;
  tints: Record<string, string>;
}

/** The lift door's frame height (models.tsx LiftDoor). */
export const LIFT_DOOR_H = 2.1;
/** A wall piece over a tile from height `bottom` to `top`. */
export interface Lintel { rect: TileRect; bottom: number; top: number }
/** A wall tile of a floor: drawn WALL_LOW when near (on the camera's side), else WALL_HIGH. */
export interface WallBlock { rect: TileRect; near: boolean }

export interface FloorParts {
  /** The zone planes, then one tile under each door. */
  floors: Array<{ x: number; y: number; w: number; h: number; color: string }>;
  walls: WallBlock[];
  wallColour: string;
  rugs: PlacedPiece[];
  /** Every plan piece, plus each station's desk and chair. */
  pieces: PlacedPiece[];
  /** Only those on a far wall. */
  wallPieces: PlacedWall[];
  /** Null while the north wall is near. */
  lift: Placed | null;
  /** The wall over the lift door, from the door's top to the wall's; null with the lift. */
  liftLintel: Lintel | null;
  /** The lit monitor panels of owned desks: centre on the floor plan, facing yaw (height KIT_SCREEN.y). */
  screens: Array<Placed & { agentId: number; key: string }>;
  /** Each pendant, lamp and chandelier: drawn as a model and a warm pool under it. */
  lights: Array<Light & { colour: string }>;
  hiringDesk: Placed | null; board: Placed | null;
  theme: FloorTheme;
  /** The floor's colour, for its edge glow. */
  accent: string;
}

/** `amount` of `colour` mixed into `base`, as #rrggbb. */
export function mix(base: string, colour: string, amount: number): string {
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(base, i) * (1 - amount) + ch(colour, i) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** The warm colour of every light pool. */
export const LIGHT_COLOUR = '#ffd9a0';
/** How far an unowned chair is pushed in under its desk. */
export const TUCK = 0.3;

const MODEL: Partial<Record<PieceKind, InteriorName>> = {
  'window-seat': 'armchair', arcade: 'arcade-cabinet', pinball: 'pinball-table', 'coffee-bar': 'coffee-counter',
  'hiring-desk': 'desk', 'office-chair': 'chair', plant: 'plant-large',
};
const WALL_MODEL: Record<WallKind, InteriorName> = {
  window: 'window-wide', art: 'art-frame', clock: 'clock', neon: 'neon-sign', 'feature-wall': 'feature-wall',
  'key-board': 'key-board', 'project-board': 'project-board',
  blackboard: 'wall-blackboard', 'swatch-wall': 'wall-swatch-wall', 'pin-board': 'wall-pin-board',
  'build-wall': 'wall-build-wall', 'sprint-board': 'wall-sprint-board', screen: 'wall-screen',
  'ticker-tape': 'wall-ticker-tape', 'vault-door': 'wall-vault-door', 'first-aid-sign': 'wall-first-aid-sign',
  'wall-cabinet': 'wall-cabinet',
  backdrop: 'wall-backdrop', 'foam-panel': 'wall-foam-panel', 'on-air-sign': 'wall-on-air-sign',
};
/** Pieces whose model is one unit long and is stretched along the piece's run (its area's long side). */
/** Pieces whose model is stretched along their area's long side instead of turned by their facing. */
export const STRETCHED: ReadonlySet<PieceKind> = new Set(['glass-wall', 'desk-corner', 'curtain', 'low-shelf', 'partition-panel', 'cubicle-panel', 'planter-box']);
const LIGHT_MODEL: Record<Light['kind'], InteriorName> = { pendant: 'pendant', 'floor-lamp': 'floor-lamp', chandelier: 'chandelier' };
/** The theme feature's models and their offsets along the feature's length. */
const FEATURE: Record<FeatureProp, Array<[InteriorName, number]>> = {
  server: [['server', -0.52], ['server', 0.52]],
  easel: [['easel', -0.6], ['easel', 0.6]],
  board: [['chart-board', 0]],
  meeting: [['whiteboard', 0]],
  shelf: [['bookshelf', 0]],
};

const MAIN_IS_ACCENT: ReadonlySet<string> = new Set(['sofa', 'stool', 'armchair', 'window-seat', 'ottoman', 'vr-pad', 'waiting-bench', 'pouf']);
// The beanbag kept PR A's accent2 when PR B moved its colour onto `main`, so Engineering's beanbags are unchanged.
const MAIN_IS_ACCENT2: ReadonlySet<string> = new Set(['desk', 'chair', 'office-chair', 'hiring-desk', 'island', 'arcade', 'pinball', 'coffee-bar', 'beanbag']);

/** The theme colours for a model's tinted materials (spec "Colour roles"). */
/** A piece tint's colour on this theme: a theme accent, or the fixed colour itself. */
const tintColour = (tint: PieceTint, theme: FloorTheme): string => (tint === 'accent' || tint === 'accent2' ? theme[tint] : tint);

export function tintsFor(kind: PieceKind | 'rug' | WallKind, theme: FloorTheme): Record<string, string> {
  const t: Record<string, string> = { accent: theme.accent, accent2: theme.accent2, rug: theme.rug, rug_border: theme.rugBorder };
  if (MAIN_IS_ACCENT.has(kind)) t.main = theme.accent;
  else if (MAIN_IS_ACCENT2.has(kind)) t.main = theme.accent2;
  return t;
}

const OPPOSITE: Record<Facing, Facing> = { up: 'down', down: 'up', left: 'right', right: 'left' };
/** One tile step the way a facing looks. */
const STEP: Record<Facing, { x: number; y: number }> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
/**
 * The model each desk kind draws. Kinds whose models come in a later floors PR draw today's desk until then.
 */
const DESK_MODEL: Record<DeskModel, InteriorName> = {
  desk: 'desk', 'reading-desk': 'reading-desk', 'bench-desk': 'bench-desk', 'trading-desk': 'trading-desk',
  'battle-desk': 'battle-desk', 'clinic-desk': 'clinic-desk', 'lab-bench': 'lab-bench', 'console-desk': 'console-desk',
};
/** The chair each desk kind seats its agent on, and its colour where the board draws one (PR B Ruling 2). */
const DESK_CHAIR: Record<DeskModel, { name: InteriorName; main?: PieceTint }> = {
  desk: { name: 'chair' }, 'reading-desk': { name: 'chair' }, 'bench-desk': { name: 'chair' },
  'trading-desk': { name: 'chair', main: '#5a3a26' }, 'battle-desk': { name: 'gaming-chair' },
  'clinic-desk': { name: 'chair', main: 'accent' }, 'lab-bench': { name: 'chair', main: 'accent' },
  'console-desk': { name: 'chair' },
};
const DESK_NAMES: ReadonlySet<InteriorName> = new Set(Object.values(DESK_MODEL));
/** Whether a placed model is a station's desk. */
export const isDeskModel = (name: InteriorName): boolean => DESK_NAMES.has(name);
/** How far apart a two-screen desk's screens stand, along the desk's long side. */
const SCREEN_GAP = 0.8;
const centre = (a: { x: number; y: number; w: number; h: number }): { x: number; y: number } => ({ x: a.x + a.w / 2, y: a.y + a.h / 2 });

/** A desk and a chair at a station; the chair at its seat when owned, tucked toward the desk when not. */
function stationPieces(s: Station, theme: FloorTheme): PlacedPiece[] {
  const yaw = facingYaw(OPPOSITE[s.facing]);
  const tuck = s.agentId === null ? TUCK : 0;
  const step = STEP[s.facing];
  const deskTints = tintsFor('desk', theme);
  // Battle stations alternate their glow: odd numbers in the accent, even in accent2 (PR B Ruling 8).
  if (s.model === 'battle-desk' && s.number % 2 === 0) deskTints.accent = theme.accent2;
  const chair = DESK_CHAIR[s.model];
  const chairTints = tintsFor('chair', theme);
  if (chair.main) chairTints.main = tintColour(chair.main, theme);
  // The gaming chair carries the station's glow disc, so it alternates with its desk.
  if (s.model === 'battle-desk') chairTints.accent = deskTints.accent;
  return [
    { name: DESK_MODEL[s.model], ...centre(s.deskArea), yaw, tints: deskTints, size: null },
    { name: chair.name, x: s.seat.x + step.x * tuck, y: s.seat.y + step.y * tuck, yaw, tints: chairTints, size: null },
  ];
}

/**
 * The monitor panels of an owned desk, from KIT_SCREEN turned by the desk's yaw; a two-screen desk's sit
 * SCREEN_GAP apart along its long side (across the facing). Keyed `${agentId}:${k}`.
 */
function screensOf(s: Station): Array<Placed & { agentId: number; key: string }> {
  const yaw = facingYaw(OPPOSITE[s.facing]);
  const c = centre(s.deskArea);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const step = STEP[s.facing];
  const offsets = s.screens === 2 ? [-SCREEN_GAP / 2, SCREEN_GAP / 2] : [0];
  return offsets.map((o, k) => ({
    agentId: s.agentId!,
    key: `${s.agentId}:${k}`,
    // Across the facing: x for up and down desks, y for sideways ones.
    x: c.x + KIT_SCREEN.x * cos + KIT_SCREEN.z * sin + (step.x === 0 ? o : 0),
    y: c.y - KIT_SCREEN.x * sin + KIT_SCREEN.z * cos + (step.y === 0 ? o : 0),
    yaw,
  }));
}

/** A plan piece's models: the feature may be several. */
/** The interior model a piece kind is drawn with. */
export const pieceModel = (kind: PieceKind): InteriorName => MODEL[kind] ?? (kind as InteriorName);

function piecesOf(p: Piece, theme: FloorTheme): PlacedPiece[] {
  const c = centre(p.area);
  const yaw = facingYaw(p.facing);
  const tints = tintsFor(p.kind, theme);
  if (p.tint) tints.main = tintColour(p.tint, theme);
  if (p.kind === 'feature') {
    // Along the area's long side.
    const alongX = p.area.w >= p.area.h;
    return FEATURE[theme.feature].map(([name, off]) =>
      ({ name, x: c.x + (alongX ? off : 0), y: c.y + (alongX ? 0 : off), yaw, tints, size: null }));
  }
  const name = pieceModel(p.kind);
  const size = STRETCHED.has(p.kind)
    ? { w: Math.max(p.area.w, p.area.h), d: Math.min(p.area.w, p.area.h) }
    : null;
  // A stretched piece runs along its area's long side, whatever its facing.
  const runYaw = size === null ? yaw : (p.area.w >= p.area.h ? 0 : Math.PI / 2);
  return [{ name, ...c, yaw: runYaw, tints, size }];
}

/** Where a wall piece hangs: on the wall's inner face, facing into the room. */
function wallPieceOf(w: WallPiece, floor: FloorMap, theme: FloorTheme): PlacedWall {
  const mid = (w.from + w.to) / 2;
  const at: Record<Side, [number, number, Facing]> = {
    north: [mid, 1, 'down'], south: [mid, floor.height - 1, 'up'],
    west: [1, mid, 'right'], east: [floor.width - 1, mid, 'left'],
  };
  const [x, y, facing] = at[w.side];
  const name: InteriorName = w.kind === 'neon' && w.shape ? `neon-${w.shape}` : WALL_MODEL[w.kind];
  return { name, side: w.side, x, y, yaw: facingYaw(facing), along: w.to - w.from, bottom: w.bottom, tints: tintsFor(w.kind, theme) };
}

/** One floor of the building, seen at quarter turn `turn`: its two near walls low, wall pieces only on far walls. */
export function floorParts(floor: FloorMap, opts: { turn: number; theme?: FloorTheme }): FloorParts {
  const theme = opts.theme ?? themeFor(floor);
  const plan = floor.plan;
  const near = nearSides(opts.turn);
  const northFar = !near.includes('north');
  const sidesOf = (x: number, y: number): Side[] => {
    const s: Side[] = [];
    if (y === 0) s.push('north');
    if (y === floor.height - 1) s.push('south');
    if (x === 0) s.push('west');
    if (x === floor.width - 1) s.push('east');
    return s;
  };

  const floors: FloorParts['floors'] = plan.zones.map((z) => ({ ...z.area, color: theme[z.role] }));
  const walls: WallBlock[] = [];
  for (let y = 0; y < floor.height; y++) {
    for (let x = 0; x < floor.width; x++) {
      const k = floor.tiles[y * floor.width + x];
      if (k === 'door') floors.push({ x, y, w: 1, h: 1, color: theme.floorWork });
      else if (k === 'wall') {
        const sides = sidesOf(x, y);
        walls.push({ rect: { x, y, w: 1, h: 1 }, near: sides.length > 0 && sides.every((s) => near.includes(s)) });
      }
    }
  }

  const rugs: PlacedPiece[] = plan.rugs.map((r) => ({
    name: r.shape === 'round' ? 'round-rug' : 'rug', ...centre(r.area), yaw: 0,
    tints: tintsFor('rug', theme), size: { w: r.area.w, d: r.area.h },
  }));
  const pieces = [
    ...plan.pieces.flatMap((p) => piecesOf(p, theme)),
    ...floor.stations.flatMap((s) => stationPieces(s, theme)),
  ];
  const placed = (kind: PieceKind): Placed | null => {
    const p = plan.pieces.find((x) => x.kind === kind);
    return p ? { ...centre(p.area), yaw: facingYaw(p.facing) } : null;
  };

  return {
    floors,
    walls,
    wallColour: theme.wall,
    rugs,
    pieces,
    wallPieces: plan.wall.filter((w) => !near.includes(w.side)).map((w) => wallPieceOf(w, floor, theme)),
    lift: northFar ? { x: floor.lift.x + 0.5, y: 1, yaw: 0 } : null,
    liftLintel: northFar ? { rect: { x: floor.lift.x, y: floor.lift.y, w: 1, h: 1 }, bottom: LIFT_DOOR_H, top: WALL_HIGH } : null,
    screens: floor.stations.filter((s) => s.agentId !== null).flatMap(screensOf),
    lights: plan.lights.map((l) => ({ ...l, colour: LIGHT_COLOUR })),
    hiringDesk: placed('hiring-desk'),
    board: placed('credenza'),
    theme,
    accent: normaliseColour(floor.color, FALLBACK_COLOUR),
  };
}

/** The model drawn for each light. */
export const lightModel = (l: Light): InteriorName => LIGHT_MODEL[l.kind];
