import { toMap, type Cam, type View } from './camera2d';
import type { OfficeMap } from './layout';
import { TILE, type TileRect } from './tiles';
import type { Walker } from './wander';

export type MapHit =
  | { kind: 'agent'; agentId: number } | { kind: 'room'; division: string }
  | { kind: 'hiring' } | { kind: 'board' } | null;

const inTiles = (r: TileRect, p: { x: number; y: number }): boolean =>
  p.x >= r.x * TILE && p.x < (r.x + r.w) * TILE && p.y >= r.y * TILE && p.y < (r.y + r.h) * TILE;

/** `walkers` is sorted back to front, so a higher index is drawn in front and wins. */
export function hitTest(
  map: OfficeMap, walkers: readonly Walker[], cam: Cam, view: View, s: { x: number; y: number },
): MapHit {
  const p = toMap(cam, view, s);
  const grow = 4 / cam.zoom;
  for (let i = walkers.length - 1; i >= 0; i--) {
    const w = walkers[i];
    const x = w.x * TILE, y = w.y * TILE - 4;
    if (p.x >= x - grow && p.x <= x + TILE + grow && p.y >= y - grow && p.y <= y + TILE + grow) {
      return { kind: 'agent', agentId: w.agentId };
    }
  }
  if (inTiles(map.hiringDesk, p)) return { kind: 'hiring' };
  if (inTiles(map.projectBoard, p)) return { kind: 'board' };
  const room = map.rooms.find((r) => inTiles(r.rect, p));
  return room ? { kind: 'room', division: room.division } : null;
}
