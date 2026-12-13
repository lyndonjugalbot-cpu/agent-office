import type { Department, HiredAgent } from '@agent-office/shared';
import { coveredTiles, DEPARTMENT_PLAN, LOBBY_PLAN, type FloorPlan, type SpotKind, type StationPlan } from './floorPlan';
import type { Facing } from './iso';
import { FLOOR_D, FLOOR_W, type Pt, type TileKind, type TileRect } from './tiles';

export type { SpotKind } from './floorPlan';
/** An occupied desk: where its agent walks to (chair), sits (seat) and faces. */
export interface DeskMap { agentId: number; deskIndex: number; desk: TileRect; chair: Pt; seat: { x: number; y: number }; facing: 'up' | 'down' }
/** One of a department floor's twelve desks, owned or not. */
export interface Station extends StationPlan { agentId: number | null }
/** Anything with a tile grid (a `FloorMap`). */
export interface Grid { width: number; height: number; tiles: TileKind[] }
export interface Spot {
  id: string; kind: SpotKind; at: Pt; division: string | null; besideAgentId: number | null;
  /** Which way to face while staying. */
  facing: Facing;
  /** Sit down at this spot (sofa, window seat) instead of standing. */
  sit: boolean;
  /** The point to settle on once arrived; null means the spot tile's centre. */
  seat: { x: number; y: number } | null;
}

export function tileAt(map: Grid, p: Pt): TileKind {
  if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) return 'void';
  return map.tiles[p.y * map.width + p.x];
}

export function walkable(map: Grid, p: Pt): boolean {
  const k = tileAt(map, p);
  return k === 'floor' || k === 'door' || k === 'chair';
}

export type FloorKind = 'lobby' | 'department';
export interface FloorMap extends Grid {
  /** 'lobby' | division | `${division}:${n}` for overflow floors. */
  id: string;
  kind: FloorKind;
  /** Null for the lobby. */
  division: string | null;
  /** 0 = lobby (shown as G), then 1, 2, 3... */
  number: number;
  label: string;
  color: string;
  inner: TileRect;
  /** What stands on this floor (floorPlan.ts). */
  plan: FloorPlan;
  /** Department floors: all twelve desks, owned or not. The lobby: none. */
  stations: Station[];
  work: TileRect | null;
  breakCorner: TileRect | null;
  /** Occupied desks only; deskIndex is 0-11 on this floor. */
  desks: DeskMap[];
  /** Wall tiles on the back wall. */
  windows: Pt[];
  plants: Pt[];
  /** A 'door' tile in the back wall. */
  lift: Pt;
  /** Lobby only: a 'door' tile in the front wall. */
  entrance: Pt | null;
  coffee: Pt;
  water: Pt;
  sofas: TileRect[];
  hiringDesk: TileRect | null;
  projectBoard: TileRect | null;
  spots: Spot[];
}

export const LOBBY_COLOUR = '#9ca3af';
export const DESKS_PER_FLOOR = 12;

interface FloorBase { id: string; kind: FloorKind; division: string | null; number: number; label: string; color: string }

/** The empty shell every floor shares: wall ring, floor inside, the lift door and the back-wall windows. */
function floorShell(base: FloorBase): FloorMap {
  const tiles: TileKind[] = new Array<TileKind>(FLOOR_W * FLOOR_D).fill('wall');
  for (let y = 1; y < FLOOR_D - 1; y++) for (let x = 1; x < FLOOR_W - 1; x++) tiles[y * FLOOR_W + x] = 'floor';
  const lift: Pt = { x: 17, y: 0 };
  tiles[lift.y * FLOOR_W + lift.x] = 'door';
  return {
    ...base, width: FLOOR_W, height: FLOOR_D, tiles,
    inner: { x: 1, y: 1, w: FLOOR_W - 2, h: FLOOR_D - 2 },
    plan: LOBBY_PLAN, stations: [],
    work: null, breakCorner: null, desks: [],
    windows: [],
    plants: [], lift, entrance: null,
    coffee: { x: 0, y: 0 }, water: { x: 0, y: 0 }, sofas: [],
    hiringDesk: null, projectBoard: null, spots: [],
  };
}

function fillRect(f: Grid, r: TileRect, k: TileKind): void {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) f.tiles[y * f.width + x] = k;
}
function setTile(f: Grid, p: Pt, k: TileKind): void { f.tiles[p.y * f.width + p.x] = k; }

