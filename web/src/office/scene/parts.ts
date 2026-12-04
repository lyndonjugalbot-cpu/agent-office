/**
 * The floor plan turned into placed 3D pieces. Pure: no three.js, so it can be unit-tested.
 * World units are tiles: a Placed point (x, y) is world (x, 0, y); yaw turns a model that faces +z (iso.ts).
 */
import { FALLBACK_COLOUR, normaliseColour } from '../colour';
import { facingYaw, WALL_HIGH, WALL_LOW } from '../iso';
import type { OfficeMap, RoomMap } from '../layout';
import { ROOM_BACK, WALL, type Pt, type TileKind, type TileRect } from '../tiles';

export interface Placed { x: number; y: number; yaw: number }
export interface Block { rect: TileRect; h: number }
export interface BuildingParts {
  floors: Array<{ x: number; y: number; color: string }>;
  walls: Block[];
  windows: Placed[];
  desks: Array<Placed & { agentId: number }>;
  screens: Array<Placed & { agentId: number }>;
  keyboards: Placed[];
  chairs: Array<Placed & { agentId: number }>;
  plants: Placed[];
  sofas: Placed[];
  coffee: Placed; water: Placed; hiringDesk: Placed; board: Placed;
}

export const FLOOR_COLOUR = '#d4d8de';
/** How much of a room's colour tints its floor. */
const ROOM_TINT = 0.25;
/** Where the screen and keyboard stand across the desk's depth, from its back edge (desk.y). */
export const SCREEN_DEPTH = 0.38, KEYBOARD_DEPTH = 0.62;

const FLOOR_LIKE: ReadonlySet<TileKind> = new Set(['floor', 'door', 'desk', 'chair', 'furniture']);

/** `amount` of `colour` mixed into `base`, as #rrggbb. */
export function mix(base: string, colour: string, amount: number): string {
  const ch = (hex: string, i: number): number => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(base, i) * (1 - amount) + ch(colour, i) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const inRect = (r: TileRect, x: number, y: number): boolean => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const centreOf = (r: TileRect, yaw = 0): Placed => ({ x: r.x + r.w / 2, y: r.y + r.h / 2, yaw });
const tileCentre = (p: Pt, yaw = 0): Placed => ({ x: p.x + 0.5, y: p.y + 0.5, yaw });

/** Ruling 3: the room's top wall row and its backWall rows, as one block. */
const bandOf = (room: RoomMap): TileRect => ({ x: room.inner.x, y: room.rect.y, w: room.inner.w, h: WALL + ROOM_BACK });

export function buildingParts(map: OfficeMap, opts: { sitting: boolean }): BuildingParts {
  const kind = (x: number, y: number): TileKind =>
    x < 0 || y < 0 || x >= map.width || y >= map.height ? 'void' : map.tiles[y * map.width + x];
  const floorLike = (x: number, y: number): boolean => FLOOR_LIKE.has(kind(x, y));

  const bands = map.rooms.map(bandOf);
  const tints = map.rooms.map((r) => mix(FLOOR_COLOUR, normaliseColour(r.color, FALLBACK_COLOUR), ROOM_TINT));

  const floors: BuildingParts['floors'] = [];
  const walls: Block[] = bands.map((rect) => ({ rect, h: WALL_HIGH }));
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const k = kind(x, y);
      if (FLOOR_LIKE.has(k)) {
        const room = map.rooms.findIndex((r) => inRect(r.rect, x, y));
        floors.push({ x, y, color: room < 0 ? FLOOR_COLOUR : tints[room] });
      } else if (k === 'wall' && !bands.some((b) => inRect(b, x, y))) {
        // Ruling 4: low where the tile to the north, west or north-west is floor-like.
        const low = floorLike(x, y - 1) || floorLike(x - 1, y) || floorLike(x - 1, y - 1);
        walls.push({ rect: { x, y, w: 1, h: 1 }, h: low ? WALL_LOW : WALL_HIGH });
      }
    }
  }

  const desks: BuildingParts['desks'] = [];
  const screens: BuildingParts['screens'] = [];
  const keyboards: Placed[] = [];
  const chairs: BuildingParts['chairs'] = [];
  for (const room of map.rooms) {
    for (const { agentId, desk, chair } of room.desks) {
      const column = chair.x + 0.5;
      desks.push({ agentId, ...centreOf(desk) });
      screens.push({ agentId, x: column, y: desk.y + SCREEN_DEPTH, yaw: 0 });
      keyboards.push({ x: column, y: desk.y + KEYBOARD_DEPTH, yaw: 0 });
      // The chair's back faces the camera; without a sit clip it is pushed back so the standing figure isn't inside it.
      chairs.push({ agentId, x: column, y: chair.y + 0.5 + (opts.sitting ? 0 : 0.5), yaw: facingYaw('up') });
    }
  }

  return {
    floors,
    walls,
    windows: map.rooms.flatMap((r) => r.windows.map((w) => ({ x: w.x + 0.5, y: r.inner.y + ROOM_BACK, yaw: 0 }))),
    desks, screens, keyboards, chairs,
    plants: [...map.plants, ...map.rooms.map((r) => r.plant)].map((p) => tileCentre(p)),
    // Sofas stand against the lobby's front wall, facing into the lobby; their spots are on the north side.
    sofas: map.sofas.map((s) => centreOf(s, facingYaw('up'))),
    // The coffee machine and the water cooler face their spots, which are beside them.
    coffee: tileCentre(map.coffee, facingYaw('right')),
    water: tileCentre(map.water, facingYaw('left')),
    hiringDesk: centreOf(map.hiringDesk),
    board: centreOf(map.projectBoard),
  };
}
