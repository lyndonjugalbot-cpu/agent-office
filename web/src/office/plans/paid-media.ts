/**
 * The Paid Media floor, "a broadcast control room": data transcribed from the spec's floors/paid-media.md
 * (sections 1 to 6), itself read from the board.
 */
import { area, inAccent2, piece, spot, station, wall, type FloorPlan, type StationPlan } from '../floorPlan';

// Section 1: three console rows of four facing north, two monitors per desk.
const CD = 'console-desk' as const;
const STATIONS: StationPlan[] = [
  station(1, area(2.64, 3.34, 1.92, 0.92), 'up', { x: 3, y: 4 }, { x: 3.6, y: 4.48 }, CD, 2),
  station(2, area(4.64, 3.34, 1.92, 0.92), 'up', { x: 5, y: 4 }, { x: 5.6, y: 4.48 }, CD, 2),
  station(3, area(6.64, 3.34, 1.92, 0.92), 'up', { x: 7, y: 4 }, { x: 7.6, y: 4.48 }, CD, 2),
  station(4, area(8.64, 3.34, 1.92, 0.92), 'up', { x: 9, y: 4 }, { x: 9.6, y: 4.48 }, CD, 2),
  station(5, area(2.64, 6.14, 1.92, 0.92), 'up', { x: 3, y: 7 }, { x: 3.6, y: 7.28 }, CD, 2),
  station(6, area(4.64, 6.14, 1.92, 0.92), 'up', { x: 5, y: 7 }, { x: 5.6, y: 7.28 }, CD, 2),
  station(7, area(6.64, 6.14, 1.92, 0.92), 'up', { x: 7, y: 7 }, { x: 7.6, y: 7.28 }, CD, 2),
  station(8, area(8.64, 6.14, 1.92, 0.92), 'up', { x: 9, y: 7 }, { x: 9.6, y: 7.28 }, CD, 2),
  station(9, area(2.64, 8.94, 1.92, 0.92), 'up', { x: 3, y: 10 }, { x: 3.6, y: 10.08 }, CD, 2),
  station(10, area(4.64, 8.94, 1.92, 0.92), 'up', { x: 5, y: 10 }, { x: 5.6, y: 10.08 }, CD, 2),
  station(11, area(6.64, 8.94, 1.92, 0.92), 'up', { x: 7, y: 10 }, { x: 7.6, y: 10.08 }, CD, 2),
  station(12, area(8.64, 8.94, 1.92, 0.92), 'up', { x: 9, y: 10 }, { x: 9.6, y: 10.08 }, CD, 2),
];

