import { toFloor, toScreen, type Cam, type View } from './camera';
import { depth, FIGURE_H, type ScreenPt } from './iso';
import type { FloorMap, OfficeMap } from './layout';
import { storeyBase, STOREY_H, TOWER_RECT, towerHeight } from './tower';
import type { TileRect } from './tiles';
import type { Walker } from './wander';

export type MapHit =
  | { kind: 'agent'; agentId: number } | { kind: 'room'; division: string }
  | { kind: 'hiring' } | { kind: 'board' } | null;

const inTiles = (r: TileRect, p: { x: number; y: number }): boolean =>
  p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

const MARGIN = 4;

/**
 * An agent's figure is a screen rectangle: +-0.3 tiles-worth of pixels across the foot, from the head down to the foot,
 * grown by 4 px. The one with the larger x + y is in front and wins (a later walker wins a tie).
 */
export function hitTest(
  map: OfficeMap, walkers: readonly Walker[], cam: Cam, view: View, s: ScreenPt,
): MapHit {
  let best: Walker | null = null;
  for (const w of walkers) {
    const foot = toScreen(cam, view, { x: w.x + 0.5, h: 0, y: w.y + 0.5 });
    const head = toScreen(cam, view, { x: w.x + 0.5, h: FIGURE_H, y: w.y + 0.5 });
    const half = 0.3 * cam.zoom + MARGIN;
    if (s.x < foot.x - half || s.x > foot.x + half || s.y < head.y - MARGIN || s.y > foot.y + MARGIN) continue;
    if (!best || w.x + w.y >= best.x + best.y) best = w;
  }
  if (best) return { kind: 'agent', agentId: best.agentId };
  const p = toFloor(cam, view, s);
  if (inTiles(map.hiringDesk, p)) return { kind: 'hiring' };
  if (inTiles(map.projectBoard, p)) return { kind: 'board' };
  const room = map.rooms.find((r) => inTiles(r.rect, p));
  return room ? { kind: 'room', division: room.division } : null;
}

export type FloorHit = { kind: 'agent'; agentId: number } | { kind: 'hiring' } | { kind: 'board' } | null;

/** The same agent rectangle rule as hitTest; the walker with the larger rotated x + y (depth) is in front and wins. */
export function hitFloor(floor: FloorMap, walkers: readonly Walker[], cam: Cam, view: View, s: ScreenPt): FloorHit {
  let best: Walker | null = null;
  for (const w of walkers) {
    const foot = toScreen(cam, view, { x: w.x + 0.5, h: 0, y: w.y + 0.5 });
    const head = toScreen(cam, view, { x: w.x + 0.5, h: FIGURE_H, y: w.y + 0.5 });
    const half = 0.3 * cam.zoom + MARGIN;
    if (s.x < foot.x - half || s.x > foot.x + half || s.y < head.y - MARGIN || s.y > foot.y + MARGIN) continue;
    if (!best || depth(w.x, w.y, cam.turn) >= depth(best.x, best.y, cam.turn)) best = w;
  }
  if (best) return { kind: 'agent', agentId: best.agentId };
  const p = toFloor(cam, view, s);
  if (floor.hiringDesk && inTiles(floor.hiringDesk, p)) return { kind: 'hiring' };
  if (floor.projectBoard && inTiles(floor.projectBoard, p)) return { kind: 'board' };
  return null;
}

/** True when `s` is inside the screen hexagon of the box over `rect` from height `lo` to `hi` (convex: its silhouette). */
function inBlock(rect: TileRect, lo: number, hi: number, cam: Cam, view: View, s: ScreenPt): boolean {
  const pts = [];
  for (const x of [rect.x, rect.x + rect.w]) for (const y of [rect.y, rect.y + rect.h]) for (const h of [lo, hi]) {
    pts.push(toScreen(cam, view, { x, h, y }));
  }
  const hull = convexHull(pts);
  let sign = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const cross = (b.x - a.x) * (s.y - a.y) - (b.y - a.y) * (s.x - a.x);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

function convexHull(points: ScreenPt[]): ScreenPt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: ScreenPt, a: ScreenPt, b: ScreenPt): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const build = (list: ScreenPt[]): ScreenPt[] => {
    const h: ScreenPt[] = [];
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...build(p), ...build([...p].reverse())];
}

/**
 * The storey whose block (TOWER_RECT from storeyBase(i) to + STOREY_H; the top one up to towerHeight) contains `s`,
 * highest first; null if none.
 */
export function hitStorey(count: number, cam: Cam, view: View, s: ScreenPt): number | null {
  for (let i = count - 1; i >= 0; i--) {
    const top = i === count - 1 ? towerHeight(count) : storeyBase(i) + STOREY_H;
    if (inBlock(TOWER_RECT, storeyBase(i), top, cam, view, s)) return i;
  }
  return null;
}
