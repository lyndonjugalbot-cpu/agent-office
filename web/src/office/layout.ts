import type { Department, HiredAgent } from '@agent-office/shared';
import { FLOOR_D, FLOOR_W, type Pt, type TileKind, type TileRect } from './tiles';

export interface DeskMap { agentId: number; deskIndex: number; desk: TileRect; chair: Pt }
/** Anything with a tile grid (a `FloorMap`). */
export interface Grid { width: number; height: number; tiles: TileKind[] }
export type SpotKind = 'coffee' | 'water' | 'sofa' | 'window' | 'beside';
export interface Spot { id: string; kind: SpotKind; at: Pt; division: string | null; besideAgentId: number | null }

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
  work: TileRect | null;
  breakCorner: TileRect | null;
  /** deskIndex is 0-11 on this floor. */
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
  /** The themed feature piece against the break corner's back wall (server, easel, board, shelf). */
  feature: TileRect | null;
  /** A meeting table in the break corner (department) or waiting table (lobby). */
  meetingTable: TileRect | null;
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
    work: null, breakCorner: null, desks: [],
    windows: [{ x: 1, y: 0 }, { x: 13, y: 0 }],
    plants: [], lift, entrance: null,
    coffee: { x: 0, y: 0 }, water: { x: 0, y: 0 }, sofas: [],
    hiringDesk: null, projectBoard: null, feature: null, meetingTable: null, spots: [],
  };
}

function fillRect(f: Grid, r: TileRect, k: TileKind): void {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) f.tiles[y * f.width + x] = k;
}
function setTile(f: Grid, p: Pt, k: TileKind): void { f.tiles[p.y * f.width + p.x] = k; }

function lobbyFloor(): FloorMap {
  const f = floorShell({ id: 'lobby', kind: 'lobby', division: null, number: 0, label: 'Lobby', color: LOBBY_COLOUR });
  f.entrance = { x: 11, y: FLOOR_D - 1 };
  setTile(f, f.entrance, 'door');
  f.hiringDesk = { x: 3, y: 4, w: 3, h: 1 };
  f.projectBoard = { x: 16, y: 4, w: 3, h: 1 };
  f.coffee = { x: 1, y: 8 };
  f.water = { x: 20, y: 8 };
  f.sofas = [{ x: 5, y: 13, w: 2, h: 1 }, { x: 15, y: 13, w: 2, h: 1 }];
  f.plants = [{ x: 1, y: 1 }, { x: 20, y: 1 }, { x: 1, y: 13 }, { x: 20, y: 13 }];
  f.feature = { x: 9, y: 1, w: 4, h: 1 };
  f.meetingTable = { x: 10, y: 11, w: 3, h: 1 };
  fillRect(f, f.hiringDesk, 'furniture');
  fillRect(f, f.projectBoard, 'furniture');
  fillRect(f, f.feature, 'furniture');
  fillRect(f, f.meetingTable, 'furniture');
  setTile(f, f.coffee, 'furniture');
  setTile(f, f.water, 'furniture');
  f.sofas.forEach((s) => fillRect(f, s, 'furniture'));
  f.plants.forEach((p) => setTile(f, p, 'furniture'));
  return f;
}

function departmentFloor(base: FloorBase, agentIds: number[]): FloorMap {
  const f = floorShell(base);
  f.work = { x: 1, y: 1, w: 13, h: 13 };
  f.breakCorner = { x: 15, y: 1, w: 6, h: 13 };
  f.plants = [{ x: 1, y: 1 }, { x: 20, y: 13 }, { x: 15, y: 13 }, { x: 12, y: 12 }];
  f.coffee = { x: 20, y: 2 };
  f.water = { x: 20, y: 5 };
  f.sofas = [{ x: 16, y: 13, w: 2, h: 1 }];
  f.feature = { x: 15, y: 1, w: 2, h: 1 };
  f.meetingTable = { x: 16, y: 8, w: 3, h: 2 };
  f.plants.forEach((p) => setTile(f, p, 'furniture'));
  setTile(f, f.coffee, 'furniture');
  setTile(f, f.water, 'furniture');
  f.sofas.forEach((s) => fillRect(f, s, 'furniture'));
  fillRect(f, f.feature, 'furniture');
  fillRect(f, f.meetingTable, 'furniture');

  const division = base.division;
  const spot = (id: string, kind: SpotKind, at: Pt, besideAgentId: number | null = null): Spot =>
    ({ id, kind, at, division, besideAgentId });
  f.spots.push(
    spot('coffee', 'coffee', { x: 19, y: 2 }),
    spot('water', 'water', { x: 19, y: 5 }),
    spot('sofa:0', 'sofa', { x: 16, y: 12 }),
    spot('window:0', 'window', { x: 1, y: 2 }),
    spot('window:1', 'window', { x: 13, y: 1 }),
  );
  f.desks = agentIds.map((agentId, deskIndex) => {
    const band = Math.floor(deskIndex / 4);
    const slot = deskIndex % 4;
    const desk: TileRect = { x: 2 + 3 * slot, y: 3 + 3 * band, w: 2, h: 1 };
    const chair: Pt = { x: desk.x, y: desk.y + 1 };
    fillRect(f, desk, 'desk');
    setTile(f, chair, 'chair');
    f.spots.push(spot(`beside:${agentId}`, 'beside', { x: chair.x + 1, y: chair.y }, agentId));
    return { agentId, deskIndex, desk, chair };
  });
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

/** The floor with its desks gone (desk and chair tiles back to floor, beside spots dropped): what a removed floor's leavers walk through. */
export function emptyFloor(floor: FloorMap): FloorMap {
  const tiles = floor.tiles.slice();
  const out: FloorMap = { ...floor, tiles, desks: [], spots: floor.spots.filter((s) => s.kind !== 'beside') };
  floor.desks.forEach((d) => { fillRect(out, d.desk, 'floor'); setTile(out, d.chair, 'floor'); });
  return out;
}
