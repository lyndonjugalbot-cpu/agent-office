/**
 * The Academic floor, "a college reading room": data transcribed from the spec's floors/academic.md (sections 1 to 6),
 * itself read from the board. Values the file marks approx are the board's starting point; the parity check moves them.
 */
import { area, inAccent2, piece, spot, station, wall, type FloorPlan, type StationPlan } from '../floorPlan';

// Section 1: two reading tables of three segments; each segment seats a north desk (facing down) and a south desk
// (facing up). Numbering: north row 1-3 then south row 4-6 (table A), 7-9 / 10-12 (table B).
const RD = 'reading-desk' as const;
const STATIONS: StationPlan[] = [
  station(1, area(2.64, 3.44, 1.92, 0.92), 'down', { x: 3, y: 2 }, { x: 3.6, y: 3.18 }, RD),
  station(2, area(4.64, 3.44, 1.92, 0.92), 'down', { x: 5, y: 2 }, { x: 5.6, y: 3.18 }, RD),
  station(3, area(6.64, 3.44, 1.92, 0.92), 'down', { x: 7, y: 2 }, { x: 7.6, y: 3.18 }, RD),
  station(4, area(2.64, 4.44, 1.92, 0.92), 'up', { x: 3, y: 6 }, { x: 3.6, y: 5.62 }, RD),
  station(5, area(4.64, 4.44, 1.92, 0.92), 'up', { x: 5, y: 6 }, { x: 5.6, y: 5.62 }, RD),
  station(6, area(6.64, 4.44, 1.92, 0.92), 'up', { x: 7, y: 6 }, { x: 7.6, y: 5.62 }, RD),
  station(7, area(2.64, 8.44, 1.92, 0.92), 'down', { x: 3, y: 7 }, { x: 3.6, y: 8.18 }, RD),
  station(8, area(4.64, 8.44, 1.92, 0.92), 'down', { x: 5, y: 7 }, { x: 5.6, y: 8.18 }, RD),
  station(9, area(6.64, 8.44, 1.92, 0.92), 'down', { x: 7, y: 7 }, { x: 7.6, y: 8.18 }, RD),
  station(10, area(2.64, 9.44, 1.92, 0.92), 'up', { x: 3, y: 11 }, { x: 3.6, y: 10.62 }, RD),
  station(11, area(4.64, 9.44, 1.92, 0.92), 'up', { x: 5, y: 11 }, { x: 5.6, y: 10.62 }, RD),
  station(12, area(6.64, 9.44, 1.92, 0.92), 'up', { x: 7, y: 11 }, { x: 7.6, y: 10.62 }, RD),
];

export const ACADEMIC_PLAN: FloorPlan = {
  // Section 5: the east third is the break zone.
  zones: [
    { role: 'floorWork', area: area(1, 1, 12.2, 13) },
    { role: 'floorBreak', area: area(13.2, 1, 7.8, 13) },
  ],
  rugs: [
    { shape: 'rect', area: area(2.1, 2.65, 7.0, 3.5) },
    { shape: 'rect', area: area(2.1, 7.65, 7.0, 3.5) },
    { shape: 'rect', area: area(10.0, 1.75, 4.7, 4.45) },
    { shape: 'round', area: area(15.3, 2.7, 4.4, 4.4) },
    { shape: 'round', area: area(14.7, 8.2, 5.4, 5.4) },
  ],
  // Section 2 (the desk rows are the stations).
  pieces: [
    // The stacks.
    piece('bookshelf', area(1.7, 1.12, 3.4, 0.44), 'down'),
    piece('bookshelf', area(1.12, 2.3, 0.44, 3.4), 'right'),
    piece('library-ladder', area(1.12, 3.9, 0.44, 0.5), 'right', null),
    piece('bookshelf', area(1.12, 7.6, 0.44, 3.4), 'right'),
    piece('low-shelf', area(9.6, 7.7, 0.5, 3.4), 'right'),
    // The lift wall: tea counter and water.
    piece('coffee-bar', area(18.3, 1.1, 2.5, 0.9)),
    piece('water-cooler', area(15.95, 1.22, 0.5, 0.53)),
    // The lecture nook.
    piece('lectern', area(11.9, 2.0, 0.8, 0.5)),
    piece('lecture-bench', area(10.5, 3.5, 3.7, 0.45), 'up'),
    piece('lecture-bench', area(10.5, 4.8, 3.7, 0.45), 'up'),
    // The tutorial table. Its south chairs straddle the table's last tile, so they mark no tile (a chair tile is
    // walkable either way).
    piece('team-table', area(16.0, 4.3, 3.0, 1.2)),
    piece('office-chair', area(16.47, 3.57, 0.46, 0.53), 'down', 'chair'),
    piece('office-chair', area(18.07, 3.57, 0.46, 0.53), 'down', 'chair'),
    piece('office-chair', area(16.47, 5.7, 0.46, 0.53), 'up', null),
    piece('office-chair', area(18.07, 5.7, 0.46, 0.53), 'up', null),
    // The reading lounge.
    piece('globe', area(14.1, 8.3, 0.6, 0.6)),
    inAccent2(piece('armchair', area(15.2, 10.3, 1.0, 1.1), 'right')),
    inAccent2(piece('armchair', area(18.7, 10.3, 1.0, 1.1), 'left')),
    piece('coffee-table', area(16.95, 10.4, 0.9, 0.9)),
    piece('sofa', area(15.9, 12.6, 3.0, 1.0), 'up'),
    // Plants.
    piece('plant', area(1.16, 1.26, 0.48, 0.48)),
    piece('plant', area(12.36, 6.66, 0.48, 0.48)),
    piece('plant', area(20.26, 7.96, 0.48, 0.48)),
    piece('plant', area(1.26, 13.16, 0.48, 0.48)),
    piece('plant', area(13.26, 13.16, 0.48, 0.48)),
  ],
  // Section 3.
  wall: [
    wall('window', 'north', 5.7, 8.7, 0.9, 2.05),
    wall('blackboard', 'north', 10.3, 14.6, 0.8, 1.9),
    wall('clock', 'north', 15.3, 15.8, 1.55, 2.0),
    wall('art', 'west', 11.6, 13.1, 1.0, 1.8),
    wall('clock', 'west', 6.0, 6.5, 1.55, 2.0),
  ],
  // Section 4.
  lights: [
    { kind: 'pendant', x: 3.6, y: 4.4 }, { kind: 'pendant', x: 7.6, y: 4.4 },
    { kind: 'pendant', x: 3.6, y: 9.4 }, { kind: 'pendant', x: 7.6, y: 9.4 },
    { kind: 'pendant', x: 17.5, y: 4.9 },
    { kind: 'floor-lamp', x: 20.1, y: 9.3 },
  ],
  stations: STATIONS,
  // Section 6. The lecture-nook spot stands one tile west of the file's (12, 6), which the nook's plant covers.
  spots: [
    spot('coffee', 'coffee', 19, 2, 'up'),
    spot('water', 'water', 16, 2, 'up'),
    spot('stacks', 'stand', 2, 2, 'up'),
    spot('lecture-nook', 'sit', 11, 6, 'up', { x: 12.0, y: 5.03 }),
    spot('tutorial-table', 'sit', 16, 6, 'up', { x: 16.7, y: 5.97 }),
    spot('chess', 'sit', 14, 11, 'right', { x: 15.7, y: 10.85 }),
  ],
};
