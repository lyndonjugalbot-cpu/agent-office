/**
 * The Support floor, "a call centre help desk": data transcribed from the spec's floors/support.md (sections 1 to 6),
 * itself read from the board.
 */
import { area, inAccent, inAccent2, inColour, piece, spot, station, wall, type FloorPlan, type Piece, type StationPlan } from '../floorPlan';

// Section 1: twelve cubicles in four columns of three facing west, one monitor each.
// Column 2's desk covers x = 5, so its chair tile steps east into the walkable aisle x = 6 while keeping exact seat.
const STATIONS: StationPlan[] = [
  station(1, area(2.04, 2.64, 0.92, 1.92), 'left', { x: 3, y: 3 }, { x: 3.18, y: 3.6 }, 'desk', 1),
  station(2, area(2.04, 4.74, 0.92, 1.92), 'left', { x: 3, y: 5 }, { x: 3.18, y: 5.7 }, 'desk', 1),
  station(3, area(2.04, 6.84, 0.92, 1.92), 'left', { x: 3, y: 7 }, { x: 3.18, y: 7.8 }, 'desk', 1),
  station(4, area(4.74, 2.64, 0.92, 1.92), 'left', { x: 6, y: 3 }, { x: 5.88, y: 3.6 }, 'desk', 1),
  station(5, area(4.74, 4.74, 0.92, 1.92), 'left', { x: 6, y: 5 }, { x: 5.88, y: 5.7 }, 'desk', 1),
  station(6, area(4.74, 6.84, 0.92, 1.92), 'left', { x: 6, y: 7 }, { x: 5.88, y: 7.8 }, 'desk', 1),
  station(7, area(7.44, 2.64, 0.92, 1.92), 'left', { x: 8, y: 3 }, { x: 8.58, y: 3.6 }, 'desk', 1),
  station(8, area(7.44, 4.74, 0.92, 1.92), 'left', { x: 8, y: 5 }, { x: 8.58, y: 5.7 }, 'desk', 1),
  station(9, area(7.44, 6.84, 0.92, 1.92), 'left', { x: 8, y: 7 }, { x: 8.58, y: 7.8 }, 'desk', 1),
  station(10, area(10.14, 2.64, 0.92, 1.92), 'left', { x: 11, y: 3 }, { x: 11.28, y: 3.6 }, 'desk', 1),
  station(11, area(10.14, 4.74, 0.92, 1.92), 'left', { x: 11, y: 5 }, { x: 11.28, y: 5.7 }, 'desk', 1),
  station(12, area(10.14, 6.84, 0.92, 1.92), 'left', { x: 11, y: 7 }, { x: 11.28, y: 7.8 }, 'desk', 1),
];

// Three-sided cubicle felt panels, status light and desk lamp per cubicle (all non-blocking so the 1-tile aisles stay open).
const CUBICLE_XS = [1.97, 4.67, 7.37, 10.07];
const CUBICLE_YS = [2.6, 4.7, 6.8];
const CUBICLES: Piece[] = CUBICLE_XS.flatMap((ox) => CUBICLE_YS.flatMap((oy) => [
  piece('cubicle-panel', area(ox + 0.03, oy, 0.05, 2.0), 'right', null),
  piece('cubicle-panel', area(ox + 0.08, oy, 1.45, 0.05), 'down', null),
  piece('cubicle-panel', area(ox + 0.08, oy + 1.95, 1.45, 0.05), 'down', null),
  piece('status-light', area(ox, oy + 0.06, 0.12, 0.12), 'down', null),
  piece('desk-lamp', area(ox + 0.17, oy + 0.88, 0.18, 0.24), 'left', null),
]));

