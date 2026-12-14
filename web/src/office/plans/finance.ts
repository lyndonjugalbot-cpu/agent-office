/**
 * The Finance floor, "a trading floor": data transcribed from the spec's floors/finance.md (sections 1 to 6), itself
 * read from the board. Values the file marks approx are the board's starting point; the parity check moves them.
 */
import { area, inColour, piece, spot, station, wall, type FloorPlan, type Piece, type StationPlan } from '../floorPlan';

// Section 1: a ring of twelve trading desks; the traders sit inside the ring facing their screens on its outer edge
// (spec Ruling 1). North row 1-4, east column 5-7, south row 8-9, west column 10-12. Two tiers of screens each.
const TD = 'trading-desk' as const;
const STATIONS: StationPlan[] = [
  station(1, area(3.24, 3.04, 1.92, 0.92), 'up', { x: 4, y: 4 }, { x: 4.2, y: 4.22 }, TD, 2),
  station(2, area(5.24, 3.04, 1.92, 0.92), 'up', { x: 6, y: 4 }, { x: 6.2, y: 4.22 }, TD, 2),
  station(3, area(7.24, 3.04, 1.92, 0.92), 'up', { x: 8, y: 4 }, { x: 8.2, y: 4.22 }, TD, 2),
  station(4, area(9.24, 3.04, 1.92, 0.92), 'up', { x: 10, y: 4 }, { x: 10.2, y: 4.22 }, TD, 2),
  station(5, area(11.24, 4.54, 0.92, 1.92), 'right', { x: 10, y: 5 }, { x: 10.98, y: 5.5 }, TD, 2),
  station(6, area(11.24, 6.54, 0.92, 1.92), 'right', { x: 10, y: 7 }, { x: 10.98, y: 7.5 }, TD, 2),
  station(7, area(11.24, 8.54, 0.92, 1.92), 'right', { x: 10, y: 9 }, { x: 10.98, y: 9.5 }, TD, 2),
  station(8, area(9.24, 10.54, 1.92, 0.92), 'down', { x: 10, y: 10 }, { x: 10.2, y: 10.28 }, TD, 2),
  station(9, area(3.24, 10.54, 1.92, 0.92), 'down', { x: 4, y: 10 }, { x: 4.2, y: 10.28 }, TD, 2),
  station(10, area(2.24, 8.54, 0.92, 1.92), 'left', { x: 3, y: 9 }, { x: 3.42, y: 9.5 }, TD, 2),
  station(11, area(2.24, 6.54, 0.92, 1.92), 'left', { x: 3, y: 7 }, { x: 3.42, y: 7.5 }, TD, 2),
  station(12, area(2.24, 4.54, 0.92, 1.92), 'left', { x: 3, y: 5 }, { x: 3.42, y: 5.5 }, TD, 2),
];

/** The club chairs and boardroom chairs are brown leather on the board, whatever the theme (PR B Ruling 1). */
const leather = (p: Piece): Piece => inColour(p, '#5a3a26');

