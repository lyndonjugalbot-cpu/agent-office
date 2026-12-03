/** Map points are art pixels; screen points are CSS pixels relative to the canvas top-left. */
import { TILE } from './tiles';

export const ZOOMS = [0.5, 1, 2, 3, 4] as const;
export const GLIDE_MS = 600;
export interface View { width: number; height: number }
/** The map point at the view centre. */
export interface Cam { cx: number; cy: number; zoom: number }
/** Art pixels: map.width * TILE, map.height * TILE. */
export interface MapSize { w: number; h: number }
interface Pt { x: number; y: number }
interface Rect { x: number; y: number; w: number; h: number }

/**
 * Keeps the centre on the map. `covered` is the screen width the agent panel covers on the right (0 when closed):
 * the view is framed half of it further right then (framedBeside), so the centre may go that much past the right edge.
 */
export function clampCam(cam: Cam, size: MapSize, covered = 0): Cam {
  const right = size.w + covered / 2 / cam.zoom;
  return { cx: Math.min(right, Math.max(0, cam.cx)), cy: Math.min(size.h, Math.max(0, cam.cy)), zoom: cam.zoom };
}

const largestFit = (w: number, h: number, view: View): number | null => {
  for (let i = ZOOMS.length - 1; i >= 0; i--) {
    if (w * ZOOMS[i] <= view.width && h * ZOOMS[i] <= view.height) return ZOOMS[i];
  }
  return null;
};

export function overview(size: MapSize, view: View, lobbyCentre: Pt): Cam {
  const zoom = largestFit(size.w, size.h, view);
  if (zoom === null) return clampCam({ cx: lobbyCentre.x, cy: lobbyCentre.y, zoom: 0.5 }, size);
  return clampCam({ cx: size.w / 2, cy: size.h / 2, zoom }, size);
}

export function frameRect(rect: Rect, view: View, size: MapSize): Cam {
  const zoom = largestFit(rect.w + 2 * TILE, rect.h + 2 * TILE, view) ?? ZOOMS[0];
  return clampCam({ cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2, zoom }, size);
}

export function toScreen(cam: Cam, view: View, p: Pt): Pt {
  return { x: (p.x - cam.cx) * cam.zoom + view.width / 2, y: (p.y - cam.cy) * cam.zoom + view.height / 2 };
}

export function toMap(cam: Cam, view: View, s: Pt): Pt {
  return { x: (s.x - view.width / 2) / cam.zoom + cam.cx, y: (s.y - view.height / 2) / cam.zoom + cam.cy };
}

/** The index of the zoom level nearest `zoom` (a glide cut short leaves the zoom between levels). */
const nearestLevel = (zoom: number): number => {
  let best = 0;
  for (let i = 1; i < ZOOMS.length; i++) if (Math.abs(ZOOMS[i] - zoom) < Math.abs(ZOOMS[best] - zoom)) best = i;
  return best;
};

/** One zoom level in (`dir` 1) or out (-1), keeping the map point under `at` still. Steps from the nearest level. */
export function zoomAt(cam: Cam, view: View, at: Pt, dir: 1 | -1, size: MapSize, covered = 0): Cam {
  const i = nearestLevel(cam.zoom);
  const next = Math.min(ZOOMS.length - 1, Math.max(0, i + dir));
  const zoom = ZOOMS[next];
  if (zoom === cam.zoom) return cam;
  const p = toMap(cam, view, at);
  return clampCam({
    cx: p.x - (at.x - view.width / 2) / zoom,
    cy: p.y - (at.y - view.height / 2) / zoom,
    zoom,
  }, size, covered);
}

/** `dx`, `dy` are a screen drag delta: dragging the content right moves the centre left. */
export function panBy(cam: Cam, dx: number, dy: number, _view: View, size: MapSize, covered = 0): Cam {
  return clampCam({ cx: cam.cx - dx / cam.zoom, cy: cam.cy - dy / cam.zoom, zoom: cam.zoom }, size, covered);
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

/** Round the centre so cx * zoom * dpr is a whole number (crisp pixels). */
export function snapCam(cam: Cam, dpr: number): Cam {
  const k = cam.zoom * dpr;
  return { cx: Math.round(cam.cx * k) / k, cy: Math.round(cam.cy * k) / k, zoom: cam.zoom };
}

/** The agent panel's width (Tailwind max-w-md); it overlays the right of the map while it is open. */
export const AGENT_PANEL_PX = 448;
/** With less than this left uncovered, the panel is treated as covering everything and the whole view is framed. */
const MIN_UNCOVERED_PX = 320;

/** The pixels on the right of the view the agent panel covers, as far as framing is concerned. */
export const coveredWidth = (viewWidth: number, panelOpen: boolean): number =>
  panelOpen && viewWidth - AGENT_PANEL_PX >= MIN_UNCOVERED_PX ? AGENT_PANEL_PX : 0;

/**
 * The camera moved sideways for the agent panel opening (`open`) or closing, keeping the zoom: the centre goes right
 * (or back left) by half the covered width, so what was in the middle of the view is in the middle of the uncovered
 * part. Nothing moves when the panel covers nothing (`covered` 0: the view is too narrow to frame beside it).
 */
export function shiftForPanel(cam: Cam, covered: number, open: boolean, size: MapSize): Cam {
  if (covered <= 0) return cam;
  const dx = covered / 2 / cam.zoom;
  return clampCam({ ...cam, cx: cam.cx + (open ? dx : -dx) }, size, open ? covered : 0);
}

/**
 * `frame` (overview or frameRect) fitted to the part of the view left of a `covered`-pixel strip on the right, with
 * the centre moved right by half the strip so the framed content sits in the middle of the uncovered part.
 */
export function framedBeside(view: View, covered: number, frame: (v: View) => Cam): Cam {
  if (covered <= 0) return frame(view);
  const c = frame({ width: view.width - covered, height: view.height });
  return { ...c, cx: c.cx + covered / 2 / c.zoom };
}
