import type { Rect } from './layout';

/** The overview's pitch (radians above the floor). */
export const PITCH = Math.PI / 4;
/** Dragging rotates the view (yaw) up to this far either way. */
export const MAX_YAW = Math.PI / 4;
/** Zoom limits, as multiples of the distance that frames the current view (the overview or a room). */
export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 2;
export const FOV = 45;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const clampYaw = (yaw: number): number => clamp(yaw, -MAX_YAW, MAX_YAW);
export const clampZoom = (zoom: number): number => clamp(zoom, ZOOM_MIN, ZOOM_MAX);

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Labels and figures stand up to this high above the floor; framing keeps them in view too. */
const FRAME_HEIGHT = 2;

/**
 * The distance from the rect's centre at which a camera at the overview pitch (no yaw) sees the whole rect and
 * everything standing on it up to FRAME_HEIGHT, with a small margin. `fovDeg` is the vertical field of view and
 * `aspect` is width / height. For each corner, solve |side| <= depth * tan(half-angle) along both screen axes.
 */
export function frameDistance(rect: Rect, fovDeg: number, aspect: number): number {
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  const sin = Math.sin(PITCH);
  const cos = Math.cos(PITCH);
  let dist = 0;
  for (const x of [-rect.width / 2, rect.width / 2]) {
    // World z runs toward the camera; the floor plan's z runs away from it.
    for (const z of [-rect.depth / 2, rect.depth / 2]) {
      for (const y of [0, FRAME_HEIGHT]) {
        const back = y * sin + z * cos; // along the direction from the target to the camera
        const up = y * cos - z * sin; // along the camera's up
        dist = Math.max(dist, back + Math.abs(x) / tanH, back + Math.abs(up) / tanV);
      }
    }
  }
  return dist * 1.08;
}
