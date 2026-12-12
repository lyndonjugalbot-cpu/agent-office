/**
 * The floor plan turned into placed 3D pieces. Pure: no three.js, so it can be unit-tested.
 * World units are tiles: a Placed point (x, y) is world (x, 0, y); yaw turns a model that faces +z (iso.ts).
 */
import { FALLBACK_COLOUR, normaliseColour } from '../colour';
import { facingYaw, nearSides, WALL_HIGH, type Side } from '../iso';
import type { DeskMap, FloorMap } from '../layout';
import { themeFor, type FloorTheme } from '../theme';
import { FLOOR_W, type Pt, type TileKind, type TileRect } from '../tiles';

export interface Placed { x: number; y: number; yaw: number }

export const FLOOR_COLOUR = '#d4d8de';
/** Where the screen and keyboard stand across the desk's depth, from its back edge (desk.y). */
export const SCREEN_DEPTH = 0.38, KEYBOARD_DEPTH = 0.62;

const FLOOR_LIKE: ReadonlySet<TileKind> = new Set(['floor', 'door', 'desk', 'chair', 'furniture']);

/** `amount` of `colour` mixed into `base`, as #rrggbb. */
export function mix(base: string, colour: string, amount: number): string {
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(base, i) * (1 - amount) + ch(colour, i) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const inRect = (r: TileRect, x: number, y: number): boolean => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const centreOf = (r: TileRect, yaw = 0): Placed => ({ x: r.x + r.w / 2, y: r.y + r.h / 2, yaw });
const tileCentre = (p: Pt, yaw = 0): Placed => ({ x: p.x + 0.5, y: p.y + 0.5, yaw });

type DeskParts = Pick<FloorParts, 'desks' | 'screens' | 'keyboards' | 'chairs'>;

/** A desk, its screen and keyboard, and its chair for each desk. */
function deskParts(at: readonly DeskMap[], sitting: boolean): DeskParts {
  const out: DeskParts = { desks: [], screens: [], keyboards: [], chairs: [] };
  for (const { agentId, desk, chair } of at) {
    const column = chair.x + 0.5;
    out.desks.push({ agentId, ...centreOf(desk) });
    out.screens.push({ agentId, x: column, y: desk.y + SCREEN_DEPTH, yaw: 0 });
    out.keyboards.push({ x: column, y: desk.y + KEYBOARD_DEPTH, yaw: 0 });
    // The chair's back faces the camera; without a sit clip it is pushed back so the standing figure isn't inside it.
    out.chairs.push({ agentId, x: column, y: chair.y + 0.5 + (sitting ? 0 : 0.5), yaw: facingYaw('up') });
  }
  return out;
}

/** The lift door's frame height (models.tsx LiftDoor). */
export const LIFT_DOOR_H = 2.1;
/** A wall piece over a tile from height `bottom` to `top`. */
export interface Lintel { rect: TileRect; bottom: number; top: number }

/** A wall tile of a floor: drawn WALL_LOW when near (on the camera's side), else WALL_HIGH. */
export interface WallBlock { rect: TileRect; near: boolean }
export interface FloorParts {
  floors: Array<{ x: number; y: number; color: string }>;
  walls: WallBlock[];
  /** Only while the north wall is far. */
  windows: Placed[];
  /** Null while the north wall is near. */
  lift: Placed | null;
  /** The wall over the lift door, from the door's top to the wall's; null with the lift. */
  liftLintel: Lintel | null;
  desks: Array<Placed & { agentId: number }>;
  screens: Array<Placed & { agentId: number }>;
  keyboards: Placed[];
  chairs: Array<Placed & { agentId: number }>;
  plants: Placed[];
  sofas: Placed[];
  coffee: Placed; water: Placed;
  hiringDesk: Placed | null; board: Placed | null;
  /** The floor's designed interior theme (walls, floors, rug, art, feature). */
  theme: FloorTheme;
  /** Rugs: a border rect with an inner field, flat on the floor. */
  rugs: Array<{ rect: TileRect; color: string; border: string }>;
  /** Framed pictures on the back wall (only while it is far): centre x, height, size, colour. */
  wallArt: Array<{ x: number; h: number; w: number; ph: number; color: string }>;
  /** Pendant lamps hanging over the work area and break corner. */
  lamps: Placed[];
  /** The themed feature piece and the meeting table, as tile rects. */
  feature: TileRect | null;
  meetingTable: TileRect | null;
  /** Where the evening's warm light pools lie: each desk and the break corner, or the lobby's desk, board and sofas. */
  pools: Placed[];
  /** The floor's colour, for its edge glow. */
  accent: string;
}

/** One floor of the building, seen at quarter turn `turn`: its two near walls low, the back-wall pieces only while it stands. */
export function floorParts(floor: FloorMap, opts: { sitting: boolean; turn: number }): FloorParts {
  const near = nearSides(opts.turn);
  const northFar = !near.includes('north');
  const theme = themeFor(floor);
  const sidesOf = (x: number, y: number): Side[] => {
    const s: Side[] = [];
    if (y === 0) s.push('north');
    if (y === floor.height - 1) s.push('south');
    if (x === 0) s.push('west');
    if (x === floor.width - 1) s.push('east');
    return s;
  };

  const floors: FloorParts['floors'] = [];
  const walls: WallBlock[] = [];
  for (let y = 0; y < floor.height; y++) {
    for (let x = 0; x < floor.width; x++) {
      const k = floor.tiles[y * floor.width + x];
      if (FLOOR_LIKE.has(k)) {
        const base = floor.work && inRect(floor.work, x, y) ? theme.floorWork
          : floor.breakCorner && inRect(floor.breakCorner, x, y) ? theme.floorBreak
          : x === 14 && floor.kind === 'department' ? theme.corridor
          : theme.floorWork;
        // A subtle checker so big floors read as designed, not flat.
        floors.push({ x, y, color: (x + y) % 2 === 0 ? base : mix(base, '#ffffff', 0.05) });
      } else if (k === 'wall') {
        const sides = sidesOf(x, y);
        walls.push({ rect: { x, y, w: 1, h: 1 }, near: sides.length > 0 && sides.every((s) => near.includes(s)) });
      }
    }
  }

  // The break corner's pieces face into the room.
  const facingIn = (p: Pt): Placed => tileCentre(p, facingYaw(p.x < FLOOR_W / 2 ? 'right' : 'left'));
  const hiringDesk = floor.hiringDesk ? centreOf(floor.hiringDesk) : null;
  const board = floor.projectBoard ? centreOf(floor.projectBoard) : null;
  const sofas = floor.sofas.map((s) => centreOf(s, facingYaw('up')));
  const desk = deskParts(floor.desks, opts.sitting);
  const pools: Placed[] = floor.hiringDesk || floor.projectBoard
    ? [hiringDesk, board, ...sofas].filter((p): p is Placed => p !== null)
    : [...desk.desks.map(({ x, y, yaw }) => ({ x, y, yaw })), ...(floor.breakCorner ? [centreOf(floor.breakCorner)] : [])];
  return {
    floors,
    walls,
    // On the back wall's south face (y = 1).
    windows: northFar ? floor.windows.map((w) => ({ x: w.x + 0.5, y: 1, yaw: 0 })) : [],
    lift: northFar ? { x: floor.lift.x + 0.5, y: 1, yaw: 0 } : null,
    liftLintel: northFar ? { rect: { x: floor.lift.x, y: floor.lift.y, w: 1, h: 1 }, bottom: LIFT_DOOR_H, top: WALL_HIGH } : null,
    ...desk,
    plants: floor.plants.map((p) => tileCentre(p)),
    sofas,
    coffee: facingIn(floor.coffee),
    water: facingIn(floor.water),
    hiringDesk,
    board,
    theme,
    rugs: floor.kind === 'lobby'
      ? [{ rect: { x: 7, y: 6, w: 8, h: 5 }, color: theme.rug, border: theme.rugBorder },
         { rect: { x: 4, y: 12, w: 4, h: 2 }, color: theme.rug, border: theme.rugBorder },
         { rect: { x: 14, y: 12, w: 4, h: 2 }, color: theme.rug, border: theme.rugBorder }]
      : [{ rect: { x: 1, y: 2, w: 13, h: 10 }, color: theme.rug, border: theme.rugBorder },
         { rect: { x: 15, y: 7, w: 6, h: 7 }, color: theme.rug, border: theme.rugBorder }],
    wallArt: northFar ? theme.art.map((color, i) => ({
      x: floor.kind === 'lobby' ? 3.5 + i * 1.6 : 3.5 + i * 1.6,
      h: 1.55, w: 1.15, ph: 0.95, color,
    })) : [],
    lamps: floor.kind === 'lobby'
      ? [{ x: 7, y: 8, yaw: 0 }, { x: 15, y: 8, yaw: 0 }, { x: 11, y: 12, yaw: 0 }]
      : [{ x: 7, y: 6, yaw: 0 }, { x: 18, y: 9, yaw: 0 }, { x: 17.5, y: 3.5, yaw: 0 }],
    feature: floor.feature,
    meetingTable: floor.meetingTable,
    pools,
    accent: normaliseColour(floor.color, FALLBACK_COLOUR),
  };
}
