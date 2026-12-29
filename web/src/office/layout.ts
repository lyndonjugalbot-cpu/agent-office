import { CEO_COLOR, CEO_DIVISION, isCeo, LOBBY_DIVISION, type Department, type HiredAgent } from '@agent-office/shared';
import { coveredTiles, EXECUTIVE_PLAN, EXECUTIVE_SEAT, LOBBY_PLAN, type FloorPlan, type SpotKind, type StationPlan } from './floorPlan';
import type { Facing } from './iso';
import { planFor } from './plans';
import { FLOOR_D, FLOOR_W, type Pt, type TileKind, type TileRect } from './tiles';

export type { SpotKind } from './floorPlan';
/** An occupied desk: where its agent walks to (chair), sits (seat) and faces. */
export interface DeskMap { agentId: number; deskIndex: number; desk: TileRect; chair: Pt; seat: { x: number; y: number }; facing: Facing }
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

export type FloorKind = 'lobby' | 'department' | 'executive';
export interface FloorMap extends Grid {
  /** 'lobby' | 'ceo' | division | `${division}:${n}` for overflow floors. */
  id: string;
  kind: FloorKind;
  /** Null for the lobby. */
  division: string | null;
  /** Optional floor plan & theme template chosen for a custom department. */
  template?: string;
  /** 0 = lobby (shown as G), then 1, 2, 3... */
  number: number;
  label: string;
  color: string;
  inner: TileRect;
  /** What stands on this floor (floorPlan.ts). */
  plan: FloorPlan;
  /** Department floors: all twelve desks, owned or not. The lobby: none (uses bespoke furniture). */
  stations: Station[];
  /** Occupied desks only; deskIndex is 0-11 on department floors, 0-2 in the lobby. */
  desks: DeskMap[];
  /** A 'door' tile in the back wall. */
  lift: Pt;
  /** Lobby only: a 'door' tile in the front wall. */
  entrance: Pt | null;
  hiringDesk: TileRect | null;
  projectBoard: TileRect | null;
  spots: Spot[];
}

export const LOBBY_COLOUR = '#9ca3af';
export const DESKS_PER_FLOOR = 12;
/** The CEO's floor, always the top one. */
export const CEO_FLOOR_ID = 'ceo';

interface FloorBase { id: string; kind: FloorKind; division: string | null; template?: string; number: number; label: string; color: string }

