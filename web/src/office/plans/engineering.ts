/**
 * The Engineering floor, "a dev lab": data transcribed from the spec's floors/engineering.md (sections 1 to 6), itself
 * read from the board. Values the file marks approx are the board's starting point; the parity check moves them.
 */
import { area, inAccent2, piece, spot, station, wall, type FloorPlan, type StationPlan } from '../floorPlan';

// Section 1: two long benches running north-south; west desks face right (east), east desks face left (west).
// Numbering: bench one west 1-3, east 4-6; bench two west 7-9, east 10-12. Two screens a seat.
const BD = 'bench-desk' as const;
const STATIONS: StationPlan[] = [
  station(1, area(3.04, 2.44, 0.92, 1.92), 'right', { x: 2, y: 3 }, { x: 2.78, y: 3.4 }, BD, 2),
  station(2, area(3.04, 4.44, 0.92, 1.92), 'right', { x: 2, y: 5 }, { x: 2.78, y: 5.4 }, BD, 2),
  station(3, area(3.04, 6.44, 0.92, 1.92), 'right', { x: 2, y: 7 }, { x: 2.78, y: 7.4 }, BD, 2),
  station(4, area(4.04, 2.44, 0.92, 1.92), 'left', { x: 5, y: 3 }, { x: 5.22, y: 3.4 }, BD, 2),
  station(5, area(4.04, 4.44, 0.92, 1.92), 'left', { x: 5, y: 5 }, { x: 5.22, y: 5.4 }, BD, 2),
  station(6, area(4.04, 6.44, 0.92, 1.92), 'left', { x: 5, y: 7 }, { x: 5.22, y: 7.4 }, BD, 2),
  station(7, area(8.04, 2.44, 0.92, 1.92), 'right', { x: 7, y: 3 }, { x: 7.78, y: 3.4 }, BD, 2),
  station(8, area(8.04, 4.44, 0.92, 1.92), 'right', { x: 7, y: 5 }, { x: 7.78, y: 5.4 }, BD, 2),
  station(9, area(8.04, 6.44, 0.92, 1.92), 'right', { x: 7, y: 7 }, { x: 7.78, y: 7.4 }, BD, 2),
  station(10, area(9.04, 2.44, 0.92, 1.92), 'left', { x: 10, y: 3 }, { x: 10.22, y: 3.4 }, BD, 2),
  station(11, area(9.04, 4.44, 0.92, 1.92), 'left', { x: 10, y: 5 }, { x: 10.22, y: 5.4 }, BD, 2),
  station(12, area(9.04, 6.44, 0.92, 1.92), 'left', { x: 10, y: 7 }, { x: 10.22, y: 7.4 }, BD, 2),
];

