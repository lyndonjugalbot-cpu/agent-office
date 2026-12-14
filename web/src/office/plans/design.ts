/**
 * The Design floor, "an art studio": data transcribed from the spec's floors/design.md (sections 1 to 6), itself read
 * from the board. Values the file marks approx are the board's starting point; the parity check moves them.
 */
import { area, inAccent2, piece, spot, station, wall, type FloorPlan, type StationPlan } from '../floorPlan';

// Section 1: three pods of four; each table seats a north desk (facing down) and a south desk (facing up).
const STATIONS: StationPlan[] = [
  station(1, area(2.04, 3.04, 1.92, 0.92), 'down', { x: 3, y: 2 }, { x: 3, y: 2.78 }),
  station(2, area(4.04, 3.04, 1.92, 0.92), 'down', { x: 5, y: 2 }, { x: 5, y: 2.78 }),
  station(3, area(2.04, 4.04, 1.92, 0.92), 'up', { x: 3, y: 5 }, { x: 3, y: 5.22 }),
  station(4, area(4.04, 4.04, 1.92, 0.92), 'up', { x: 5, y: 5 }, { x: 5, y: 5.22 }),
  station(5, area(8.04, 3.04, 1.92, 0.92), 'down', { x: 9, y: 2 }, { x: 9, y: 2.78 }),
  station(6, area(10.04, 3.04, 1.92, 0.92), 'down', { x: 11, y: 2 }, { x: 11, y: 2.78 }),
  station(7, area(8.04, 4.04, 1.92, 0.92), 'up', { x: 9, y: 5 }, { x: 9, y: 5.22 }),
  station(8, area(10.04, 4.04, 1.92, 0.92), 'up', { x: 11, y: 5 }, { x: 11, y: 5.22 }),
  station(9, area(2.04, 9.04, 1.92, 0.92), 'down', { x: 3, y: 8 }, { x: 3, y: 8.78 }),
  station(10, area(4.04, 9.04, 1.92, 0.92), 'down', { x: 5, y: 8 }, { x: 5, y: 8.78 }),
  station(11, area(2.04, 10.04, 1.92, 0.92), 'up', { x: 3, y: 11 }, { x: 3, y: 11.22 }),
  station(12, area(4.04, 10.04, 1.92, 0.92), 'up', { x: 5, y: 11 }, { x: 5, y: 11.22 }),
];

