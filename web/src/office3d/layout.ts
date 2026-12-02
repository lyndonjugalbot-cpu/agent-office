import { DESKS_PER_ROW, ROOMS_PER_ROW, type Department, type HiredAgent } from '@agent-office/shared';

export const ROOM_WIDTH = 10, ROOM_GAP = 0.5, BASE_DEPTH = 3, ROW_DEPTH = 2.5, DESK_SPACING = 2.2, LOBBY_DEPTH = 4;

/** A rectangle on the floor plane; x, z is its min corner. */
export interface Rect { x: number; z: number; width: number; depth: number }
export interface RoomLayout {
  division: string;
  label: string;
  color: string;
  rect: Rect;
  /** `position` is the desk's centre on the floor plane, [x, z]. */
  desks: Array<{ agentId: number; deskIndex: number; position: [number, number] }>;
}
export interface OfficeLayout { lobby: Rect; rooms: RoomLayout[]; bounds: Rect }

const LOBBY_WIDTH = ROOMS_PER_ROW * ROOM_WIDTH + (ROOMS_PER_ROW - 1) * ROOM_GAP;

/**
 * The floor plan: the lobby at the front (z = 0), then one room per department in division order, ROOMS_PER_ROW to a
 * grid row. A room's depth grows by ROW_DEPTH per row of DESKS_PER_ROW desks; a grid row is as deep as its deepest
 * room. Desks follow the department's `agentIds`; agents that are not in `agents` (or are fired) get no desk.
 */
export function layoutOffice(departments: Department[], agents: HiredAgent[]): OfficeLayout {
  const present = new Set(agents.filter((a) => a.firedAt === null).map((a) => a.id));
  const lobby: Rect = { x: 0, z: 0, width: LOBBY_WIDTH, depth: LOBBY_DEPTH };
  const sorted = [...departments].sort((a, b) => a.order - b.order);
  const rooms: RoomLayout[] = [];
  let rowZ = LOBBY_DEPTH + ROOM_GAP;
  let rowDepth = 0;

  sorted.forEach((d, i) => {
    const col = i % ROOMS_PER_ROW;
    if (i > 0 && col === 0) {
      rowZ += rowDepth + ROOM_GAP;
      rowDepth = 0;
    }
    const ids = d.agentIds.filter((id) => present.has(id));
    const deskRows = Math.ceil(ids.length / DESKS_PER_ROW);
    const rect: Rect = { x: col * (ROOM_WIDTH + ROOM_GAP), z: rowZ, width: ROOM_WIDTH, depth: BASE_DEPTH + deskRows * ROW_DEPTH };
    rowDepth = Math.max(rowDepth, rect.depth);
    const centreX = rect.x + ROOM_WIDTH / 2;
    const desks = ids.map((agentId, deskIndex) => {
      const row = Math.floor(deskIndex / DESKS_PER_ROW);
      const inRow = Math.min(DESKS_PER_ROW, ids.length - row * DESKS_PER_ROW);
      const slot = deskIndex % DESKS_PER_ROW;
      const x = centreX + (slot - (inRow - 1) / 2) * DESK_SPACING;
      const z = rect.z + BASE_DEPTH / 2 + (row + 0.5) * ROW_DEPTH;
      return { agentId, deskIndex, position: [x, z] as [number, number] };
    });
    rooms.push({ division: d.division, label: d.label, color: d.color, rect, desks });
  });

  const depth = rooms.length === 0 ? LOBBY_DEPTH : rowZ + rowDepth;
  return { lobby, rooms, bounds: { x: 0, z: 0, width: LOBBY_WIDTH, depth } };
}
