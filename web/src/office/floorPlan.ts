/**
 * The redesigned floors as data: every number comes from the Claude Design boards via the spec
 * (docs/superpowers/specs/2026-12-13-floors-redesign-design.md). Pure data, no three.js.
 *
 * Coordinates are floor tiles: tile (x, y) covers [x, x+1) x [y, y+1). Fractional values place a
 * model; `coveredTiles` turns an area into the whole tiles that block walking.
 */
import type { Facing, Side } from './iso';
import type { Pt, TileRect } from './tiles';

/** A footprint in tiles; may be fractional. */
export interface Area { x: number; y: number; w: number; h: number }

export type PieceKind =
  | 'desk' | 'chair' | 'low-shelf' | 'bookshelf' | 'window-seat' | 'plant' | 'team-table' | 'stool' | 'feature'
  | 'water-cooler' | 'fridge' | 'snack-shelf' | 'arcade' | 'pinball' | 'island' | 'tv-unit' | 'sofa'
  | 'armchair' | 'coffee-table' | 'ottoman'
  | 'reception' | 'hiring-desk' | 'office-chair' | 'coffee-bar' | 'credenza' | 'standing-table'
  | 'stanchion' | 'rope' | 'planter-box' | 'luggage-cart' | 'side-cabinet'
  // Floors redesign 2: the shared kit, then Academic, Design and Engineering (each draws the model of its name).
  | 'glass-wall' | 'beanbag'
  | 'banker-lamp' | 'lectern' | 'lecture-bench' | 'globe' | 'library-ladder'
  | 'plotter' | 'paper-roll-rack' | 'easel' | 'cutting-table' | 'desk-divider'
  | 'server-rack' | 'ping-pong-table' | 'whiteboard' | 'maker-bench' | 'drinks-cooler'
  // PR B: Finance, Game Development and Healthcare.
  | 'desk-corner' | 'brass-bull'
  | 'foosball-table' | 'vr-pad'
  | 'partition-panel' | 'exam-bed' | 'curtain' | 'iv-stand' | 'sink-counter' | 'pharmacy-shelf' | 'filing-cabinet'
  | 'nurses-counter' | 'counter-ledge' | 'waiting-bench' | 'desk-lamp'
  // PR C: Marketing, Paid Media and Support.
  | 'stage' | 'mic-stand' | 'photo-sweep' | 'softbox' | 'camera-tripod' | 'prop-stand' | 'brainstorm-board' | 'pouf'
  | 'console-end' | 'broadcast-desk' | 'vending-fridge' | 'light-box' | 'supervisor-rail'
  | 'cubicle-panel' | 'status-light' | 'quiet-booth' | 'gong' | 'help-bar';

/** A piece's colour override: one of the theme's accents, or a fixed hex colour the board draws on every theme. */
export type PieceTint = 'accent' | 'accent2' | `#${string}`;

/** A standing piece. `blocks`: the tile kind it leaves under it ('chair' is walkable), or null for none. */
export interface Piece {
  kind: PieceKind; area: Area; facing: Facing; blocks: 'furniture' | 'chair' | null;
  /** Where a board draws this piece in another colour than its kind's role: a theme accent, or a fixed colour. */
  tint?: PieceTint;
}

export type WallKind = 'window' | 'art' | 'clock' | 'neon' | 'feature-wall' | 'key-board' | 'project-board'
  // Floors redesign 2 (PR A's six; each hangs the `wall-<kind>` model).
  | 'blackboard' | 'swatch-wall' | 'pin-board' | 'build-wall' | 'sprint-board' | 'screen'
  // PR B.
  | 'ticker-tape' | 'vault-door' | 'first-aid-sign' | 'wall-cabinet'
  // PR C.
  | 'backdrop' | 'foam-panel' | 'on-air-sign';
/** The shapes a `neon` wall piece can take; without one it is the lobby's bolt-in-a-ring sign. */
export type NeonShape = 'gamepad' | 'star' | 'heart' | 'play' | 'bolt' | 'arrow';
/** Hung on the inner face of a wall, from `from` to `to` along it, between heights `bottom` and `top`. */
export interface WallPiece { kind: WallKind; side: Side; from: number; to: number; bottom: number; top: number; shape?: NeonShape }