/** The empty shell every floor shares: wall ring, floor inside and the lift door. */
function floorShell(base: FloorBase): FloorMap {
  const tiles: TileKind[] = new Array<TileKind>(FLOOR_W * FLOOR_D).fill('wall');
  for (let y = 1; y < FLOOR_D - 1; y++) for (let x = 1; x < FLOOR_W - 1; x++) tiles[y * FLOOR_W + x] = 'floor';
  const lift: Pt = { x: 17, y: 0 };
  tiles[lift.y * FLOOR_W + lift.x] = 'door';
  return {
    ...base, width: FLOOR_W, height: FLOOR_D, tiles,
    inner: { x: 1, y: 1, w: FLOOR_W - 2, h: FLOOR_D - 2 },
    plan: LOBBY_PLAN, stations: [],
    desks: [], lift, entrance: null,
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
  // A floor lamp stands on its tile: nobody walks through it.
  for (const l of plan.lights) if (l.kind === 'floor-lamp') setTile(f, { x: Math.floor(l.x), y: Math.floor(l.y) }, 'furniture');
}

/** The covered tiles of a plan piece, as one rect. */
function pieceRect(plan: FloorPlan, kind: string): TileRect {
  const t = coveredTiles(plan.pieces.find((p) => p.kind === kind)!.area);
  const xs = t.map((q) => q.x), ys = t.map((q) => q.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
}

/** The three lobby seats: 0 = reception counter, 1 = hiring desk, 2 = table by the project board. */
const LOBBY_SEATS: ReadonlyArray<{ pieceKind: string; chair: Pt; seat: { x: number; y: number }; facing: Facing }> = [
  { pieceKind: 'reception', chair: { x: 11, y: 1 }, seat: { x: 11.5, y: 1.9 }, facing: 'down' },
  { pieceKind: 'hiring-desk', chair: { x: 4, y: 2 }, seat: { x: 4.45, y: 2.7 }, facing: 'down' },
  { pieceKind: 'standing-table', chair: { x: 19, y: 4 }, seat: { x: 19.4, y: 4.8 }, facing: 'up' },
];

function lobbyFloor(lobbyAgents: HiredAgent[]): FloorMap {
  const f = floorShell({ id: 'lobby', kind: 'lobby', division: null, number: 0, label: 'Lobby', color: LOBBY_COLOUR });
  f.entrance = { x: 11, y: FLOOR_D - 1 };
  setTile(f, f.entrance, 'door');
  placePlan(f, LOBBY_PLAN);
  for (const s of LOBBY_SEATS) setTile(f, s.chair, 'chair');
  f.hiringDesk = pieceRect(LOBBY_PLAN, 'hiring-desk');
  f.projectBoard = pieceRect(LOBBY_PLAN, 'credenza');

  const taken = new Set<number>();
  const desks: DeskMap[] = [];
  for (const a of [...lobbyAgents].sort((x, y) => x.deskIndex - y.deskIndex)) {
    let idx = a.deskIndex >= 0 && a.deskIndex < LOBBY_SEATS.length && !taken.has(a.deskIndex) ? a.deskIndex : -1;
    if (idx === -1) {
      for (let i = 0; i < LOBBY_SEATS.length; i++) if (!taken.has(i)) { idx = i; break; }
    }
    if (idx === -1) break;
    taken.add(idx);
    const s = LOBBY_SEATS[idx];
    desks.push({
      agentId: a.id, deskIndex: idx, desk: pieceRect(LOBBY_PLAN, s.pieceKind),
      chair: s.chair, seat: s.seat, facing: s.facing,
    });
  }
  f.desks = desks.sort((a, b) => a.deskIndex - b.deskIndex);
  return f;
}

/** The CEO's office (CEO spec §9.2): the CEO at the executive desk, nowhere to wander. */
function executiveFloor(ceo: HiredAgent, number: number): FloorMap {
  const f = floorShell({ id: CEO_FLOOR_ID, kind: 'executive', division: CEO_DIVISION, number, label: 'CEO', color: CEO_COLOR });
  placePlan(f, EXECUTIVE_PLAN);
  setTile(f, EXECUTIVE_SEAT.chair, 'chair');
  f.desks = [{
    agentId: ceo.id, deskIndex: 0, desk: pieceRect(EXECUTIVE_PLAN, 'hiring-desk'),
    chair: EXECUTIVE_SEAT.chair, seat: EXECUTIVE_SEAT.seat, facing: EXECUTIVE_SEAT.facing,
  }];
  return f;
}

function departmentFloor(base: FloorBase, agentIds: number[]): FloorMap {
  const f = floorShell(base);
  const plan = planFor(base.template ?? base.division);
  placePlan(f, plan);
  const division = base.division;
  f.stations = plan.stations.map((s, i) => ({ ...s, agentId: agentIds[i] ?? null }));
  f.stations.forEach((s) => { fillRect(f, s.desk, 'desk'); setTile(f, s.chair, 'chair'); });
  f.spots = plan.spots.map((s) => ({ ...s, division, besideAgentId: null }));
  f.desks = f.stations.flatMap((s, deskIndex): DeskMap[] => s.agentId === null ? [] : [{
    agentId: s.agentId, deskIndex, desk: s.desk, chair: s.chair, seat: s.seat, facing: s.facing,
  }]);
  // A visitor's drawn point, a tile's width from the owner's seat (clamped inside its own tile), so it stays clear of
  // the owner and of the next seat along the desk row.
  const within = (v: number, tile: number): number => Math.min(tile + 0.9, Math.max(tile + 0.1, v));
  const drawnAt = (d: DeskMap, at: Pt): { x: number; y: number } => {
    const dx = at.x - d.chair.x, dy = at.y - d.chair.y;
    return dx !== 0
      ? { x: within(d.seat.x + Math.sign(dx), at.x), y: d.chair.y + 0.5 }
      : { x: d.chair.x + 0.5, y: within(d.seat.y + Math.sign(dy), at.y) };
  };
  f.desks.forEach((d) => {
    // The first free side whose drawn point keeps clear of every other seat (a ring's corner puts one side close to
    // the next trader), else the first free side as before.
    const sides = besideTiles(f, d);
    const clear = (at: Pt): boolean => f.stations.every((s) => s.chair === d.chair
      || Math.hypot(drawnAt(d, at).x - s.seat.x, drawnAt(d, at).y - s.seat.y) >= BESIDE_CLEARANCE);
    const at = sides.find(clear) ?? sides[0];
    if (!at) return;
    const dx = at.x - d.chair.x, dy = at.y - d.chair.y;
    const facing: Facing = dx > 0 ? 'left' : dx < 0 ? 'right' : dy > 0 ? 'up' : 'down';
    f.spots.push({ id: `beside:${d.agentId}`, kind: 'beside', at, division, besideAgentId: d.agentId, facing, sit: false, seat: drawnAt(d, at) });
  });
  return f;
}

/**
 * Where a colleague stands to visit a desk: the first free floor tile of the chair's two neighbours across its facing
 * (up and down desks: east, then west; sideways desks: south, then north), or null if neither is.
 */
export function besideTile(f: Grid, s: { chair: Pt; facing: Facing }): Pt | null {
  return besideTiles(f, s)[0] ?? null;
}

/** How far a visitor's drawn point keeps from any other seat. */
export const BESIDE_CLEARANCE = 0.8;

/** Both of the chair's neighbours across its facing that are free floor, in besideTile's order. */
export function besideTiles(f: Grid, s: { chair: Pt; facing: Facing }): Pt[] {
  const across = s.facing === 'up' || s.facing === 'down' ? [{ x: 1, y: 0 }, { x: -1, y: 0 }] : [{ x: 0, y: 1 }, { x: 0, y: -1 }];
  return across.map((d) => ({ x: s.chair.x + d.x, y: s.chair.y + d.y })).filter((p) => tileAt(f, p) === 'floor');
}

/**
 * The building: the lobby first, then one floor per 12 present agents of each department with any, in `order`
 * (an overflow floor sits directly above its department's previous one), and the CEO's floor on top while there is a
 * CEO (always, in the app). `number` is the index in the list.
 */
export function layoutBuilding(departments: Department[], agents: HiredAgent[]): FloorMap[] {
  const presentAgents = agents.filter((a) => a.firedAt === null);
  const present = new Set(presentAgents.map((a) => a.id));
  const lobbyAgents = presentAgents.filter((a) => a.division === LOBBY_DIVISION);
  const floors: FloorMap[] = [lobbyFloor(lobbyAgents)];
  [...departments].sort((a, b) => a.order - b.order).forEach((d) => {
    if (d.division === LOBBY_DIVISION || d.division === CEO_DIVISION) return;
    const ids = d.agentIds.filter((id) => present.has(id));
    const count = d.template !== undefined ? Math.max(1, Math.ceil(ids.length / DESKS_PER_FLOOR)) : Math.ceil(ids.length / DESKS_PER_FLOOR);
    for (let n = 1; n <= count; n++) {
      floors.push(departmentFloor({
        id: n === 1 ? d.division : `${d.division}:${n}`, kind: 'department', division: d.division,
        ...(d.template !== undefined ? { template: d.template } : {}),
        number: floors.length, label: n === 1 ? d.label : `${d.label} ${n}`, color: d.color,
      }, ids.slice((n - 1) * DESKS_PER_FLOOR, n * DESKS_PER_FLOOR)));
    }
  });
  const ceo = presentAgents.find(isCeo);
  if (ceo) floors.push(executiveFloor(ceo, floors.length));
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
