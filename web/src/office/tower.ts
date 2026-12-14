import type { Task } from '@agent-office/shared';
import type { SeenAlerts } from '../state/seen';
import { project, type WorldPt } from './iso';
import { FLOOR_D, FLOOR_W, type TileRect } from './tiles';
import type { Staging } from './transition';
import { agentVisual } from './visual';

export const STOREY_H = 3, ROOF_H = 0.4, BAND_H = 0.4;
/** The rim round the roof's edge: EDGE_H tall (standing on the roof), EDGE_T thick. */
export const EDGE_H = 0.3, EDGE_T = 0.2;
export const TOWER_RECT: TileRect = { x: 0, y: 0, w: FLOOR_W, h: FLOOR_D };
export const storeyBase = (i: number): number => i * STOREY_H;
/** The roof module on top of the storeys (the new look's roof model). */
export const ROOF_MODULE_H = 1.5;
/** The top of the building: the storeys and the roof module (the framing and the top storey's hit box use it). */
export const towerHeight = (count: number): number => count * STOREY_H + ROOF_MODULE_H;

/** Garden stack (spec 2026-12-14): walls stand this far in from the storey's outline, under a slab at the outline. */
export const WALL_INSET = 0.6, SLAB_H = 0.35;
/** The plain stretch of each east wall, in tiles from the north end, where the floor's name is set. */
export const NAME_PANEL = { from: 9, to: 15 } as const;
/** The most any storey is moved sideways by the stagger. */
export const STAGGER_SPAN = { x: 0.6, y: 0.65 } as const;

/** How far a storey stands from the tower's line: odd storeys east and north, even ones west and south; the lobby not at all. */
export function storeyOffset(i: number): { x: number; y: number } {
  if (i === 0) return { x: 0, y: 0 };
  const s = i % 2 === 1 ? 1 : -1;
  return { x: s * STAGGER_SPAN.x, y: -s * STAGGER_SPAN.y };
}

/** The lobby's glass stands this far in under the first storey, on its south and east faces. */
export const LOBBY_SETBACK = 1.5;

/** Where a storey stands this frame: at its stagger, except the storey being entered or left, which eases into line as it fades. */
export function storeyPlace(index: number, target: number | null, s: Staging): { x: number; y: number } {
  const o = storeyOffset(index);
  const k = index === target ? s.target : 1;
  return { x: o.x * k, y: o.y * k };
}

/** Where a storey's name is set: its east wall's name panel, 1.5 up, moved with the storey. */
export function signAnchor(i: number): WorldPt {
  const o = storeyOffset(i);
  return { x: FLOOR_W - WALL_INSET + o.x, h: storeyBase(i) + 1.5, y: 11.5 + o.y };
}

/** The screen angle (radians) a name is skewed by so it runs along the east face: the direction of world -y at turn 0. */
export function signSkew(): number {
  const a = project({ x: 0, h: 0, y: 0 }), b = project({ x: 0, h: 0, y: 1 });
  return Math.atan2(a.y - b.y, a.x - b.x);
}

export type WindowFace = 'south' | 'east';
/** `along` is the window centre, in tiles along the face. */
export interface TowerWindow { storey: number; face: WindowFace; along: number }

const SEGMENT = 3;

/** One window per 3-tile segment of the south face (7) and of the east face up to its name panel (2), per storey. */
export function towerWindows(count: number): TowerWindow[] {
  const out: TowerWindow[] = [];
  for (let storey = 0; storey < count; storey++) {
    for (let s = 0; s < Math.floor(FLOOR_W / SEGMENT); s++) out.push({ storey, face: 'south', along: s * SEGMENT + SEGMENT / 2 });
    for (let s = 0; (s + 1) * SEGMENT <= NAME_PANEL.from - 1; s++) out.push({ storey, face: 'east', along: s * SEGMENT + SEGMENT / 2 });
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

/** A window bay: 2.6 wide, 2.0 tall, 0.55 up from the storey floor, set back 0.35 into the wall. */
export const BAY = { w: 2.6, h: 2.0, sill: 0.55, setback: 0.35 };
export type BayFace = 'south' | 'east' | 'north' | 'west';
/** `along` is the bay centre in tiles: from the west end (south, north) or the north end (east, west). */
export interface Bay { face: BayFace; index: number; along: number }

const BAY_LAYOUT: Record<BayFace, { count: number; pitch: number; first: number }> = {
  south: { count: 7, pitch: 2.9, first: 2.3 }, north: { count: 7, pitch: 2.9, first: 2.3 },
  // The east face's south end is the name panel.
  east: { count: 3, pitch: 2.7, first: 2.1 }, west: { count: 5, pitch: 2.7, first: 2.1 },
};

/** One storey's 22 bays, spread evenly across each face (7 + 3 + 7 + 5); the east face's south end is the name panel. */
export function towerBays(): Bay[] {
  const out: Bay[] = [];
  for (const face of ['south', 'east', 'north', 'west'] as const) {
    const { count, pitch, first } = BAY_LAYOUT[face];
    for (let index = 0; index < count; index++) out.push({ face, index, along: first + pitch * index });
  }
  return out;
}

export type Picture = 'office-a' | 'office-b' | 'office-c' | 'office-d' | 'reception-a' | 'reception-b';
const OFFICES: readonly Picture[] = ['office-a', 'office-b', 'office-c', 'office-d'];

/** The picture a south or east bay shows: fixed per bay, never the same as its neighbour; receptions only on the lobby. */
export function bayPicture(storey: number, face: 'south' | 'east', index: number): Picture {
  if (storey === 0) return index % 2 ? 'reception-b' : 'reception-a';
  return OFFICES[(index + 2 * storey + (face === 'east' ? 1 : 0)) % 4]!;
}

export interface WindowLook { brightness: number; wash: string | null; washAmount: number }
export function windowLook(state: WindowState): WindowLook {
  switch (state) {
    case 'idle': return { brightness: 0.35, wash: null, washAmount: 0 };
    case 'working': return { brightness: 1, wash: null, washAmount: 0 };
    case 'waiting': return { brightness: 1, wash: '#f59e0b', washAmount: 0.45 };
    case 'alert': return { brightness: 1, wash: '#ef4444', washAmount: 0.45 };
  }
}

/** A storey band's colour and emissive colour: its wash while the floor is waiting or alert, else the department's. */
export function bandColour(state: WindowState, departmentColour: string): string {
  return windowLook(state).wash ?? departmentColour;
}

/** Band emissive while hovered. */
export const BAND_HOVER = 1.5;
/** Band emissive: waiting and alert pulse 1.0 to 2.2 over 2 s (steady 1.6 under Reduce Motion); others stay at 1. */
export function bandGlow(state: WindowState, tMs: number, reduced: boolean): number {
  if (state !== 'waiting' && state !== 'alert') return 1;
  if (reduced) return 1.6;
  return 1 + 1.2 * (0.5 - 0.5 * Math.cos((2 * Math.PI * tMs) / 2000));
}
