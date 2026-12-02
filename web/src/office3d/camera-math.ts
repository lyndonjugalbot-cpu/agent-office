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

/** Where the camera looks (floor-plan x, z), how far back it frames that view, and the owner's turn and zoom on top. */
export interface CameraPose { x: number; z: number; dist: number; yaw: number; zoom: number }

/** A view as it was framed: straight on (yaw 0) at zoom 1. Overview and every room focus fly here. */
export const framedPose = (x: number, z: number, dist: number): CameraPose => ({ x, z, dist, yaw: 0, zoom: 1 });

/** Writes the pose blended `k` (0..1) of the way from `from` to `to` into `out`, and returns `out`. */
export function lerpPose(from: CameraPose, to: CameraPose, k: number, out: CameraPose): CameraPose {
  out.x = from.x + (to.x - from.x) * k;
  out.z = from.z + (to.z - from.z) * k;
  out.dist = from.dist + (to.dist - from.dist) * k;
  out.yaw = from.yaw + (to.yaw - from.yaw) * k;
  out.zoom = from.zoom + (to.zoom - from.zoom) * k;
  return out;
}

/**
 * The camera's world position for a pose, written into `out`: `dist × zoom` from the look-at point, PITCH above the
 * floor and turned by `yaw` (at yaw 0 it sits on the lobby side, world +z). The floor plan's (x, z) is world (x, -z).
 */
export function cameraPosition(p: CameraPose, out: [number, number, number]): [number, number, number] {
  const d = p.dist * p.zoom;
  const flat = d * Math.cos(PITCH);
  out[0] = p.x + flat * Math.sin(p.yaw);
  out[1] = d * Math.sin(PITCH);
  out[2] = -p.z + flat * Math.cos(p.yaw);
  return out;
}

/** The agent panel's width (Tailwind max-w-md); the camera frames the rest of the canvas while it is open. */
export const AGENT_PANEL_PX = 448;
/** Below this much uncovered width the panel is treated as covering everything, and the full canvas is framed. */
const MIN_FRAMED_PX = 320;

/** The pixels on the right that the agent panel covers, as far as framing is concerned. */
export const coveredWidth = (canvasWidth: number, panelOpen: boolean): number =>
  panelOpen && canvasWidth - AGENT_PANEL_PX >= MIN_FRAMED_PX ? AGENT_PANEL_PX : 0;
