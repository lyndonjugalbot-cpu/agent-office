/** Pixels per tile at 1x. */
export const TILE = 16;
export const LOBBY_DEPTH = 8;
export const CORRIDOR_WIDTH = 3;
export const ROOM_INNER_WIDTH = 13;
export const ROOM_BACK = 2;
export const DESK_BAND = 3;
export const ROOM_FRONT = 2;
export const WALL = 1;
/** One building floor: 22 x 15 tiles including the wall ring (inner 20 x 13). */
export const FLOOR_W = 22;
export const FLOOR_D = 15;

export type TileKind = 'void' | 'wall' | 'backWall' | 'floor' | 'door' | 'desk' | 'chair' | 'furniture';

/** Tile coordinates; y grows downward. */
export interface Pt { x: number; y: number }
export interface TileRect { x: number; y: number; w: number; h: number }
