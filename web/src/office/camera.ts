/**
 * The isometric camera. A Cam centres on a floor point in tiles; zoom is screen px per world unit. "Zoom-1 screen"
 * units are those of iso.project. Screen points are CSS pixels relative to the canvas top-left.
 */
import { edgeDistance, inPolygon, nearestOnPolygon } from './island';
import { floorAt, outline, project, WALL_HIGH, type Bounds, type ScreenPt, type WorldPt } from './iso';
import type { Pt, TileRect } from './tiles';

/**
 * Wheel zoom levels. Framing only picks those from FRAME_MIN to FRAME_MAX: the three below are for looking further out
 * by hand, at the land round the building, and the two above for looking closer.
 */
export const ZOOMS = [5, 7, 11, 16, 24, 36, 54, 80, 120, 180] as const;
/** The furthest zoom that overview and frameRect pick, and their fallback when nothing fits. */
export const FRAME_MIN = 16;
/** The closest zoom that overview and frameRect pick. */
const FRAME_MAX = 80;
export const GLIDE_MS = 600;
/** A quarter turn. */
export const TURN_MS = 400;
export interface View { width: number; height: number }
/** The floor point at the view centre, in tiles; `turn` is quarter turns (fractional while a turn animates). */
export interface Cam { cx: number; cy: number; zoom: number; turn: number }
/**
 * Tiles; `x`, `y` are the map's origin (default 0); `top` is the height of the outline: WALL_HIGH for a floor,
 * towerHeight(n) for the building. `tower` is set for the building view only, and switches the clamp to the ground's
 * (clampCam): the map's rect is then the ground and `tower` the tower's footprint.
 */
export interface MapSize {
  x?: number; y?: number; w: number; h: number; top: number; tower?: TileRect;
  /** The building view's ground outline (the island): when set, the clamp keeps the centre over it, not the rect. */
  land?: readonly Pt[];
}

/** 0-3, for the turn a camera rests at. */
export const normaliseTurn = (turn: number): 0 | 1 | 2 | 3 => (((Math.round(turn) % 4) + 4) % 4) as 0 | 1 | 2 | 3;

const centreOf = (cam: Cam): ScreenPt => project({ x: cam.cx, y: cam.cy, h: 0 }, cam.turn);
const camAt = (s: ScreenPt, zoom: number, turn: number): Cam => {
  const f = floorAt(s, turn);
  return { cx: f.x, cy: f.y, zoom, turn };
};
const officeOutline = (size: MapSize, turn: number): Bounds => outline({ x: size.x ?? 0, y: size.y ?? 0, w: size.w, h: size.h }, size.top, turn);

/**
 * Keeps the centre inside the office outline. `covered` is the screen width the agent panel covers on the right (0 when
 * closed): the view is framed half of it further right then (framedBeside), so the centre may go that much past the right edge.
 * The building view (`size.tower` set) is kept on the ground instead (clampToGround).
 */