export interface Zone { role: 'floorWork' | 'corridor' | 'floorBreak'; area: Area }
/** A round rug's area is its bounding square. */
export interface Rug { shape: 'rect' | 'round'; area: Area }
export interface Light { kind: 'pendant' | 'floor-lamp' | 'chandelier'; x: number; y: number }

export type DeskModel = 'desk' | 'reading-desk' | 'bench-desk' | 'trading-desk' | 'battle-desk' | 'clinic-desk' | 'lab-bench' | 'console-desk';

/**
 * One of the twelve desks: where its model stands (`deskArea`, maybe fractional) and the whole tiles it blocks
 * (`desk`), the chair tile the agent walks to, the point it sits at, the way it faces when seated, its model and its
 * number of screens.
 */
export interface StationPlan {
  number: number; deskArea: Area; desk: TileRect; chair: Pt; seat: { x: number; y: number }; facing: Facing;
  model: DeskModel; screens: 1 | 2;
}

/** A station; `desk` is the bounding rect of the tiles `deskArea` covers. */
export function station(number: number, deskArea: Area, facing: Facing, chair: Pt, seat: { x: number; y: number },
  model: DeskModel = 'desk', screens: 1 | 2 = 1): StationPlan {
  const tiles = coveredTiles(deskArea);
  const xs = tiles.map((t) => t.x), ys = tiles.map((t) => t.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return {
    number, deskArea, desk: { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 }, chair, seat, facing, model, screens,
  };
}

/** `stand` and `sit` are generic: the spot's id names the place (`gong`, `server-room`, `vr-pad:0`, ...). */
export type SpotKind = 'coffee' | 'water' | 'window' | 'beside' | 'tv' | 'arcade' | 'pinball' | 'lounge' | 'stand' | 'sit';
export interface SpotPlan { id: string; kind: SpotKind; at: Pt; facing: Facing; sit: boolean; seat: { x: number; y: number } | null }

export interface FloorPlan {
  zones: Zone[]; rugs: Rug[]; pieces: Piece[]; wall: WallPiece[]; lights: Light[];
  stations: StationPlan[]; spots: SpotPlan[];
}

/** The tile indices on one axis covered by [a, b]: those whose centre lies inside, else the one holding the midpoint. */
function coveredAxis(a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = Math.ceil(a - 0.5); i + 0.5 <= b; i++) out.push(i);
  return out.length > 0 ? out : [Math.floor((a + b) / 2)];
}

/** The whole tiles an area blocks (spec Ruling 2). */
export function coveredTiles(a: Area): Pt[] {
  const xs = coveredAxis(a.x, a.x + a.w);
  const ys = coveredAxis(a.y, a.y + a.h);
  return xs.flatMap((x) => ys.map((y) => ({ x, y })));
}

/** Helpers the plan files share. */
export const area = (x: number, y: number, w: number, h: number): Area => ({ x, y, w, h });
/** In the theme's `accent2` where the board draws it so, not its kind's usual colour. */
export const inAccent2 = (p: Piece): Piece => ({ ...p, tint: 'accent2' });
/** In the theme's `accent` where the board draws it so (for kinds whose colour role is `accent2`). */
export const inAccent = (p: Piece): Piece => ({ ...p, tint: 'accent' });
/** In a fixed colour the board draws on every theme. */
export const inColour = (p: Piece, hex: `#${string}`): Piece => ({ ...p, tint: hex });
export const piece = (kind: PieceKind, a: Area, facing: Facing = 'down', blocks: Piece['blocks'] = 'furniture'): Piece =>
  ({ kind, area: a, facing, blocks });
/** A small piece centred on a point. */
const at = (kind: PieceKind, x: number, y: number, size: number, facing: Facing = 'down', blocks: Piece['blocks'] = 'furniture'): Piece =>
  piece(kind, area(x - size / 2, y - size / 2, size, size), facing, blocks);
const plant = (x: number, y: number): Piece => at('plant', x, y, 0.6);
const stool = (x: number, y: number, facing: Facing): Piece => at('stool', x, y, 0.34, facing, null);
export const wall = (kind: WallKind, side: Side, from: number, to: number, bottom: number, top: number, shape?: NeonShape): WallPiece =>
  (shape === undefined ? { kind, side, from, to, bottom, top } : { kind, side, from, to, bottom, top, shape });

