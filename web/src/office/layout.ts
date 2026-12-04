import { DESKS_PER_ROW, ROOMS_PER_ROW, type Department, type HiredAgent } from '@agent-office/shared';
import {
  CORRIDOR_WIDTH, DESK_BAND, LOBBY_DEPTH, ROOM_BACK, ROOM_FRONT, ROOM_INNER_WIDTH, WALL,
  type Pt, type TileKind, type TileRect,
} from './tiles';

export interface DeskMap { agentId: number; deskIndex: number; desk: TileRect; chair: Pt }
export interface RoomMap {
  division: string; label: string; color: string;
  /** Including walls. */
  rect: TileRect;
  inner: TileRect;
  door: Pt;
  desks: DeskMap[];
  windows: Pt[];
  /** The potted plant in the back-left floor corner. */
  plant: Pt;
}
export type SpotKind = 'coffee' | 'water' | 'sofa' | 'window' | 'beside';
export interface Spot { id: string; kind: SpotKind; at: Pt; division: string | null; besideAgentId: number | null }
export interface OfficeMap {
  width: number; height: number;
  /** Row-major: index = y * width + x. */
  tiles: TileKind[];
  rooms: RoomMap[];
  lobby: TileRect;
  corridor: TileRect | null;
  entrance: Pt;
  hiringDesk: TileRect;
  projectBoard: TileRect;
  coffee: Pt;
  water: Pt;
  sofas: TileRect[];
  plants: Pt[];
  spots: Spot[];
}

const ROOM_OUTER_WIDTH = ROOM_INNER_WIDTH + 2 * WALL;
const CORRIDOR_X = ROOM_OUTER_WIDTH; // 15 (x = 14 is the left room's corridor wall)
const RIGHT_X = CORRIDOR_X + CORRIDOR_WIDTH; // 18
const WIDTH = RIGHT_X + ROOM_OUTER_WIDTH; // 33

export function tileAt(map: OfficeMap, p: Pt): TileKind {
  if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) return 'void';
  return map.tiles[p.y * map.width + p.x];
}

export function walkable(map: OfficeMap, p: Pt): boolean {
  const k = tileAt(map, p);
  return k === 'floor' || k === 'door' || k === 'chair';
}

const depthFor = (deskCount: number): number =>
  ROOM_BACK + DESK_BAND * Math.max(1, Math.ceil(deskCount / DESKS_PER_ROW)) + ROOM_FRONT;

/**
 * The floor plan on a tile grid: the lobby at the bottom, then one room per department that has present agents, in
 * `order`, ROOMS_PER_ROW to a grid row; grid row 0 is nearest the lobby and later rows stack upward.
 */