export const ENGINEERING_PLAN: FloorPlan = {
  // Section 5: the work area, the break area, and the server room's raised floor (drawn in the corridor colour).
  zones: [
    { role: 'floorWork', area: area(1, 1, 12.3, 13) },
    { role: 'floorBreak', area: area(13.3, 1, 7.7, 13) },
    { role: 'corridor', area: area(1.0, 9.7, 4.3, 4.3) },
  ],
  rugs: [
    { shape: 'rect', area: area(1.9, 2.0, 4.2, 6.8) },
    { shape: 'rect', area: area(6.9, 2.0, 4.2, 6.8) },
    { shape: 'round', area: area(6.95, 10.15, 2.7, 2.7) },
    { shape: 'rect', area: area(14.9, 8.3, 5.85, 5.2) },
  ],
  // Section 2 (the bench segments are the stations).
  pieces: [
    // The lift wall.
    piece('arcade', area(15.82, 1.08, 0.76, 0.9)),
    piece('drinks-cooler', area(18.18, 1.08, 0.84, 0.77)),
    piece('fridge', area(19.15, 1.08, 0.8, 0.81)),
    piece('water-cooler', area(20.2, 1.22, 0.5, 0.53)),
    // Table tennis and the coffee island.
    piece('ping-pong-table', area(14.5, 3.44, 2.74, 1.64)),
    inAccent2(piece('island', area(18.2, 5.7, 2.6, 0.9))),
    piece('stool', area(18.7, 6.9, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(19.8, 6.9, 0.4, 0.4), 'up', 'chair'),
    // The server room: racks, and glass on its east side with a door gap.
    piece('server-rack', area(2.6, 9.88, 0.8, 0.77)),
    piece('server-rack', area(3.6, 9.88, 0.8, 0.77)),
    piece('server-rack', area(1.1, 10.08, 0.77, 0.8), 'right'),
    piece('server-rack', area(1.1, 11.08, 0.77, 0.8), 'right'),
    piece('server-rack', area(1.1, 12.08, 0.77, 0.8), 'right'),
    piece('server-rack', area(1.1, 13.08, 0.77, 0.8), 'right'),
    piece('glass-wall', area(5.23, 9.66, 0.14, 1.68), 'right'),
    piece('glass-wall', area(5.23, 11.34, 0.14, 1.22), 'right', null),
    piece('glass-wall', area(5.23, 12.56, 0.14, 1.48), 'right'),
    // The stand-up corner and the maker bench.
    piece('whiteboard', area(6.7, 9.95, 3.2, 0.18)),
    piece('stool', area(11.1, 12.4, 0.4, 0.4), 'left', 'chair'),
    piece('maker-bench', area(6.6, 12.85, 4.0, 0.85), 'up'),
    // The hack lounge.
    piece('tv-unit', area(16.2, 8.56, 3.0, 0.56)),
    piece('coffee-table', area(16.9, 10.2, 1.6, 0.8)),
    piece('beanbag', area(15.23, 10.28, 0.84, 0.84), 'right'),
    piece('beanbag', area(19.48, 10.38, 0.84, 0.84), 'left'),
    piece('sofa', area(16.2, 11.9, 3.0, 1.0), 'up'),
    // Plants.
    piece('plant', area(1.26, 1.26, 0.48, 0.48)),
    piece('plant', area(13.66, 6.16, 0.48, 0.48)),
    piece('plant', area(12.36, 9.36, 0.48, 0.48)),
    piece('plant', area(13.46, 13.26, 0.48, 0.48)),
    piece('plant', area(20.21, 13.26, 0.48, 0.48)),
  ],
  // Section 3.
  wall: [
    wall('window', 'north', 1.7, 4.7, 0.9, 2.1),
    wall('window', 'north', 5.9, 9.0, 0.9, 2.1),
    wall('build-wall', 'north', 9.8, 13.0, 0.95, 2.05),
    wall('sprint-board', 'north', 13.4, 15.7, 0.9, 1.95),
    wall('screen', 'west', 5.7, 8.5, 1.0, 2.0),
    wall('clock', 'west', 4.4, 4.9, 1.55, 2.0),
    wall('art', 'west', 2.0, 3.5, 1.0, 1.85),
  ],
  // Section 4.
  lights: [
    { kind: 'pendant', x: 4.0, y: 3.4 }, { kind: 'pendant', x: 4.0, y: 6.4 },
    { kind: 'pendant', x: 9.0, y: 3.4 }, { kind: 'pendant', x: 9.0, y: 6.4 },
    { kind: 'pendant', x: 19.5, y: 6.15 },
    { kind: 'floor-lamp', x: 20.2, y: 12.5 },
  ],
  stations: STATIONS,
  // Section 6.
  spots: [
    spot('coffee', 'coffee', 19, 4, 'down'),
    spot('water', 'water', 20, 2, 'up'),
    spot('arcade', 'arcade', 16, 2, 'up'),
    spot('table-tennis', 'stand', 13, 4, 'right'),
    spot('server-room', 'stand', 3, 12, 'left'),
    spot('stand-up', 'stand', 8, 11, 'up'),
    spot('maker-bench', 'stand', 7, 12, 'down'),
    spot('lounge-sofa', 'lounge', 17, 13, 'up', { x: 17.7, y: 12.4 }),
    spot('lounge-beanbag', 'lounge', 14, 11, 'right', { x: 15.65, y: 10.7 }),
  ],
};
