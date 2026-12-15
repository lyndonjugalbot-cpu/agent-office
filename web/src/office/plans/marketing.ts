/**
 * The Marketing floor, "a campaign studio": data transcribed from the spec's floors/marketing.md (sections 1 to 6),
 * itself read from the board.
 */
import { area, inAccent2, inColour, piece, spot, station, wall, type FloorPlan, type StationPlan } from '../floorPlan';

// Section 1: three clockwise pinwheels of four desks, one monitor each. Where a 0.44 desk offset puts floor(seat)
// inside the desk's covered tile, the chair tile steps one tile out on the chair's side while keeping the exact seat.
const STATIONS: StationPlan[] = [
  // Pinwheel 1
  station(1, area(2.44, 2.44, 1.92, 0.92), 'down', { x: 3, y: 1 }, { x: 3.4, y: 2.22 }, 'desk', 1),
  station(2, area(4.44, 2.44, 0.92, 1.92), 'left', { x: 5, y: 3 }, { x: 5.58, y: 3.4 }, 'desk', 1),
  station(3, area(3.44, 4.44, 1.92, 0.92), 'up', { x: 4, y: 5 }, { x: 4.4, y: 5.58 }, 'desk', 1),
  station(4, area(2.44, 3.44, 0.92, 1.92), 'right', { x: 1, y: 4 }, { x: 2.22, y: 4.4 }, 'desk', 1),
  // Pinwheel 2
  station(5, area(7.64, 5.74, 1.92, 0.92), 'down', { x: 8, y: 5 }, { x: 8.6, y: 5.52 }, 'desk', 1),
  station(6, area(9.64, 5.74, 0.92, 1.92), 'left', { x: 11, y: 6 }, { x: 10.78, y: 6.7 }, 'desk', 1),
  station(7, area(8.64, 7.74, 1.92, 0.92), 'up', { x: 9, y: 9 }, { x: 9.6, y: 8.88 }, 'desk', 1),
  station(8, area(7.64, 6.74, 0.92, 1.92), 'right', { x: 7, y: 7 }, { x: 7.42, y: 7.7 }, 'desk', 1),
  // Pinwheel 3
  station(9, area(2.44, 9.24, 1.92, 0.92), 'down', { x: 3, y: 8 }, { x: 3.4, y: 9.02 }, 'desk', 1),
  station(10, area(4.44, 9.24, 0.92, 1.92), 'left', { x: 5, y: 10 }, { x: 5.58, y: 10.2 }, 'desk', 1),
  station(11, area(3.44, 11.24, 1.92, 0.92), 'up', { x: 4, y: 12 }, { x: 4.4, y: 12.38 }, 'desk', 1),
  station(12, area(2.44, 10.24, 0.92, 1.92), 'right', { x: 1, y: 11 }, { x: 2.22, y: 11.2 }, 'desk', 1),
];