/** The plan's pieces onto the grid: each blocking piece's covered tiles take its tile kind. */
function placePlan(f: FloorMap, plan: FloorPlan): void {
  f.plan = plan;
  for (const p of plan.pieces) {
    if (p.blocks) coveredTiles(p.area).forEach((t) => setTile(f, t, p.blocks!));
  }
  // Kept for the drawing code until it reads the plan directly (removed with it).
  const firstTile = (kind: string): Pt => {
    const p = plan.pieces.find((x) => x.kind === kind);
    return p ? coveredTiles(p.area)[0] : { x: 0, y: 0 };
  };
  f.coffee = firstTile(plan === LOBBY_PLAN ? 'coffee-bar' : 'island');
  f.water = firstTile('water-cooler');
  f.sofas = plan.pieces.filter((p) => p.kind === 'sofa').map((p) => {
    const t = coveredTiles(p.area);
    const xs = t.map((q) => q.x), ys = t.map((q) => q.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
  });
  f.plants = plan.pieces.filter((p) => p.kind === 'plant').map((p) => coveredTiles(p.area)[0]);
}

/** The covered tiles of a plan piece, as one rect. */
function pieceRect(plan: FloorPlan, kind: string): TileRect {
  const t = coveredTiles(plan.pieces.find((p) => p.kind === kind)!.area);
  const xs = t.map((q) => q.x), ys = t.map((q) => q.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
}

function lobbyFloor(): FloorMap {
  const f = floorShell({ id: 'lobby', kind: 'lobby', division: null, number: 0, label: 'Lobby', color: LOBBY_COLOUR });
  f.entrance = { x: 11, y: FLOOR_D - 1 };
  setTile(f, f.entrance, 'door');
  placePlan(f, LOBBY_PLAN);
  f.hiringDesk = pieceRect(LOBBY_PLAN, 'hiring-desk');
  f.projectBoard = pieceRect(LOBBY_PLAN, 'credenza');
  return f;
}

function departmentFloor(base: FloorBase, agentIds: number[]): FloorMap {
  const f = floorShell(base);
  f.work = { x: 1, y: 1, w: 12, h: 13 };
  f.breakCorner = { x: 15, y: 1, w: 6, h: 13 };
  placePlan(f, DEPARTMENT_PLAN);
  const division = base.division;
  f.stations = DEPARTMENT_PLAN.stations.map((s, i) => ({ ...s, agentId: agentIds[i] ?? null }));
  f.stations.forEach((s) => { fillRect(f, s.desk, 'desk'); setTile(f, s.chair, 'chair'); });
  f.spots = DEPARTMENT_PLAN.spots.map((s) => ({ ...s, division, besideAgentId: null }));
  f.desks = f.stations.flatMap((s, deskIndex): DeskMap[] => s.agentId === null ? [] : [{
    agentId: s.agentId, deskIndex, desk: s.desk, chair: s.chair, seat: s.seat, facing: s.facing,
  }]);
  f.desks.forEach((d) => f.spots.push({
    id: `beside:${d.agentId}`, kind: 'beside', at: { x: d.chair.x + 1, y: d.chair.y }, division,
    besideAgentId: d.agentId, facing: 'left', sit: false, seat: null,
  }));
  return f;
}

/**
 * The building: the lobby first, then one floor per 12 present agents of each department with any, in `order`
 * (an overflow floor sits directly above its department's previous one). `number` is the index in the list.
 */
export function layoutBuilding(departments: Department[], agents: HiredAgent[]): FloorMap[] {
  const present = new Set(agents.filter((a) => a.firedAt === null).map((a) => a.id));
  const floors: FloorMap[] = [lobbyFloor()];
  [...departments].sort((a, b) => a.order - b.order).forEach((d) => {
    const ids = d.agentIds.filter((id) => present.has(id));
    const count = Math.ceil(ids.length / DESKS_PER_FLOOR);
    for (let n = 1; n <= count; n++) {
      floors.push(departmentFloor({
        id: n === 1 ? d.division : `${d.division}:${n}`, kind: 'department', division: d.division,
        number: floors.length, label: n === 1 ? d.label : `${d.label} ${n}`, color: d.color,
      }, ids.slice((n - 1) * DESKS_PER_FLOOR, n * DESKS_PER_FLOOR)));
    }
  });
  return floors;
}

/** The floor with its agents gone (stations unowned, beside spots dropped): what a removed floor's leavers walk through. */
export function emptyFloor(floor: FloorMap): FloorMap {
  return {
    ...floor,
    stations: floor.stations.map((s) => ({ ...s, agentId: null })),
    desks: [],
    spots: floor.spots.filter((s) => s.kind !== 'beside'),
  };
}
