/**
 * Isometric view maths. World units are tiles: tile (x, y) is the square from (x, 0, y) to (x + 1, 0, y + 1), so grid y
 * is three.js z. The camera looks from the front-right corner (+x, +z, up). Screen y grows downward.
 */
import type { Pt, TileRect } from './tiles';

export const WALL_HIGH = 2.5, WALL_LOW = 0.3, FIGURE_H = 0.9;
/** The unit vector from the target to the camera: (1, 1, 1) / √3. */
export const CAMERA_DIR: readonly [number, number, number] = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];

/** Tiles, height, tiles. */
export interface WorldPt { x: number; h: number; y: number }
export interface ScreenPt { x: number; y: number }
export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }
/** -y, +y, -x, +x. */
export type Facing = 'up' | 'down' | 'left' | 'right';

const S2 = Math.SQRT2, S6 = Math.sqrt(6), UP = Math.sqrt(2 / 3);

const rotate = (x: number, y: number, turn: number): Pt => {
  const a = turn * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
};

/**
 * Zoom-1 screen offset from the world origin, y down. `turn` is quarter turns (fractional while a turn animates): the
 * floor (x, y) is rotated by turn x 90 degrees about the origin first, so turn 1 shows the floor turned clockwise.
 */
export function project(p: WorldPt, turn = 0): ScreenPt {
  const r = rotate(p.x, p.y, turn);
  return { x: (r.x - r.y) / S2, y: (r.x + r.y) / S6 - p.h * UP };
}

/** The inverse of project at h = 0. */
export function floorAt(s: ScreenPt, turn = 0): Pt {
  const a = s.x * S2, b = s.y * S6; // rotated x - y and x + y
  return rotate((a + b) / 2, (b - a) / 2, -turn);
}

/** Larger is nearer the camera: the rotated x + y. */
export function depth(x: number, y: number, turn = 0): number {
  const r = rotate(x, y, turn);
  return r.x + r.y;
}

/** The unit vector from the target to the three.js camera that draws what project(p, turn) says. turn 0 = CAMERA_DIR. */
export function cameraDir(turn: number): [number, number, number] {
  const a = turn * Math.PI / 2, S3 = Math.sqrt(3);
  return [(Math.cos(a) + Math.sin(a)) / S3, 1 / S3, (Math.cos(a) - Math.sin(a)) / S3];
}

export type Side = 'north' | 'south' | 'west' | 'east';
const NEAR: readonly [Side, Side][] = [['south', 'east'], ['east', 'north'], ['north', 'west'], ['west', 'south']];
/** The two walls nearest the camera at Math.round(turn) mod 4. */
export function nearSides(turn: number): [Side, Side] {
  const [a, b] = NEAR[((Math.round(turn) % 4) + 4) % 4];
  return [a, b];
}

/** Zoom-1 screen bounds of the box over `rect` from height 0 to `height`. */
export function outline(rect: TileRect, height: number, turn = 0): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const x of [rect.x, rect.x + rect.w]) for (const y of [rect.y, rect.y + rect.h]) for (const h of [0, height]) {
    const p = project({ x, y, h }, turn);
    b.minX = Math.min(b.minX, p.x); b.maxX = Math.max(b.maxX, p.x);
    b.minY = Math.min(b.minY, p.y); b.maxY = Math.max(b.maxY, p.y);
  }
  return b;
}

/** Yaw (radians, about +y) turning a model that faces +z toward `f`. */
export function facingYaw(f: Facing): number {
  return f === 'down' ? 0 : f === 'right' ? Math.PI / 2 : f === 'up' ? Math.PI : -Math.PI / 2;
}