export const PAID_MEDIA_PLAN: FloorPlan = {
  // Section 5: control room, east break side, and on-air booth.
  zones: [
    { role: 'floorWork', area: area(1, 1, 12.3, 13) },
    { role: 'floorBreak', area: area(13.3, 1, 7.7, 13) },
  ],
  rugs: [
    { shape: 'rect', area: area(1.9, 3.0, 9.4, 2.4) },
    { shape: 'rect', area: area(1.9, 5.8, 9.4, 2.4) },
    { shape: 'rect', area: area(1.9, 8.6, 9.4, 2.4) },
    { shape: 'rect', area: area(14.9, 8.4, 5.85, 5.2) },
  ],
  // Section 2.
  pieces: [
    // North break wall (fridge nudged 0.1 west so tiles 13, 14, 16 stay distinct).
    piece('fridge', area(13.5, 1.08, 0.8, 0.81)),
    piece('vending-fridge', area(14.58, 1.08, 0.84, 0.77)),
    piece('water-cooler', area(15.85, 1.22, 0.5, 0.53)),
    // On-air booth: west glass, front glass (leaving east door at 20,4 open), broadcast desk (leaving 20,2 open), stool.
    piece('glass-wall', area(18.0, 1.0, 0.14, 3.1), 'right'),
    piece('glass-wall', area(18.16, 4.23, 1.28, 0.14), 'down'),
    piece('stool', area(19.5, 1.55, 0.4, 0.4), 'down', 'chair'),
    piece('broadcast-desk', area(18.55, 2.3, 1.9, 0.7)),
    // Console row end caps (amber front edge faces south to match the console row; right caps sit on the rightmost desk's edge tile).
    piece('console-end', area(2.2, 3.35, 0.4, 0.92), 'down'),
    piece('console-end', area(10.6, 3.35, 0.4, 0.92), 'down', null),
    piece('console-end', area(2.2, 6.15, 0.4, 0.92), 'down'),
    piece('console-end', area(10.6, 6.15, 0.4, 0.92), 'down', null),
    piece('console-end', area(2.2, 8.95, 0.4, 0.92), 'down'),
    piece('console-end', area(10.6, 8.95, 0.4, 0.92), 'down', null),
    // Light boxes.
    piece('light-box', area(14.03, 4.4, 0.23, 1.2), 'right'),
    piece('light-box', area(14.03, 6.2, 0.23, 1.2), 'right'),
    piece('plant', area(20.26, 4.96, 0.48, 0.48)),
    // Pacing table and chairs.
    inAccent2(piece('office-chair', area(16.37, 4.97, 0.46, 0.53), 'down', 'chair')),
    inAccent2(piece('office-chair', area(18.37, 4.97, 0.46, 0.53), 'down', 'chair')),
    inAccent2(piece('office-chair', area(16.37, 7.1, 0.46, 0.53), 'up', 'chair')),
    inAccent2(piece('office-chair', area(18.37, 7.1, 0.46, 0.53), 'up', 'chair')),
    piece('team-table', area(15.9, 5.7, 3.4, 1.2)),
    // Review lounge.
    piece('tv-unit', area(16.2, 8.66, 3.0, 0.56)),
    inAccent2(piece('armchair', area(15.0, 10.1, 1.0, 1.1), 'right', 'chair')),
    piece('coffee-table', area(16.9, 10.3, 1.6, 0.8), 'up'),
    inAccent2(piece('ottoman', area(19.5, 10.3, 0.75, 0.75), 'left')),
    piece('sofa', area(16.2, 12.0, 3.0, 1.0), 'up', 'chair'),
    // Supervisors' rail and stools.
    piece('supervisor-rail', area(3.6, 12.1, 6.0, 0.7)),
    piece('stool', area(4.4, 13.05, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(6.4, 13.05, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(8.4, 13.05, 0.4, 0.4), 'up', 'chair'),
    // Corner plants.
    piece('plant', area(1.26, 12.36, 0.48, 0.48)),
    piece('plant', area(12.16, 12.36, 0.48, 0.48)),
    piece('plant', area(13.46, 13.26, 0.48, 0.48)),
    piece('plant', area(20.21, 13.36, 0.48, 0.48)),
  ],
  // Section 3: 5 columns x 2 stacked dashboards across the north wall = 10 dashboards (spaced >= 1.0 apart since
  // wall-screen is 1.0 tall so rows never overlap), plus booth foam + on-air sign, and 2 west dashboards + clock.
  wall: [
    wall('screen', 'north', 1.2, 3.4, 0.35, 1.35),
    wall('screen', 'north', 1.2, 3.4, 1.45, 2.45),
    wall('screen', 'north', 3.6, 5.6, 0.35, 1.35),
    wall('screen', 'north', 3.6, 5.6, 1.45, 2.45),
    wall('screen', 'north', 5.8, 8.1, 0.35, 1.35),
    wall('screen', 'north', 5.8, 8.1, 1.45, 2.45),
    wall('screen', 'north', 8.3, 10.4, 0.35, 1.35),
    wall('screen', 'north', 8.3, 10.4, 1.45, 2.45),
    wall('screen', 'north', 10.6, 12.8, 0.35, 1.35),
    wall('screen', 'north', 10.6, 12.8, 1.45, 2.45),
    wall('foam-panel', 'north', 18.8, 21.0, 0.45, 1.9),
    wall('on-air-sign', 'north', 19.0, 19.9, 1.4, 1.7),
    wall('screen', 'west', 2.1, 5.4, 0.9, 2.1),
    wall('clock', 'west', 6.3, 6.9, 1.4, 2.0),
    wall('screen', 'west', 7.9, 11.2, 0.9, 2.1),
  ],
  // Section 4.
  lights: [
    { kind: 'pendant', x: 17.6, y: 6.3 },
    { kind: 'floor-lamp', x: 20.2, y: 12.6 },
  ],
  stations: STATIONS,
  // Section 6.
  spots: [
    spot('water', 'water', 16, 2, 'up'),
    spot('coffee', 'coffee', 15, 2, 'up'),
    spot('wall-of-screens', 'stand', 6, 2, 'up'),
    spot('supervisor-rail', 'stand', 6, 11, 'down'),
    spot('rail-stool', 'lounge', 6, 13, 'up', { x: 6.6, y: 13.25 }),
    spot('on-air', 'sit', 19, 1, 'down', { x: 19.7, y: 1.75 }),
    spot('on-air-guest', 'stand', 20, 3, 'up'),
    spot('light-boxes', 'stand', 15, 4, 'left'),
    spot('pacing-table', 'lounge', 16, 5, 'down', { x: 16.6, y: 5.25 }),
    spot('pacing-table-south', 'lounge', 16, 7, 'up', { x: 16.6, y: 7.4 }),
    spot('review-sofa', 'lounge', 17, 12, 'up', { x: 17.7, y: 12.5 }),
    spot('review-armchair', 'lounge', 15, 10, 'right', { x: 15.5, y: 10.65 }),
    spot('tv', 'tv', 17, 9, 'up'),
  ],
};