export const SUPPORT_PLAN: FloorPlan = {
  // Section 5: cubicle floor and east break/help-bar side.
  zones: [
    { role: 'floorWork', area: area(1, 1, 12.3, 13) },
    { role: 'floorBreak', area: area(13.3, 1, 7.7, 13) },
  ],
  rugs: [
    { shape: 'round', area: area(4.2, 9.8, 4.0, 4.0) },
    { shape: 'rect', area: area(14.9, 8.3, 5.85, 5.2) },
  ],
  // Section 2.
  pieces: [
    ...CUBICLES,
    // North break appliances.
    piece('water-cooler', area(18.35, 1.22, 0.5, 0.53)),
    piece('fridge', area(19.1, 1.08, 0.8, 0.81)),
    inAccent2(piece('side-cabinet', area(20.0, 1.1, 0.9, 0.7))),
    piece('plant', area(1.26, 1.26, 0.48, 0.48)),
    piece('plant', area(12.66, 1.36, 0.48, 0.48)),
    // Help bar and stools.
    inAccent2(piece('help-bar', area(14.6, 3.5, 4.4, 0.87))),
    piece('stool', area(15.2, 4.75, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(16.6, 4.75, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(18.0, 4.75, 0.4, 0.4), 'up', 'chair'),
    piece('plant', area(20.26, 6.16, 0.48, 0.48)),
    piece('plant', area(13.36, 6.36, 0.48, 0.48)),
    // East lounge.
    piece('tv-unit', area(16.2, 8.56, 3.0, 0.56)),
    inAccent2(piece('armchair', area(15.0, 10.0, 1.0, 1.1), 'right', 'chair')),
    piece('coffee-table', area(16.9, 10.2, 1.6, 0.8), 'up'),
    inAccent2(piece('ottoman', area(19.5, 10.2, 0.75, 0.75), 'left')),
    piece('sofa', area(16.2, 11.9, 3.0, 1.0), 'up', 'chair'),
    piece('plant', area(20.21, 13.26, 0.48, 0.48)),
    piece('plant', area(13.46, 13.26, 0.48, 0.48)),
    // Quiet booths.
    piece('quiet-booth', area(1.16, 9.85, 1.02, 1.1), 'right'),
    piece('quiet-booth', area(1.16, 11.15, 1.02, 1.1), 'right'),
    // Recharge corner beanbags (teal default, pink fixed, mustard accent).
    piece('beanbag', area(4.88, 10.98, 0.84, 0.84), 'right', 'chair'),
    inColour(piece('beanbag', area(5.88, 12.28, 0.84, 0.84), 'up', 'chair'), '#e07a9a'),
    inAccent(piece('beanbag', area(6.68, 10.68, 0.84, 0.84), 'left', 'chair')),
    piece('plant', area(3.66, 13.06, 0.48, 0.48)),
    piece('plant', area(8.16, 13.06, 0.48, 0.48)),
    // Gong and huddle table.
    piece('gong', area(8.64, 10.16, 1.12, 0.08)),
    piece('team-table', area(9.8, 11.9, 2.4, 1.1)),
    piece('stool', area(10.2, 11.25, 0.4, 0.4), 'down', 'chair'),
    piece('stool', area(11.4, 11.25, 0.4, 0.4), 'down', 'chair'),
    piece('stool', area(10.2, 13.25, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(11.4, 13.25, 0.4, 0.4), 'up', 'chair'),
  ],
  // Section 3.
  wall: [
    wall('window', 'north', 1.0, 4.1, 0.8, 2.1),
    wall('screen', 'north', 4.4, 9.4, 0.7, 2.2),
    wall('window', 'north', 10.3, 12.8, 0.8, 2.1),
    wall('screen', 'north', 13.5, 16.4, 0.9, 2.1),
    wall('art', 'west', 1.9, 3.3, 1.0, 1.9),
    wall('clock', 'west', 4.2, 4.8, 1.4, 2.0),
    wall('art', 'west', 5.6, 8.2, 0.9, 2.0),
  ],
  // Section 4.
  lights: [
    { kind: 'pendant', x: 2.5, y: 3.6 },
    { kind: 'pendant', x: 2.5, y: 6.9 },
    { kind: 'pendant', x: 8.1, y: 3.65 },
    { kind: 'pendant', x: 8.1, y: 6.7 },
    { kind: 'pendant', x: 15.8, y: 3.9 },
    { kind: 'pendant', x: 17.8, y: 3.9 },
    { kind: 'floor-lamp', x: 4.2, y: 10.6 },
    { kind: 'floor-lamp', x: 20.2, y: 12.5 },
  ],
  stations: STATIONS,
  // Section 6.
  spots: [
    spot('water', 'water', 18, 2, 'up'),
    spot('coffee', 'coffee', 20, 2, 'up'),
    spot('help-bar', 'stand', 16, 2, 'down'),
    spot('help-bar-stool', 'lounge', 15, 4, 'up', { x: 15.4, y: 4.95 }),
    spot('quiet-booth', 'stand', 3, 10, 'left'),
    spot('quiet-booth-2', 'stand', 3, 12, 'left'),
    spot('recharge-teal', 'lounge', 5, 11, 'right', { x: 5.3, y: 11.4 }),
    spot('recharge-pink', 'lounge', 6, 12, 'up', { x: 6.3, y: 12.7 }),
    spot('recharge-gold', 'lounge', 7, 11, 'left', { x: 7.1, y: 11.1 }),
    spot('gong', 'stand', 9, 11, 'up'),
    spot('huddle-north', 'lounge', 10, 11, 'down', { x: 10.4, y: 11.45 }),
    spot('huddle-south', 'lounge', 10, 13, 'up', { x: 10.4, y: 13.45 }),
    spot('lounge-sofa', 'lounge', 17, 12, 'up', { x: 17.7, y: 12.4 }),
    spot('tv', 'tv', 17, 9, 'up'),
    spot('window', 'window', 11, 1, 'up'),
  ],
};
