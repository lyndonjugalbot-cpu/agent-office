/** Pixels per tile at 1x. */
export const TILE = 16;
/** One building floor: 22 x 15 tiles including the wall ring (inner 20 x 13). */
export const FLOOR_W = 22;
export const FLOOR_D = 15;

export type TileKind = 'void' | 'wall' | 'floor' | 'door' | 'desk' | 'chair' | 'furniture';

/** Tile coordinates; y grows downward. */
export interface Pt { x: number; y: number }
export interface TileRect { x: number; y: number; w: number; h: number }
