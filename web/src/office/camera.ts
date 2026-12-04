/**
 * The isometric camera. A Cam centres on a floor point in tiles; zoom is screen px per world unit. "Zoom-1 screen"
 * units are those of iso.project. Screen points are CSS pixels relative to the canvas top-left.
 */
import { floorAt, outline, project, WALL_HIGH, type Bounds, type ScreenPt, type WorldPt } from './iso';
import type { Pt, TileRect } from './tiles';

export const ZOOMS = [16, 24, 36, 54, 80] as const;
export const GLIDE_MS = 600;
export interface View { width: number; height: number }
/** The floor point at the view centre, in tiles. */
export interface Cam { cx: number; cy: number; zoom: number }
/** Tiles. */
export interface MapSize { w: number; h: number }

const centreOf = (cam: Cam): ScreenPt => project({ x: cam.cx, y: cam.cy, h: 0 });
const camAt = (s: ScreenPt, zoom: number): Cam => {
  const f = floorAt(s);
  return { cx: f.x, cy: f.y, zoom };
};
const officeOutline = (size: MapSize): Bounds => outline({ x: 0, y: 0, w: size.w, h: size.h }, WALL_HIGH);

/**
 * Keeps the centre inside the office outline. `covered` is the screen width the agent panel covers on the right (0 when
 * closed): the view is framed half of it further right then (framedBeside), so the centre may go that much past the right edge.
 */
export function clampCam(cam: Cam, size: MapSize, covered = 0): Cam {
  const b = officeOutline(size), s = centreOf(cam);
  const x = Math.min(b.maxX + covered / 2 / cam.zoom, Math.max(b.minX, s.x));
  const y = Math.min(b.maxY, Math.max(b.minY, s.y));
  return x === s.x && y === s.y ? cam : camAt({ x, y }, cam.zoom);
}

const largestFit = (b: Bounds, view: View): number | null => {
  for (let i = ZOOMS.length - 1; i >= 0; i--) {
    if ((b.maxX - b.minX) * ZOOMS[i] <= view.width && (b.maxY - b.minY) * ZOOMS[i] <= view.height) return ZOOMS[i];
  }
  return null;
};

const centreCam = (b: Bounds, zoom: number): Cam => camAt({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, zoom);

/** `lobbyCentre` is a floor point in tiles. */
export function overview(size: MapSize, view: View, lobbyCentre: Pt): Cam {
  const b = officeOutline(size);
  const zoom = largestFit(b, view);
  if (zoom === null) return clampCam({ cx: lobbyCentre.x, cy: lobbyCentre.y, zoom: ZOOMS[0] }, size);
  return clampCam(centreCam(b, zoom), size);
}

export function frameRect(rect: TileRect, view: View, size: MapSize): Cam {
  const b = outline({ x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 }, WALL_HIGH);
  return clampCam(centreCam(b, largestFit(b, view) ?? ZOOMS[0]), size);
}

export function toScreen(cam: Cam, view: View, p: WorldPt): ScreenPt {
  const s = project(p), c = centreOf(cam);
  return { x: (s.x - c.x) * cam.zoom + view.width / 2, y: (s.y - c.y) * cam.zoom + view.height / 2 };
}

/** The floor point (h = 0) under a screen point. */
export function toFloor(cam: Cam, view: View, s: ScreenPt): Pt {
  const c = centreOf(cam);
  return floorAt({ x: c.x + (s.x - view.width / 2) / cam.zoom, y: c.y + (s.y - view.height / 2) / cam.zoom });
}

/** The index of the zoom level nearest `zoom` (a glide cut short leaves the zoom between levels). */
const nearestLevel = (zoom: number): number => {
  let best = 0;
  for (let i = 1; i < ZOOMS.length; i++) if (Math.abs(ZOOMS[i] - zoom) < Math.abs(ZOOMS[best] - zoom)) best = i;
  return best;
};

/** One zoom level in (`dir` 1) or out (-1), keeping the floor point under `at` still. Steps from the nearest level. */
export function zoomAt(cam: Cam, view: View, at: ScreenPt, dir: 1 | -1, size: MapSize, covered = 0): Cam {
  const i = nearestLevel(cam.zoom);
  const next = Math.min(ZOOMS.length - 1, Math.max(0, i + dir));
  const zoom = ZOOMS[next];
  if (zoom === cam.zoom) return cam;
  const p = project({ ...toFloor(cam, view, at), h: 0 });
  return clampCam(camAt({ x: p.x - (at.x - view.width / 2) / zoom, y: p.y - (at.y - view.height / 2) / zoom }, zoom), size, covered);
}

/** `dx`, `dy` are a screen drag delta: dragging the content right moves the centre left. */
export function panBy(cam: Cam, dx: number, dy: number, _view: View, size: MapSize, covered = 0): Cam {
  const c = centreOf(cam);
  return clampCam(camAt({ x: c.x - dx / cam.zoom, y: c.y - dy / cam.zoom }, cam.zoom), size, covered);
}

export interface Glide { from: Cam; to: Cam; start: number }

const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function glideAt(g: Glide, now: number): { cam: Cam; done: boolean } {
  const t = (now - g.start) / GLIDE_MS;
  if (t >= 1) return { cam: g.to, done: true };
  if (t <= 0) return { cam: g.from, done: false };
  const e = easeInOutCubic(t);
  const l = (a: number, b: number): number => a + (b - a) * e;
  return { cam: { cx: l(g.from.cx, g.to.cx), cy: l(g.from.cy, g.to.cy), zoom: l(g.from.zoom, g.to.zoom) }, done: false };
}

/** The agent panel's width (Tailwind max-w-md); it overlays the right of the map while it is open. */
export const AGENT_PANEL_PX = 448;
/** With less than this left uncovered, the panel is treated as covering everything and the whole view is framed. */
const MIN_UNCOVERED_PX = 320;

/** The pixels on the right of the view the agent panel covers, as far as framing is concerned. */
export const coveredWidth = (viewWidth: number, panelOpen: boolean): number =>
  panelOpen && viewWidth - AGENT_PANEL_PX >= MIN_UNCOVERED_PX ? AGENT_PANEL_PX : 0;

const shiftRight = (cam: Cam, covered: number, sign: 1 | -1): Cam => {
  const c = centreOf(cam);
  return camAt({ x: c.x + sign * covered / 2 / cam.zoom, y: c.y }, cam.zoom);
};

/**
 * The camera moved sideways for the agent panel opening (`open`) or closing, keeping the zoom: the centre goes right
 * (or back left) by half the covered width, so what was in the middle of the view is in the middle of the uncovered
 * part. Nothing moves when the panel covers nothing (`covered` 0: the view is too narrow to frame beside it).
 */
export function shiftForPanel(cam: Cam, covered: number, open: boolean, size: MapSize): Cam {
  if (covered <= 0) return cam;
  return clampCam(shiftRight(cam, covered, open ? 1 : -1), size, open ? covered : 0);
}

/**
 * `frame` (overview or frameRect) fitted to the part of the view left of a `covered`-pixel strip on the right, with
 * the centre moved right by half the strip so the framed content sits in the middle of the uncovered part.
 */
export function framedBeside(view: View, covered: number, frame: (v: View) => Cam): Cam {
  if (covered <= 0) return frame(view);
  return shiftRight(frame({ width: view.width - covered, height: view.height }), covered, 1);
}