export const MARKETING_PLAN: FloorPlan = {
  // Section 5: work/studio side and east break/lounge side.
  zones: [
    { role: 'floorWork', area: area(1, 1, 12.3, 13) },
    { role: 'floorBreak', area: area(13.3, 1, 7.7, 13) },
  ],
  rugs: [
    { shape: 'round', area: area(1.3, 1.3, 5.2, 5.2) },
    { shape: 'round', area: area(6.5, 4.6, 5.2, 5.2) },
    { shape: 'round', area: area(1.3, 8.1, 5.2, 5.2) },
    { shape: 'rect', area: area(14.9, 8.3, 5.85, 5.2) },
  ],
  // Section 2.
  pieces: [
    // North break appliances (fridge nudged 0.1 west so it takes tile 13,1 and clears water-cooler at 14,1).
    piece('fridge', area(13.5, 1.08, 0.8, 0.81)),
    piece('water-cooler', area(14.7, 1.22, 0.5, 0.53)),
    piece('plant', area(1.26, 1.26, 0.48, 0.48)),
    piece('plant', area(6.16, 1.26, 0.48, 0.48)),
    // Pitch stage and audience stools.
    piece('stage', area(7.2, 1.0, 6.0, 2.0), 'down', null),
    piece('mic-stand', area(7.96, 1.71, 0.28, 0.28), 'down', null),
    piece('stool', area(8.0, 3.35, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(9.0, 3.35, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(10.0, 3.35, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(11.0, 3.35, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(12.0, 3.35, 0.4, 0.4), 'up', 'chair'),
    // Photo studio corner (prop-stand is a thin pole on the sweep so it doesn't box in the photo-set spot).
    piece('photo-sweep', area(18.3, 1.0, 2.7, 2.3), 'down', null),
    piece('prop-stand', area(19.4, 1.8, 0.4, 0.4), 'down', null),
    piece('softbox', area(20.15, 2.95, 0.7, 0.3), 'up'),
    piece('softbox', area(18.25, 3.25, 0.7, 0.3), 'up'),
    piece('camera-tripod', area(19.46, 4.08, 0.28, 0.34), 'up'),
    // Pinwheel centre planters.
    piece('planter-box', area(3.48, 3.48, 0.84, 0.84)),
    piece('planter-box', area(8.68, 6.78, 0.84, 0.84)),
    piece('planter-box', area(3.48, 10.28, 0.84, 0.84)),
    // Coffee island and stools.
    inAccent2(piece('coffee-bar', area(14.6, 5.7, 3.0, 0.9))),
    piece('stool', area(15.0, 6.9, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(15.9, 6.9, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(16.8, 6.9, 0.4, 0.4), 'up', 'chair'),
    // Lounge.
    piece('tv-unit', area(16.2, 8.56, 3.0, 0.56)),
    inAccent2(piece('armchair', area(15.0, 10.0, 1.0, 1.1), 'right', 'chair')),
    piece('coffee-table', area(16.9, 10.2, 1.6, 0.8), 'up'),
    inAccent2(piece('ottoman', area(19.5, 10.2, 0.75, 0.75), 'left')),
    piece('sofa', area(16.2, 11.9, 3.0, 1.0), 'up', 'chair'),
    // Brainstorm board and three poufs (pink, mustard, cyan).
    piece('brainstorm-board', area(7.6, 10.6, 3.2, 0.18)),
    inAccent2(piece('pouf', area(7.78, 11.58, 0.84, 0.84), 'up', 'chair')),
    piece('pouf', area(9.18, 12.18, 0.84, 0.84), 'up', 'chair'),
    inColour(piece('pouf', area(10.58, 11.48, 0.84, 0.84), 'up', 'chair'), '#38c4e8'),
    // Accent plants.
    piece('plant', area(12.36, 9.36, 0.48, 0.48)),
    piece('plant', area(6.66, 13.06, 0.48, 0.48)),
    piece('plant', area(13.46, 13.26, 0.48, 0.48)),
    piece('plant', area(20.21, 13.26, 0.48, 0.48)),
  ],
  // Section 3.
  wall: [
    wall('window', 'north', 1.2, 4.2, 0.8, 2.1),
    wall('neon', 'north', 5.2, 6.1, 1.3, 1.9, 'arrow'),
    wall('screen', 'north', 6.9, 12.4, 0.6, 2.2),
    wall('art', 'north', 15.2, 16.6, 0.9, 2.0),
    wall('backdrop', 'north', 18.3, 21.0, 0.0, 2.2),
    wall('art', 'west', 2.2, 4.8, 0.9, 2.0),
    wall('art', 'west', 5.9, 7.1, 1.0, 1.8),
    wall('neon', 'west', 7.8, 8.6, 1.0, 1.7, 'heart'),
    wall('art', 'west', 9.4, 10.5, 1.0, 1.8),
    wall('art', 'west', 11.0, 12.0, 1.0, 1.8),
  ],
  // Section 4.
  lights: [
    { kind: 'pendant', x: 3.9, y: 3.9 },
    { kind: 'pendant', x: 9.1, y: 7.2 },
    { kind: 'pendant', x: 3.9, y: 10.7 },
    { kind: 'pendant', x: 15.5, y: 6.15 },
    { kind: 'pendant', x: 17.0, y: 6.15 },
    { kind: 'floor-lamp', x: 20.2, y: 12.5 },
  ],
  stations: STATIONS,
  // Section 6.
  spots: [
    spot('water', 'water', 15, 2, 'up'),
    spot('coffee', 'coffee', 16, 5, 'down'),
    spot('island-stool', 'coffee', 15, 7, 'up', { x: 15.2, y: 7.1 }),
    spot('pitch-stage', 'stand', 10, 2, 'down'),
    spot('stage-stool', 'lounge', 9, 3, 'up', { x: 9.2, y: 3.55 }),
    spot('brainstorm', 'stand', 9, 11, 'up'),
    spot('pouf-pink', 'lounge', 8, 11, 'up', { x: 8.2, y: 12.0 }),
    spot('photo-set', 'stand', 19, 3, 'down'),
    spot('lounge-sofa', 'lounge', 17, 12, 'up', { x: 17.7, y: 12.4 }),
    spot('lounge-armchair', 'lounge', 15, 10, 'right', { x: 15.5, y: 10.55 }),
    spot('tv', 'tv', 17, 9, 'up'),
    spot('window', 'window', 4, 1, 'up'),
  ],
};
