import type { Task } from '@agent-office/shared';
import type { SeenAlerts } from '../state/seen';
import type { WorldPt } from './iso';
import { FLOOR_D, FLOOR_W, type TileRect } from './tiles';
import { agentVisual } from './visual';

export const STOREY_H = 3, ROOF_H = 0.4, BAND_H = 0.4;
/** The rim round the roof's edge: EDGE_H tall (standing on the roof), EDGE_T thick. */
export const EDGE_H = 0.3, EDGE_T = 0.2;
export const TOWER_RECT: TileRect = { x: 0, y: 0, w: FLOOR_W, h: FLOOR_D };
export const storeyBase = (i: number): number => i * STOREY_H;
/** The top of the building: the storeys, the roof and the rim on it (the framing and the top storey's hit box use it). */
export const towerHeight = (count: number): number => count * STOREY_H + ROOF_H + EDGE_H;

/** Where a storey's sign hangs: the middle of its front (south) face, 2.4 up. */
export function signAnchor(i: number): WorldPt {
  return { x: FLOOR_W / 2, h: storeyBase(i) + 2.4, y: FLOOR_D };
}

export type WindowFace = 'south' | 'east';
/** `along` is the window centre, in tiles along the face. */
export interface TowerWindow { storey: number; face: WindowFace; along: number }

const SEGMENT = 3;

/** One window per 3-tile segment of the south face (7) and east face (5), centred in each segment, per storey. */
export function towerWindows(count: number): TowerWindow[] {
  const out: TowerWindow[] = [];
  for (let storey = 0; storey < count; storey++) {
    for (let s = 0; s < Math.floor(FLOOR_W / SEGMENT); s++) out.push({ storey, face: 'south', along: s * SEGMENT + SEGMENT / 2 });
    for (let s = 0; s < Math.floor(FLOOR_D / SEGMENT); s++) out.push({ storey, face: 'east', along: s * SEGMENT + SEGMENT / 2 });
  }
  return out;
}

export const WINDOW_W = 1.2, WINDOW_H = 1.4, WINDOW_SILL = 0.9;

export type WindowState = 'alert' | 'waiting' | 'working' | 'idle';
export const WINDOW_COLOURS: Record<WindowState, string> =
  { alert: '#ef4444', waiting: '#f59e0b', working: '#fff4d6', idle: '#3b4252' };

const RANK: Record<WindowState, number> = { idle: 0, working: 1, waiting: 2, alert: 3 };

/** `null` is the lobby: always 'working' (lit warm white). */
export function floorWindows(agentIds: readonly number[] | null, tasks: Task[], seen: SeenAlerts, now: number): WindowState {
  if (agentIds === null) return 'working';
  let best: WindowState = 'idle';
  for (const id of agentIds) {
    const v = agentVisual(id, tasks, seen, now);
    const s: WindowState = v.alert ? 'alert'
      : v.status === 'waiting_for_you' ? 'waiting'
      : v.status === 'working' || v.status === 'queued' ? 'working' : 'idle';
    if (RANK[s] > RANK[best]) best = s;
  }
  return best;
}
