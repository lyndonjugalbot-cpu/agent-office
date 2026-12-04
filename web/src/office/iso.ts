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

/** Zoom-1 screen offset from the world origin, y down. */
export function project(p: WorldPt): ScreenPt {
  return { x: (p.x - p.y) / S2, y: (p.x + p.y) / S6 - p.h * UP };
}

/** The inverse of project at h = 0. */
export function floorAt(s: ScreenPt): Pt {
  const a = s.x * S2, b = s.y * S6; // x - y and x + y
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Zoom-1 screen bounds of the box over `rect` from height 0 to `height`. */
export function outline(rect: TileRect, height: number): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const x of [rect.x, rect.x + rect.w]) for (const y of [rect.y, rect.y + rect.h]) for (const h of [0, height]) {
    const p = project({ x, y, h });
    b.minX = Math.min(b.minX, p.x); b.maxX = Math.max(b.maxX, p.x);
    b.minY = Math.min(b.minY, p.y); b.maxY = Math.max(b.maxY, p.y);
  }
  return b;
}

/** Yaw (radians, about +y) turning a model that faces +z toward `f`. */
export function facingYaw(f: Facing): number {
  return f === 'down' ? 0 : f === 'right' ? Math.PI / 2 : f === 'up' ? Math.PI : -Math.PI / 2;
}