export function clampCam(cam: Cam, size: MapSize, covered = 0): Cam {
  if (size.tower) return clampToGround(cam, size, size.tower, covered);
  const b = officeOutline(size, cam.turn), s = centreOf(cam);
  const x = Math.min(b.maxX + covered / 2 / cam.zoom, Math.max(b.minX, s.x));
  const y = Math.min(b.maxY, Math.max(b.minY, s.y));
  return x === s.x && y === s.y ? cam : camAt({ x, y }, cam.zoom, cam.turn);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const dist2 = (a: ScreenPt, b: ScreenPt): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const EPS = 1e-9;

/**
 * The building view's clamp. The ground is a diamond on screen, so the box clamp floors use would let the centre reach
 * the empty corners of its screen box. Here the centre's floor point stays on the ground (the island's outline when
 * `land` is set, else the rect), at any turn, or inside
 * the screen box of the tower up to its roof (the pre-street building clamp), so the roof of a tall tower can still be
 * centred at the closest zoom. Outside both, it goes to whichever of the two clamped points is nearer on screen.
 * With the agent panel open the middle of the uncovered part (the centre less half the `covered` width) is what is
 * clamped, then shifted back, as framedBeside and shiftForPanel place it.
 */
function clampToGround(cam: Cam, size: MapSize, tower: TileRect, covered: number): Cam {
  const shift = covered / 2 / cam.zoom, c = centreOf(cam);
  const u = { x: c.x - shift, y: c.y };
  const f = shift === 0 ? { x: cam.cx, y: cam.cy } : floorAt(u, cam.turn);
  const x0 = size.x ?? 0, y0 = size.y ?? 0, x1 = x0 + size.w, y1 = y0 + size.h;
  const land = size.land;
  const inside = land
    ? inPolygon(land, f.x, f.y) || edgeDistance(land, f.x, f.y) <= EPS
    : f.x >= x0 - EPS && f.x <= x1 + EPS && f.y >= y0 - EPS && f.y <= y1 + EPS;
  if (inside) return cam;
  const b = outline(tower, size.top, cam.turn);
  if (u.x >= b.minX - EPS && u.x <= b.maxX + EPS && u.y >= b.minY - EPS && u.y <= b.maxY + EPS) return cam;
  const g = land ? nearestOnPolygon(land, f.x, f.y) : { x: clamp(f.x, x0, x1), y: clamp(f.y, y0, y1) };
  const onGround = project({ x: g.x, y: g.y, h: 0 }, cam.turn);
  const onTower = { x: clamp(u.x, b.minX, b.maxX), y: clamp(u.y, b.minY, b.maxY) };
  const p = dist2(u, onGround) <= dist2(u, onTower) ? onGround : onTower;
  return camAt({ x: p.x + shift, y: p.y }, cam.zoom, cam.turn);
}

const largestFit = (b: Bounds, view: View): number | null => {
  for (let i = ZOOMS.length - 1; i >= 0; i--) {
    if (ZOOMS[i] > FRAME_MAX || ZOOMS[i] < FRAME_MIN) continue;
    if ((b.maxX - b.minX) * ZOOMS[i] <= view.width && (b.maxY - b.minY) * ZOOMS[i] <= view.height) return ZOOMS[i];
  }
  return null;
};

const centreCam = (b: Bounds, zoom: number, turn: number): Cam =>
  camAt({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, zoom, turn);

/**
 * The largest zoom that fits the outline of `frame` (default: the whole map) up to `size.top`, else the smallest;
 * centred on that outline, turn 0, then clamped to the map.
 */
export function overview(size: MapSize, view: View, frame?: TileRect): Cam {
  const b = frame ? outline(frame, size.top, 0) : officeOutline(size, 0);
  return clampCam(centreCam(b, largestFit(b, view) ?? FRAME_MIN, 0), size);
}

export function frameRect(rect: TileRect, view: View, size: MapSize, turn = 0): Cam {
  const b = outline({ x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 }, WALL_HIGH, turn);
  return clampCam(centreCam(b, largestFit(b, view) ?? FRAME_MIN, turn), size);
}

export function toScreen(cam: Cam, view: View, p: WorldPt): ScreenPt {
  const s = project(p, cam.turn), c = centreOf(cam);
  return { x: (s.x - c.x) * cam.zoom + view.width / 2, y: (s.y - c.y) * cam.zoom + view.height / 2 };
}

/** The floor point (h = 0) under a screen point. */
export function toFloor(cam: Cam, view: View, s: ScreenPt): Pt {
  const c = centreOf(cam);
  return floorAt({ x: c.x + (s.x - view.width / 2) / cam.zoom, y: c.y + (s.y - view.height / 2) / cam.zoom }, cam.turn);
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
  const p = project({ ...toFloor(cam, view, at), h: 0 }, cam.turn);
  return clampCam(camAt({ x: p.x - (at.x - view.width / 2) / zoom, y: p.y - (at.y - view.height / 2) / zoom }, zoom, cam.turn), size, covered);
}

/** `dx`, `dy` are a screen drag delta: dragging the content right moves the centre left. */
export function panBy(cam: Cam, dx: number, dy: number, _view: View, size: MapSize, covered = 0): Cam {
  if (dx === 0 && dy === 0) return clampCam(cam, size, covered); // no round trip, so no float noise
  const c = centreOf(cam);
  return clampCam(camAt({ x: c.x - dx / cam.zoom, y: c.y - dy / cam.zoom }, cam.zoom, cam.turn), size, covered);
}

export interface Glide { from: Cam; to: Cam; start: number; ms: number }

export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function glideAt(g: Glide, now: number): { cam: Cam; done: boolean } {
  const t = (now - g.start) / g.ms;
  if (t >= 1) return { cam: g.to, done: true };
  if (t <= 0) return { cam: g.from, done: false };
  const e = ease(t);
  const l = (a: number, b: number): number => a + (b - a) * e;
  return { cam: { cx: l(g.from.cx, g.to.cx), cy: l(g.from.cy, g.to.cy), zoom: l(g.from.zoom, g.to.zoom), turn: l(g.from.turn, g.to.turn) }, done: false };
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
  return camAt({ x: c.x + sign * covered / 2 / cam.zoom, y: c.y }, cam.zoom, cam.turn);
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