export const DESIGN_PLAN: FloorPlan = {
  // Section 5: the work area, the strip beside the break area, the break area.
  zones: [
    { role: 'floorWork', area: area(1, 1, 12, 13) },
    { role: 'corridor', area: area(13, 1, 1.5, 13) },
    { role: 'floorBreak', area: area(14.5, 1, 6.5, 13) },
  ],
  rugs: [
    { shape: 'rect', area: area(1.45, 1.85, 5.1, 4.3) },
    { shape: 'rect', area: area(7.45, 1.85, 5.1, 4.3) },
    { shape: 'rect', area: area(1.45, 7.85, 5.1, 4.3) },
    { shape: 'round', area: area(7.65, 7.85, 4.7, 4.7) },
    { shape: 'round', area: area(0.9, 5.6, 2.0, 2.0) },
    { shape: 'rect', area: area(14.9, 8.3, 5.85, 5.2) },
  ],
  // Section 2 (the desk pairs are the stations).
  pieces: [
    // The low divider on each table's seam.
    piece('desk-divider', area(2.04, 3.96, 1.92, 0.08), 'down', null),
    piece('desk-divider', area(4.04, 3.96, 1.92, 0.08), 'down', null),
    piece('desk-divider', area(8.04, 3.96, 1.92, 0.08), 'down', null),
    piece('desk-divider', area(10.04, 3.96, 1.92, 0.08), 'down', null),
    piece('desk-divider', area(2.04, 9.96, 1.92, 0.08), 'down', null),
    piece('desk-divider', area(4.04, 9.96, 1.92, 0.08), 'down', null),
    // The lift wall and the print bay.
    piece('water-cooler', area(14.25, 1.22, 0.5, 0.53)),
    piece('fridge', area(15.1, 1.08, 0.8, 0.81)),
    piece('low-shelf', area(16.0, 1.12, 0.95, 0.44)),
    piece('plotter', area(18.25, 1.15, 1.7, 0.64)),
    piece('paper-roll-rack', area(20.15, 1.15, 0.7, 0.6)),
    // The spine shelves.
    piece('low-shelf', area(12.5, 2.2, 0.5, 3.6), 'right'),
    piece('low-shelf', area(12.5, 8.2, 0.5, 3.6), 'right'),
    // The coffee island.
    inAccent2(piece('island', area(15.2, 5.2, 3.0, 0.9))),
    piece('stool', area(15.6, 6.4, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(16.5, 6.4, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(17.4, 6.4, 0.4, 0.4), 'up', 'chair'),
    // The window seat and the west wall.
    piece('window-seat', area(1.12, 6.05, 1.0, 1.1), 'right'),
    piece('bookshelf', area(1.12, 8.5, 0.44, 2.2), 'right'),
    // The crit corner.
    piece('easel', area(8.28, 8.4, 0.84, 0.16)),
    piece('easel', area(10.38, 8.4, 0.84, 0.16)),
    piece('cutting-table', area(8.7, 9.75, 2.6, 1.2)),
    piece('stool', area(8.1, 10.15, 0.4, 0.4), 'right', 'chair'),
    piece('stool', area(11.5, 10.15, 0.4, 0.4), 'left', 'chair'),
    piece('stool', area(9.0, 11.2, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(9.8, 11.2, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(10.6, 11.2, 0.4, 0.4), 'up', 'chair'),
    // The lounge.
    piece('tv-unit', area(16.2, 8.56, 3.0, 0.56)),
    inAccent2(piece('armchair', area(15.0, 10.0, 1.0, 1.1), 'right')),
    piece('coffee-table', area(16.9, 10.2, 1.6, 0.8)),
    inAccent2(piece('ottoman', area(19.5, 10.2, 0.75, 0.75))),
    piece('sofa', area(16.2, 11.9, 3.0, 1.0), 'up'),
    // Plants.
    piece('plant', area(1.26, 1.26, 0.48, 0.48)),
    piece('plant', area(12.36, 1.26, 0.48, 0.48)),
    piece('plant', area(1.26, 13.26, 0.48, 0.48)),
    piece('plant', area(6.36, 13.26, 0.48, 0.48)),
    piece('plant', area(13.46, 13.26, 0.48, 0.48)),
    piece('plant', area(20.21, 13.26, 0.48, 0.48)),
  ],
  // Section 3.
  wall: [
    wall('window', 'north', 1.6, 4.6, 0.9, 2.1),
    wall('window', 'north', 5.5, 8.5, 0.9, 2.1),
    wall('window', 'north', 9.4, 12.4, 0.9, 2.1),
    wall('art', 'north', 14.3, 15.2, 1.0, 1.8),
    wall('swatch-wall', 'north', 18.6, 21.0, 0.8, 2.0),
    wall('pin-board', 'west', 1.9, 5.4, 1.0, 2.1),
    wall('clock', 'west', 6.1, 6.6, 1.55, 2.0),
    wall('art', 'west', 11.2, 12.7, 1.0, 1.9),
  ],
  // Section 4.
  lights: [
    { kind: 'floor-lamp', x: 1.42, y: 7.5 }, { kind: 'floor-lamp', x: 20.2, y: 12.5 },
    { kind: 'pendant', x: 10.0, y: 10.35 }, { kind: 'pendant', x: 16.7, y: 5.65 },
  ],
  stations: STATIONS,
  // Section 6. The window seat's spot is the tile beside the armchair, (2, 6), not the file's (3, 6).
  spots: [
    spot('coffee', 'coffee', 17, 4, 'down'),
    spot('water', 'water', 14, 2, 'up'),
    spot('print-bay', 'stand', 19, 2, 'up'),
    spot('crit-corner', 'stand', 9, 12, 'up'),
    spot('pin-up', 'stand', 1, 3, 'left'),
    spot('window-seat', 'window', 2, 6, 'right', { x: 1.62, y: 6.6 }),
    spot('lounge', 'lounge', 17, 13, 'up', { x: 17.7, y: 12.4 }),
  ],
};
