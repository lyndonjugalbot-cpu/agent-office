/**
 * The Game Development floor, "a game room": data transcribed from the spec's floors/game-development.md (sections 1
 * to 6), itself read from the board. Values the file marks approx are the board's starting point; the parity check
 * moves them.
 */
import { area, inAccent, inAccent2, inColour, piece, spot, station, wall, type FloorPlan, type Piece, type StationPlan } from '../floorPlan';

// Section 1: battle stations along the north wall (1-7, west to east) and the west wall (8-12, north to south).
// One wide monitor each; the stations alternate cyan and pink by number (PR B Ruling 8).
const BD = 'battle-desk' as const;
const STATIONS: StationPlan[] = [
  station(1, area(2.44, 1.16, 1.92, 0.92), 'up', { x: 3, y: 2 }, { x: 3.4, y: 2.36 }, BD, 1),
  station(2, area(4.44, 1.16, 1.92, 0.92), 'up', { x: 5, y: 2 }, { x: 5.4, y: 2.36 }, BD, 1),
  station(3, area(6.44, 1.16, 1.92, 0.92), 'up', { x: 7, y: 2 }, { x: 7.4, y: 2.36 }, BD, 1),
  station(4, area(8.44, 1.16, 1.92, 0.92), 'up', { x: 9, y: 2 }, { x: 9.4, y: 2.36 }, BD, 1),
  station(5, area(10.44, 1.16, 1.92, 0.92), 'up', { x: 11, y: 2 }, { x: 11.4, y: 2.36 }, BD, 1),
  station(6, area(12.44, 1.16, 1.92, 0.92), 'up', { x: 13, y: 2 }, { x: 13.4, y: 2.36 }, BD, 1),
  station(7, area(14.44, 1.16, 1.92, 0.92), 'up', { x: 15, y: 2 }, { x: 15.4, y: 2.36 }, BD, 1),
  station(8, area(1.16, 3.54, 0.92, 1.92), 'left', { x: 2, y: 4 }, { x: 2.36, y: 4.5 }, BD, 1),
  station(9, area(1.16, 5.54, 0.92, 1.92), 'left', { x: 2, y: 6 }, { x: 2.36, y: 6.5 }, BD, 1),
  station(10, area(1.16, 7.54, 0.92, 1.92), 'left', { x: 2, y: 8 }, { x: 2.36, y: 8.5 }, BD, 1),
  station(11, area(1.16, 9.54, 0.92, 1.92), 'left', { x: 2, y: 10 }, { x: 2.36, y: 10.5 }, BD, 1),
  station(12, area(1.16, 11.54, 0.92, 1.92), 'left', { x: 2, y: 12 }, { x: 2.36, y: 12.5 }, BD, 1),
];

/** The board's beanbags: cyan and pink take the theme accents; yellow and green are fixed (PR B Ruling 1). */
const bag = (x: number, y: number, facing: 'up' | 'left' | 'right'): Piece => piece('beanbag', area(x, y, 0.84, 0.84), facing, 'chair');
const cyan = (p: Piece): Piece => inAccent(p);
const yellow = (p: Piece): Piece => inColour(p, '#f2c230');
const green = (p: Piece): Piece => inColour(p, '#4fbf6a');