// Spec "Pods and desks": pod origins A (2, 3), B (8, 3), C (2, 9); desks two by two, back to back.
const POD_ORIGINS: Pt[] = [{ x: 2, y: 3 }, { x: 8, y: 3 }, { x: 2, y: 9 }];
const STATIONS: StationPlan[] = POD_ORIGINS.flatMap(({ x: px, y: py }, pod) => [
  station(pod * 4 + 1, area(px, py, 2, 1), 'down', { x: px, y: py - 1 }, { x: px + 1, y: py - 0.45 }),
  station(pod * 4 + 2, area(px + 2, py, 2, 1), 'down', { x: px + 2, y: py - 1 }, { x: px + 3, y: py - 0.45 }),
  station(pod * 4 + 3, area(px, py + 1, 2, 1), 'up', { x: px, y: py + 2 }, { x: px + 1, y: py + 2.45 }),
  station(pod * 4 + 4, area(px + 2, py + 1, 2, 1), 'up', { x: px + 2, y: py + 2 }, { x: px + 3, y: py + 2.45 }),
]);

export const spot = (id: string, kind: SpotKind, x: number, y: number, facing: Facing, seat: { x: number; y: number } | null = null): SpotPlan =>
  ({ id, kind, at: { x, y }, facing, sit: seat !== null, seat });

export const DEPARTMENT_PLAN: FloorPlan = {
  // Spec "Zones (floor colour)".
  zones: [
    { role: 'floorWork', area: area(1, 1, 12, 13) },
    { role: 'corridor', area: area(13, 1, 1.5, 13) },
    { role: 'floorBreak', area: area(14.5, 1, 6.5, 13) },
  ],
  // Spec "Pods and desks", "Team bay", "Commons".
  rugs: [
    { shape: 'rect', area: area(1.45, 1.85, 5.1, 4.3) },
    { shape: 'rect', area: area(7.45, 1.85, 5.1, 4.3) },
    { shape: 'rect', area: area(1.45, 7.85, 5.1, 4.3) },
    { shape: 'round', area: area(7.65, 7.85, 4.7, 4.7) },
    { shape: 'rect', area: area(14.9, 8.3, 5.85, 5.2) },
  ],
  pieces: [
    // Team bay.
    piece('feature', area(8.2, 8.1, 3.4, 0.5)),
    piece('team-table', area(8.7, 9.75, 2.6, 1.2)),
    stool(9.2, 11.4, 'up'), stool(10.0, 11.4, 'up'), stool(10.8, 11.4, 'up'),
    stool(8.3, 10.35, 'right'), stool(11.7, 10.35, 'left'),
    // Spine.
    piece('low-shelf', area(12.5, 2.2, 0.5, 3.6), 'left'),
    piece('low-shelf', area(12.5, 8.2, 0.5, 3.6), 'left'),
    // Commons: the lift wall.
    piece('water-cooler', area(14.25, 1.2, 0.5, 0.5)),
    piece('fridge', area(15.1, 1.1, 0.8, 0.8)),
    piece('snack-shelf', area(16.0, 1.05, 0.95, 0.5)),
    piece('arcade', area(18.2, 1.1, 0.8, 0.9)),
    piece('pinball', area(19.35, 1.1, 0.7, 1.8)),
    // Pantry island.
    piece('island', area(15.2, 5.2, 3.0, 0.9)),
    stool(15.8, 6.6, 'up'), stool(16.7, 6.6, 'up'), stool(17.6, 6.6, 'up'),
    // Lounge.
    piece('tv-unit', area(16.2, 8.5, 3.0, 0.6)),
    piece('sofa', area(16.2, 11.9, 3.0, 1.0), 'up', 'chair'),
    inAccent2(piece('armchair', area(15.0, 10.0, 1.0, 1.1), 'right')),
    piece('coffee-table', area(16.9, 10.2, 1.6, 0.8)),
    piece('ottoman', area(19.5, 10.2, 0.75, 0.8)),
    // Work-area edges.
    piece('window-seat', area(1.1, 6.05, 1.0, 1.1), 'right', 'chair'),
    piece('bookshelf', area(1.05, 8.5, 0.5, 2.2), 'right'),
    plant(1.5, 1.5), plant(12.6, 1.5), plant(20.5, 1.5), plant(1.5, 13.5), plant(6.6, 13.5), plant(13.7, 13.5), plant(20.45, 13.5),
  ],
  // Spec "Walls, windows and quarter turns", read against the Design board (it shows a fourth frame).
  wall: [
    wall('window', 'north', 1.8, 4.6, 0.6, 2.1),
    wall('window', 'north', 5.6, 8.4, 0.6, 2.1),
    wall('window', 'north', 9.4, 12.2, 0.6, 2.1),
    wall('art', 'west', 1.8, 2.8, 1.2, 1.9),
    wall('art', 'west', 3.0, 4.2, 1.2, 1.9),
    wall('clock', 'west', 6.35, 6.85, 1.6, 2.1),
    wall('art', 'west', 11.2, 12.2, 1.2, 1.9),
    wall('art', 'north', 14.3, 14.9, 1.3, 1.8),
    wall('neon', 'north', 19.0, 19.8, 1.4, 2.0),
  ],
  // Spec "Light".
  lights: [
    { kind: 'pendant', x: 4.0, y: 4.0 }, { kind: 'pendant', x: 10.0, y: 4.0 }, { kind: 'pendant', x: 4.0, y: 10.0 },
    { kind: 'pendant', x: 10.0, y: 10.35 }, { kind: 'pendant', x: 16.7, y: 5.65 },
    { kind: 'floor-lamp', x: 19.6, y: 12.5 }, { kind: 'floor-lamp', x: 1.5, y: 5.6 },
  ],
  stations: STATIONS,
  // Spec "Wander spots".
  spots: [
    spot('coffee', 'coffee', 16, 4, 'down'),
    spot('water', 'water', 14, 2, 'up'),
    spot('tv:0', 'tv', 17, 12, 'up', { x: 17.2, y: 12.4 }),
    spot('tv:1', 'tv', 18, 12, 'up', { x: 18.2, y: 12.4 }),
    spot('arcade', 'arcade', 18, 2, 'up'),
    spot('pinball', 'pinball', 19, 3, 'up'),
    spot('lounge', 'lounge', 1, 6, 'right', { x: 1.6, y: 6.6 }),
    spot('window:0', 'window', 3, 1, 'up'),
    spot('window:1', 'window', 10, 1, 'up'),
  ],
};