export const FINANCE_PLAN: FloorPlan = {
  // Section 5: the trading floor, and the lift / break side.
  zones: [
    { role: 'floorWork', area: area(1, 1, 12.4, 13) },
    { role: 'floorBreak', area: area(13.4, 1, 7.6, 13) },
  ],
  rugs: [
    { shape: 'rect', area: area(1.7, 2.5, 11.0, 9.5) },
    { shape: 'round', area: area(5.3, 5.4, 3.8, 3.8) },
    { shape: 'rect', area: area(14.5, 3.7, 4.2, 3.2) },
    { shape: 'rect', area: area(15.0, 8.7, 5.75, 5.0) },
  ],
  // Section 2 (the ring's desk rows and columns are the stations).
  pieces: [
    // The espresso bar and water beside the lift.
    piece('coffee-bar', area(18.25, 1.12, 2.5, 0.9)),
    piece('water-cooler', area(16.0, 1.22, 0.5, 0.53)),
    piece('stool', area(18.7, 2.4, 0.4, 0.4), 'up', 'chair'),
    piece('stool', area(19.7, 2.4, 0.4, 0.4), 'up', 'chair'),
    piece('plant', area(1.26, 1.26, 0.48, 0.48)),
    // The ring's corner returns (PR B Ruling 4) and the bull at its centre.
    piece('desk-corner', area(2.2, 3.0, 1.0, 1.5)),
    piece('desk-corner', area(11.2, 3.0, 1.0, 1.5)),
    piece('desk-corner', area(2.2, 10.5, 1.0, 1.0)),
    piece('desk-corner', area(11.2, 10.5, 1.0, 1.0)),
    piece('brass-bull', area(6.5, 6.88, 1.4, 0.84)),
    // Lockers on the east wall, the club chairs and their table.
    piece('side-cabinet', area(20.05, 3.78, 0.78, 0.84), 'left'),
    piece('side-cabinet', area(20.05, 4.78, 0.78, 0.84), 'left'),
    piece('side-cabinet', area(20.05, 5.78, 0.78, 0.84), 'left'),
    leather(piece('armchair', area(14.9, 4.7, 1.0, 1.1), 'right', 'chair')),
    leather(piece('armchair', area(17.3, 4.7, 1.0, 1.1), 'left', 'chair')),
    piece('coffee-table', area(16.1, 4.85, 1.0, 0.8), 'up'),
    piece('plant', area(20.26, 7.16, 0.48, 0.48)),
    // The glass boardroom: its table, chairs and sideboard; the glass leaves a door gap on the west side.
    leather(piece('office-chair', area(16.27, 9.37, 0.46, 0.53), 'down', 'chair')),
    leather(piece('office-chair', area(17.57, 9.37, 0.46, 0.53), 'down', 'chair')),
    leather(piece('office-chair', area(18.87, 9.37, 0.46, 0.53), 'down', 'chair')),
    leather(piece('office-chair', area(16.27, 11.6, 0.46, 0.53), 'up', 'chair')),
    leather(piece('office-chair', area(17.57, 11.6, 0.46, 0.53), 'up', 'chair')),
    leather(piece('office-chair', area(18.87, 11.6, 0.46, 0.53), 'up', 'chair')),
    piece('team-table', area(15.9, 10.1, 3.8, 1.3), 'up'),
    piece('credenza', area(16.2, 13.15, 3.2, 0.5), 'up'),
    // The north pane starts at the west pane's outer face, so the two don't share the corner tile.
    piece('glass-wall', area(14.57, 8.13, 6.47, 0.14)),
    piece('glass-wall', area(14.43, 8.16, 0.14, 2.08), 'right'),
    piece('glass-wall', area(14.43, 11.56, 0.14, 2.48), 'right'),
    // Plants to the south.
    piece('plant', area(5.56, 12.66, 0.48, 0.48)),
    piece('plant', area(8.36, 12.66, 0.48, 0.48)),
    piece('plant', area(13.36, 13.16, 0.48, 0.48)),
  ],
  // Section 3 (all approx). The chart screens are PR A's `screen` (PR B Ruling 5).
  wall: [
    wall('ticker-tape', 'north', 1.0, 17.0, 2.05, 2.35),
    wall('ticker-tape', 'north', 18.0, 21.0, 2.05, 2.35),
    wall('ticker-tape', 'west', 1.0, 14.0, 2.05, 2.35),
    wall('window', 'north', 1.3, 4.0, 0.8, 2.0),
    wall('screen', 'north', 4.7, 8.7, 0.6, 1.9),
    wall('window', 'north', 9.5, 12.8, 0.8, 2.0),
    wall('vault-door', 'north', 13.6, 15.6, 0.3, 2.2),
    wall('clock', 'west', 3.05, 3.55, 1.55, 2.05),
    wall('clock', 'west', 4.35, 4.85, 1.55, 2.05),
    wall('clock', 'west', 5.75, 6.25, 1.55, 2.05),
    wall('clock', 'west', 7.15, 7.65, 1.55, 2.05),
    wall('screen', 'west', 9.5, 13.3, 0.6, 1.9),
  ],
  // Section 4: the boardroom pendant, the club lamp, and the approx brass lamp by desk 1 (PR B Ruling 7).
  lights: [
    { kind: 'pendant', x: 17.8, y: 10.75 },
    { kind: 'floor-lamp', x: 15.3, y: 6.4 },
    { kind: 'floor-lamp', x: 3.6, y: 4.55 },
  ],
  stations: STATIONS,
  // Section 6 (PR B Ruling 6: the bull, vault and boardroom are generic stand / sit spots).
  spots: [
    spot('coffee', 'coffee', 17, 2, 'right'),
    spot('water', 'water', 16, 2, 'up'),
    spot('espresso-stool-1', 'coffee', 18, 3, 'up', { x: 18.9, y: 2.6 }),
    spot('espresso-stool-2', 'coffee', 19, 3, 'up', { x: 19.9, y: 2.6 }),
    spot('vault', 'stand', 14, 2, 'up'),
    spot('bull', 'stand', 7, 8, 'up'),
    spot('club-chair-1', 'lounge', 14, 5, 'right', { x: 15.4, y: 5.25 }),
    spot('club-chair-2', 'lounge', 19, 5, 'left', { x: 17.8, y: 5.25 }),
    spot('boardroom-1', 'sit', 17, 12, 'up', { x: 17.8, y: 11.87 }),
  ],
};