export const GAME_DEVELOPMENT_PLAN: FloorPlan = {
  // Section 5: the floor, and the console pit.
  zones: [
    { role: 'floorWork', area: area(1, 1, 20, 13) },
    { role: 'floorBreak', area: area(4.5, 4.0, 7.9, 6.5) },
  ],
  rugs: [
    { shape: 'rect', area: area(5.0, 4.4, 6.9, 5.7) },
    { shape: 'round', area: area(14.75, 8.85, 4.9, 4.9) },
  ],
  // Section 2 (the desk rows are the stations).
  pieces: [
    // The arcade corner by the lift.
    piece('arcade', area(18.17, 1.08, 0.76, 0.9)),
    piece('arcade', area(19.12, 1.08, 0.76, 0.9)),
    piece('pinball', area(20.09, 1.08, 0.72, 1.8)),
    piece('bookshelf', area(1.12, 1.31, 0.44, 1.89), 'right'),
    // Foosball, the snack bar and its stools.
    piece('foosball-table', area(14.4, 3.78, 2.2, 1.64), 'up'),
    piece('coffee-bar', area(17.4, 5.2, 3.2, 0.87)),
    piece('stool', area(17.8, 6.35, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(18.8, 6.35, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(19.8, 6.35, 0.4, 0.4), 'up', 'chair'),
    // The console pit: the TV, three beanbags, the table and the magenta sofa.
    piece('tv-unit', area(6.4, 4.66, 4.2, 0.56)),
    cyan(bag(5.38, 6.58, 'right')),
    yellow(bag(5.38, 8.58, 'right')),
    green(bag(10.68, 6.68, 'left')),
    piece('coffee-table', area(7.7, 6.7, 1.6, 0.8), 'up'),
    inAccent2(piece('sofa', area(6.9, 8.5, 3.2, 1.0), 'up', 'chair')),
    piece('water-cooler', area(20.17, 7.7, 0.53, 0.5), 'left'),
    piece('plant', area(20.26, 9.46, 0.48, 0.48)),
    // The handheld corner.
    piece('coffee-table', area(16.6, 10.2, 1.2, 0.75), 'up'),
    inAccent2(bag(15.48, 10.58, 'right')),
    green(bag(18.28, 10.38, 'left')),
    cyan(bag(16.98, 11.98, 'up')),
    piece('plant', area(3.76, 12.96, 0.48, 0.48)),
    piece('plant', area(12.96, 13.16, 0.48, 0.48)),
    // The VR pads (approx, from the board only; walkable, spec Ruling 4).
    piece('vr-pad', area(5.6, 11.0, 2.2, 2.2), 'up', null),
    inAccent2(piece('vr-pad', area(9.1, 11.1, 2.2, 2.2), 'up', null)),
  ],
  // Section 3 (all approx).
  wall: [
    wall('window', 'north', 2.5, 6.0, 0.8, 2.0),
    wall('neon', 'north', 8.5, 9.6, 1.0, 2.0, 'gamepad'),
    wall('window', 'north', 9.7, 13.4, 0.8, 2.0),
    wall('neon', 'north', 14.3, 15.3, 1.0, 2.0, 'star'),
    wall('neon', 'north', 19.2, 20.2, 1.0, 2.0, 'heart'),
    wall('art', 'west', 4.0, 5.4, 1.2, 2.0),
    wall('neon', 'west', 6.7, 7.7, 1.0, 2.0, 'play'),
    wall('art', 'west', 9.4, 10.8, 1.2, 2.0),
    wall('neon', 'west', 12.2, 13.2, 1.0, 2.0, 'bolt'),
  ],
  // Section 4: the handheld corner's floor lamp (the chairs' glow discs are part of the battle desk model).
  lights: [{ kind: 'floor-lamp', x: 20.2, y: 12.9 }],
  stations: STATIONS,
  // Section 6 (PR B Ruling 6: the VR pads and foosball are generic stand spots).
  spots: [
    spot('coffee', 'coffee', 18, 4, 'down'),
    spot('water', 'water', 19, 8, 'right'),
    spot('snack-stool-1', 'coffee', 17, 7, 'up', { x: 18.0, y: 6.55 }),
    spot('snack-stool-3', 'coffee', 19, 7, 'up', { x: 20.0, y: 6.55 }),
    spot('console-sofa', 'tv', 8, 10, 'up', { x: 8.5, y: 9.05 }),
    spot('pit-beanbag-cyan', 'lounge', 4, 7, 'right', { x: 5.8, y: 7.0 }),
    spot('pit-beanbag-yellow', 'lounge', 4, 9, 'right', { x: 5.8, y: 9.0 }),
    spot('pit-beanbag-green', 'lounge', 11, 7, 'left', { x: 11.1, y: 7.1 }),
    spot('vr-1', 'stand', 6, 12, 'up'),
    spot('vr-2', 'stand', 10, 12, 'up'),
    spot('arcade-1', 'arcade', 18, 2, 'up'),
    spot('arcade-2', 'arcade', 19, 2, 'up'),
    spot('pinball', 'pinball', 20, 3, 'up'),
    spot('foosball', 'stand', 15, 6, 'up'),
    spot('handheld-pink', 'lounge', 14, 11, 'right', { x: 15.9, y: 11.0 }),
    spot('handheld-green', 'lounge', 20, 11, 'left', { x: 18.7, y: 10.8 }),
    spot('handheld-cyan', 'lounge', 17, 13, 'up', { x: 17.4, y: 12.4 }),
  ],
};