/** One lobby lounge, `dx` tiles east of the west one (spec "Lobby" row 5). */
const lounge = (dx: number): Piece[] => [
  inAccent2(piece('sofa', area(2.4 + dx, 8.4, 0.9, 3.9), 'right', 'chair')),
  piece('armchair', area(4.8 + dx, 9.0, 1.2, 1.1), 'down', 'chair'),
  piece('armchair', area(6.4 + dx, 9.0, 1.2, 1.1), 'down', 'chair'),
  piece('coffee-table', area(5.0 + dx, 10.7, 1.9, 1.1)),
  piece('ottoman', area(7.4 + dx, 10.8, 0.6, 0.6)),
];

export const LOBBY_PLAN: FloorPlan = {
  zones: [{ role: 'floorWork', area: area(1, 1, 20, 13) }],
  rugs: [
    { shape: 'rect', area: area(2.2, 2.7, 4.7, 4.2) },
    { shape: 'rect', area: area(2.9, 8.9, 5.7, 4.4) },
    { shape: 'rect', area: area(14.1, 8.9, 5.7, 4.4) },
    { shape: 'rect', area: area(10.2, 4.3, 2.6, 9.6) },
    { shape: 'rect', area: area(18.1, 2.7, 2.5, 2.5) },
  ],
  pieces: [
    // 1 Reception.
    piece('reception', area(9.5, 2.6, 4.0, 0.7)),
    piece('office-chair', area(11.2, 1.55, 0.6, 0.6), 'up', 'chair'),
    plant(7.5, 1.6),
    // 2 Hiring nook.
    piece('hiring-desk', area(3.0, 3.4, 2.9, 1.2)),
    piece('office-chair', area(4.15, 2.4, 0.6, 0.6), 'up', 'chair'),
    inAccent2(piece('armchair', area(2.6, 5.6, 1.4, 0.9), 'up', 'chair')),
    inAccent2(piece('armchair', area(4.5, 5.6, 1.3, 0.9), 'up', 'chair')),
    piece('bookshelf', area(4.4, 1.05, 2.2, 0.5)),
    plant(3.2, 1.6),
    // 3 Projects wall.
    piece('credenza', area(18.3, 1.05, 2.3, 0.55)),
    piece('standing-table', area(18.4, 3.4, 1.9, 0.9)),
    stool(18.75, 4.8, 'up'), stool(19.4, 4.8, 'up'), stool(20.0, 4.8, 'up'),
    // 4 Coffee bar.
    piece('coffee-bar', area(0.7, 5.9, 1.1, 3.3), 'right'),
    // 5 Lounges.
    ...lounge(0), ...lounge(11.2),
    // 6 Arrival runner: posts and ropes either side, planters at the door.
    at('stanchion', 10.0, 11.9, 0.3, 'down', null), at('stanchion', 10.0, 13.4, 0.3, 'down', null),
    at('stanchion', 13.0, 11.9, 0.3, 'down', null), at('stanchion', 13.0, 13.4, 0.3, 'down', null),
    piece('rope', area(9.95, 11.9, 0.1, 1.5), 'right', null),
    piece('rope', area(12.95, 11.9, 0.1, 1.5), 'left', null),
    piece('planter-box', area(8.1, 13.3, 1.6, 0.6)),
    piece('planter-box', area(13.2, 13.3, 1.6, 0.6)),
    // 7 Lift.
    piece('water-cooler', area(14.25, 1.2, 0.5, 0.5)),
    piece('luggage-cart', area(15.0, 0.95, 1.2, 0.9)),
    piece('side-cabinet', area(16.55, 1.05, 0.4, 0.5)),
    // Corners.
    plant(1.5, 13.4), plant(7.0, 13.6), plant(20.5, 13.4), plant(20.6, 9.0),
  ],
  wall: [
    wall('feature-wall', 'north', 8.6, 13.4, 0.7, 2.7),
    wall('key-board', 'north', 9.2, 10.0, 1.3, 2.2),
    wall('neon', 'north', 10.7, 11.6, 1.3, 2.2),
    wall('clock', 'north', 12.4, 12.8, 1.3, 2.2),
    wall('project-board', 'north', 18.3, 20.6, 1.1, 2.1),
    wall('art', 'north', 6.9, 7.8, 1.2, 1.9),
    wall('clock', 'west', 7.4, 7.9, 1.6, 2.1),
    wall('art', 'west', 2.0, 3.0, 1.2, 1.9),
    wall('art', 'west', 3.4, 4.4, 1.2, 1.9),
  ],
  lights: [
    { kind: 'pendant', x: 10.5, y: 2.9 }, { kind: 'pendant', x: 12.5, y: 2.9 }, { kind: 'pendant', x: 19.4, y: 3.9 },
    { kind: 'floor-lamp', x: 6.5, y: 3.2 }, { kind: 'floor-lamp', x: 3.6, y: 12.8 }, { kind: 'floor-lamp', x: 14.8, y: 12.8 },
    { kind: 'chandelier', x: 9.0, y: 6.0 },
  ],
  stations: [],
  spots: [],
};