export function layoutOffice(departments: Department[], agents: HiredAgent[]): OfficeMap {
  const present = new Set(agents.filter((a) => a.firedAt === null).map((a) => a.id));
  const entries = [...departments]
    .sort((a, b) => a.order - b.order)
    .map((d) => ({ d, ids: d.agentIds.filter((id) => present.has(id)) }))
    .filter((e) => e.ids.length > 0);

  const gridRows: Array<typeof entries> = [];
  entries.forEach((e, i) => {
    if (i % ROOMS_PER_ROW === 0) gridRows.push([]);
    gridRows[gridRows.length - 1].push(e);
  });
  const depths = gridRows.map((row) => Math.max(...row.map((e) => depthFor(e.ids.length))));

  const hasRooms = gridRows.length > 0;
  const height = WALL + depths.reduce((s, d) => s + d + WALL, 0) + LOBBY_DEPTH + WALL;
  const wallY = height - 2 - LOBBY_DEPTH;
  const lobbyTop = height - 1 - LOBBY_DEPTH;
  const tiles: TileKind[] = new Array<TileKind>(WIDTH * height).fill('void');
  const set = (x: number, y: number, k: TileKind): void => { tiles[y * WIDTH + x] = k; };
  const fill = (r: TileRect, k: TileKind): void => {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) set(x, y, k);
  };

  // Shell: everything from the top wall to the lobby wall is wall, then rooms and corridor are carved out.
  fill({ x: 0, y: 0, w: WIDTH, h: wallY + 1 }, 'wall');
  if (hasRooms) {
    fill({ x: CORRIDOR_X, y: 1, w: CORRIDOR_WIDTH, h: wallY }, 'floor'); // down through the opening in the lobby wall
    fill({ x: RIGHT_X + 1, y: 0, w: ROOM_INNER_WIDTH + WALL, h: wallY + 1 }, 'void'); // reclaimed per right room below
  }

  const rooms: RoomMap[] = [];
  const spots: Spot[] = [];
  // Grid row 0 is the bottom one; the top one starts at y = 0.
  const rowTop: number[] = [];
  let y = 0;
  for (let r = gridRows.length - 1; r >= 0; r--) {
    rowTop[r] = y;
    y += depths[r] + WALL;
  }

  gridRows.forEach((row, r) => {
    const depth = depths[r];
    row.forEach(({ d, ids }, col) => {
      const rect: TileRect = { x: col * RIGHT_X, y: rowTop[r], w: ROOM_OUTER_WIDTH, h: depth + 2 * WALL };
      const inner: TileRect = { x: rect.x + WALL, y: rect.y + WALL, w: ROOM_INNER_WIDTH, h: depth };
      fill(rect, 'wall');
      fill(inner, 'floor');
      fill({ x: inner.x, y: inner.y, w: inner.w, h: ROOM_BACK }, 'backWall');
      const door: Pt = { x: col === 0 ? CORRIDOR_X - 1 : RIGHT_X, y: inner.y + depth - 1 };
      set(door.x, door.y, 'door');

      const windows: Pt[] = [{ x: inner.x, y: inner.y + 1 }, { x: inner.x + ROOM_INNER_WIDTH - 1, y: inner.y + 1 }];
      // The plant takes the first floor tile below the left window, so that window's spot moves one tile down.
      const plant: Pt = { x: inner.x, y: inner.y + ROOM_BACK };
      set(plant.x, plant.y, 'furniture');
      windows.forEach((w, i) => spots.push({
        id: `window:${d.division}:${i}`, kind: 'window', division: d.division, besideAgentId: null,
        at: i === 0 ? { x: plant.x, y: plant.y + 1 } : { x: w.x, y: w.y + 1 },
      }));

      const desks: DeskMap[] = ids.map((agentId, deskIndex) => {
        const band = Math.floor(deskIndex / DESKS_PER_ROW);
        const slot = deskIndex % DESKS_PER_ROW;
        const bandY = inner.y + ROOM_BACK + DESK_BAND * band;
        const desk: TileRect = { x: inner.x + 1 + 3 * slot, y: bandY, w: 2, h: 1 };
        const chair: Pt = { x: desk.x, y: bandY + 1 };
        fill(desk, 'desk');
        set(chair.x, chair.y, 'chair');
        spots.push({ id: `beside:${agentId}`, kind: 'beside', at: { x: chair.x + 1, y: chair.y }, division: d.division, besideAgentId: agentId });
        return { agentId, deskIndex, desk, chair };
      });
      rooms.push({ division: d.division, label: d.label, color: d.color, rect, inner, door, desks, windows, plant });
    });
  });

  // Lobby.
  fill({ x: 0, y: wallY, w: WIDTH, h: 1 }, 'wall');
  if (hasRooms) fill({ x: CORRIDOR_X, y: wallY, w: CORRIDOR_WIDTH, h: 1 }, 'floor');
  fill({ x: 0, y: lobbyTop, w: WIDTH, h: LOBBY_DEPTH }, 'wall');
  fill({ x: 1, y: lobbyTop, w: WIDTH - 2, h: LOBBY_DEPTH }, 'floor');
  fill({ x: 0, y: height - 1, w: WIDTH, h: 1 }, 'wall');
  const entrance: Pt = { x: 16, y: height - 1 };
  set(entrance.x, entrance.y, 'door');

  const L = lobbyTop;
  const hiringDesk: TileRect = { x: 4, y: L + 2, w: 3, h: 1 };
  const projectBoard: TileRect = { x: 26, y: L + 2, w: 3, h: 1 };
  const coffee: Pt = { x: 2, y: L + 5 };
  const water: Pt = { x: 30, y: L + 5 };
  const sofas: TileRect[] = [{ x: 8, y: L + 6, w: 2, h: 1 }, { x: 23, y: L + 6, w: 2, h: 1 }];
  const plants: Pt[] = [{ x: 1, y: L }, { x: 31, y: L }];
  fill(hiringDesk, 'furniture');
  fill(projectBoard, 'furniture');
  set(coffee.x, coffee.y, 'furniture');
  set(water.x, water.y, 'furniture');
  sofas.forEach((s) => fill(s, 'furniture'));
  plants.forEach((p) => set(p.x, p.y, 'furniture'));

  const lobbySpots: Spot[] = [
    { id: 'coffee', kind: 'coffee', at: { x: 3, y: L + 5 }, division: null, besideAgentId: null },
    { id: 'water', kind: 'water', at: { x: 29, y: L + 5 }, division: null, besideAgentId: null },
    { id: 'sofa:0', kind: 'sofa', at: { x: 8, y: L + 5 }, division: null, besideAgentId: null },
    { id: 'sofa:1', kind: 'sofa', at: { x: 23, y: L + 5 }, division: null, besideAgentId: null },
  ];

  return {
    width: WIDTH, height, tiles, rooms,
    lobby: { x: 1, y: lobbyTop, w: WIDTH - 2, h: LOBBY_DEPTH },
    corridor: hasRooms ? { x: CORRIDOR_X, y: 1, w: CORRIDOR_WIDTH, h: wallY - 1 } : null,
    entrance, hiringDesk, projectBoard, coffee, water, sofas, plants,
    spots: [...lobbySpots, ...spots],
  };
}
