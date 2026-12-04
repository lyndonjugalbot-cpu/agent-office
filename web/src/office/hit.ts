import { toFloor, toScreen, type Cam, type View } from './camera';
import { FIGURE_H, type ScreenPt } from './iso';
import type { OfficeMap } from './layout';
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