/** The CEO's chair at the executive desk: the one seat on the top floor (CEO spec §9.2). */
export const EXECUTIVE_SEAT = { chair: { x: 7, y: 2 }, seat: { x: 7.45, y: 2.7 }, facing: 'down' } as const satisfies { chair: Pt; seat: { x: number; y: number }; facing: Facing };

/** Leather and dark wood the suite keeps on every theme. */
const COGNAC = '#7a3e22';
const EBONY = '#1f1a17';

/**
 * The CEO's office (CEO spec §9.2): an executive desk facing the room with a credenza and bookshelves behind it, a
 * corner office walled in glass, a meeting table under a chandelier, and a lounge. One seat and no wander spots: the CEO
 * stays at its desk.
 */
export const EXECUTIVE_PLAN: FloorPlan = {
  zones: [
    { role: 'floorWork', area: area(1, 1, 12, 13) },
    { role: 'floorBreak', area: area(13, 1, 8, 13) },
  ],
  rugs: [
    { shape: 'rect', area: area(4.4, 2.1, 6.2, 4.6) },
    { shape: 'rect', area: area(1.7, 7.8, 5.0, 4.4) },
    { shape: 'round', area: area(14.0, 8.4, 5.4, 5.4) },
  ],
  pieces: [
    // The executive desk, its chair and the wall behind it.
    piece('hiring-desk', area(5.9, 3.3, 3.2, 1.3)),
    inColour(piece('office-chair', area(7.15, 2.4, 0.6, 0.6), 'up', 'chair'), EBONY),
    piece('credenza', area(5.2, 1.05, 3.6, 0.55)),
    piece('bookshelf', area(2.0, 1.05, 2.4, 0.5)),
    piece('bookshelf', area(9.6, 1.05, 2.4, 0.5)),
    // Two guest chairs across the desk.
    inColour(piece('armchair', area(6.0, 5.5, 0.9, 0.9), 'up', 'chair'), COGNAC),
    inColour(piece('armchair', area(8.0, 5.5, 0.9, 0.9), 'up', 'chair'), COGNAC),
    piece('globe', area(3.0, 3.7, 0.6, 0.6)),
    // The corner office's glass, open below it to the rest of the floor.
    piece('glass-wall', area(12.85, 1.0, 0.14, 4.4), 'right'),
    // The meeting table.
    piece('team-table', area(2.4, 9.3, 3.2, 1.3)),
    inColour(piece('office-chair', area(2.7, 8.4, 0.6, 0.6), 'up', 'chair'), EBONY),
    inColour(piece('office-chair', area(3.7, 8.4, 0.6, 0.6), 'up', 'chair'), EBONY),
    inColour(piece('office-chair', area(4.7, 8.4, 0.6, 0.6), 'up', 'chair'), EBONY),
    inColour(piece('office-chair', area(2.7, 10.9, 0.6, 0.6), 'down', 'chair'), EBONY),
    inColour(piece('office-chair', area(3.7, 10.9, 0.6, 0.6), 'down', 'chair'), EBONY),
    inColour(piece('office-chair', area(4.7, 10.9, 0.6, 0.6), 'down', 'chair'), EBONY),
    // The lounge.
    inColour(piece('sofa', area(15.2, 11.9, 3.0, 1.0), 'up', 'chair'), COGNAC),
    inColour(piece('armchair', area(13.9, 9.7, 1.0, 1.1), 'right', 'chair'), COGNAC),
    inColour(piece('armchair', area(18.5, 9.7, 1.0, 1.1), 'left', 'chair'), COGNAC),
    piece('coffee-table', area(15.7, 9.9, 2.0, 0.9)),
    // By the lift.
    piece('side-cabinet', area(15.6, 1.05, 0.4, 0.5)),
    piece('credenza', area(18.4, 1.05, 2.3, 0.55)),
    plant(1.5, 1.5), plant(12.2, 6.2), plant(13.6, 1.5), plant(20.5, 6.5), plant(1.5, 13.4), plant(12.6, 13.4), plant(20.5, 13.4),
  ],
  wall: [
    wall('art', 'north', 5.8, 8.2, 1.3, 2.2),
    wall('window', 'north', 13.3, 15.4, 0.6, 2.1),
    wall('art', 'north', 18.8, 20.3, 1.3, 2.0),
    wall('art', 'west', 2.0, 3.2, 1.2, 2.0),
    wall('clock', 'west', 4.6, 5.1, 1.6, 2.1),
    wall('screen', 'west', 8.4, 11.6, 1.0, 2.2),
  ],
  lights: [
    { kind: 'pendant', x: 7.5, y: 4.0 },
    { kind: 'chandelier', x: 4.0, y: 9.95 },
    { kind: 'chandelier', x: 16.7, y: 10.6 },
    { kind: 'floor-lamp', x: 10.6, y: 2.6 },
    { kind: 'floor-lamp', x: 14.4, y: 12.6 },
    { kind: 'floor-lamp', x: 19.6, y: 12.6 },
  ],
  stations: [],
  spots: [],
};
