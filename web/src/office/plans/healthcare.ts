/**
 * The Healthcare floor, "a clinic": data transcribed from the spec's floors/healthcare.md (sections 1 to 6), itself
 * read from the board. Values the file marks approx are the board's starting point; the parity check moves them.
 */
import { area, inAccent2, piece, spot, station, wall, type FloorPlan, type StationPlan } from '../floorPlan';

// Section 1: desks 1-4 one per consult bay (north), 5-8 the nurses' station behind its counter, 9-12 the lab bench on
// the west wall. One monitor each.
const CD = 'clinic-desk' as const;
const LB = 'lab-bench' as const;
const STATIONS: StationPlan[] = [
  station(1, area(1.64, 2.79, 1.92, 0.92), 'up', { x: 2, y: 4 }, { x: 2.6, y: 3.97 }, CD, 1),
  station(2, area(4.64, 2.79, 1.92, 0.92), 'up', { x: 5, y: 4 }, { x: 5.6, y: 3.97 }, CD, 1),
  station(3, area(7.64, 2.79, 1.92, 0.92), 'up', { x: 8, y: 4 }, { x: 8.6, y: 3.97 }, CD, 1),
  station(4, area(10.64, 2.79, 1.92, 0.92), 'up', { x: 11, y: 4 }, { x: 11.6, y: 3.97 }, CD, 1),
  station(5, area(4.64, 7.04, 1.92, 0.92), 'down', { x: 5, y: 6 }, { x: 5.6, y: 6.78 }, CD, 1),
  station(6, area(6.64, 7.04, 1.92, 0.92), 'down', { x: 7, y: 6 }, { x: 7.6, y: 6.78 }, CD, 1),
  station(7, area(8.64, 7.04, 1.92, 0.92), 'down', { x: 9, y: 6 }, { x: 9.6, y: 6.78 }, CD, 1),
  station(8, area(10.64, 7.04, 1.92, 0.92), 'down', { x: 11, y: 6 }, { x: 11.6, y: 6.78 }, CD, 1),
  station(9, area(1.19, 5.94, 0.92, 1.92), 'left', { x: 2, y: 6 }, { x: 2.37, y: 6.9 }, LB, 1),
  station(10, area(1.19, 7.94, 0.92, 1.92), 'left', { x: 2, y: 8 }, { x: 2.37, y: 8.9 }, LB, 1),
  station(11, area(1.19, 9.94, 0.92, 1.92), 'left', { x: 2, y: 10 }, { x: 2.37, y: 10.9 }, LB, 1),
  station(12, area(1.19, 11.94, 0.92, 1.92), 'left', { x: 2, y: 12 }, { x: 2.37, y: 12.9 }, LB, 1),
];

export const HEALTHCARE_PLAN: FloorPlan = {
  // Section 5: the bays, station and waiting room; and the pharmacy / recovery / staff side.
  zones: [
    { role: 'floorWork', area: area(1, 1, 12.4, 13) },
    { role: 'floorBreak', area: area(13.4, 1, 7.6, 13) },
  ],
  rugs: [
    { shape: 'rect', area: area(4.6, 9.5, 8.2, 4.25) },
    { shape: 'rect', area: area(14.8, 8.9, 5.95, 4.8) },
  ],
  // Section 2 (the desk rows and the lab column are the stations).
  pieces: [
    // The four consult bays: partitions, beds under the windows, curtains between bed and desk (they block, spec Ruling 4).
    piece('partition-panel', area(4.0, 1.0, 0.1, 3.8), 'right'),
    piece('partition-panel', area(7.0, 1.0, 0.1, 3.8), 'right'),
    piece('partition-panel', area(10.0, 1.0, 0.1, 3.8), 'right'),
    piece('partition-panel', area(13.0, 1.0, 0.1, 3.8), 'right'),
    piece('exam-bed', area(1.4, 1.15, 2.0, 0.74)),
    // Beds 2 to 4 sit 0.11 east of the plan so they clear the partition's tile.
    piece('exam-bed', area(4.51, 1.15, 2.0, 0.74)),
    piece('exam-bed', area(7.51, 1.15, 2.0, 0.74)),
    piece('exam-bed', area(10.51, 1.15, 2.0, 0.74)),
    piece('curtain', area(2.5, 2.22, 1.45, 0.06)),
    piece('curtain', area(5.5, 2.22, 1.45, 0.06)),
    piece('curtain', area(8.5, 2.22, 1.45, 0.06)),
    piece('curtain', area(11.5, 2.22, 1.45, 0.06)),
    // The lift wall: the pharmacy shelf and the scrub sink; a filing cabinet and stool.
    piece('pharmacy-shelf', area(13.7, 1.12, 3.0, 0.44)),
    piece('sink-counter', area(18.3, 1.1, 2.4, 0.7)),
    piece('filing-cabinet', area(14.28, 3.38, 0.84, 0.78)),
    piece('stool', area(15.7, 3.7, 0.4, 0.4), 'down', 'chair'),
    // Recovery: two beds, their IV stands (thin poles beside the beds, so they block nothing) and curtains.
    piece('exam-bed', area(18.5, 3.53, 2.0, 0.74)),
    piece('iv-stand', area(18.06, 3.65, 0.3, 0.1), 'down', null),
    piece('curtain', area(18.1, 4.82, 2.8, 0.06)),
    piece('exam-bed', area(18.5, 5.33, 2.0, 0.74)),
    piece('iv-stand', area(18.06, 5.45, 0.3, 0.1), 'down', null),
    piece('curtain', area(18.1, 6.62, 2.8, 0.06)),
    piece('plant', area(13.36, 5.96, 0.48, 0.48)),
    // The nurses' counter, split into its front run and west ledge (PR B Ruling 3).
    piece('nurses-counter', area(4.2, 7.96, 8.8, 0.54)),
    piece('counter-ledge', area(4.2, 6.9, 0.44, 1.06)),
    piece('plant', area(20.26, 7.36, 0.48, 0.48)),
    piece('plant', area(13.26, 8.76, 0.48, 0.48)),
    // The waiting room: coral rows nearest the station, teal behind, a table between.
    inAccent2(piece('waiting-bench', area(5.2, 10.3, 3.1, 0.58), 'up', 'chair')),
    inAccent2(piece('waiting-bench', area(9.1, 10.3, 3.1, 0.58), 'up', 'chair')),
    piece('waiting-bench', area(5.2, 12.3, 3.1, 0.58), 'up', 'chair'),
    piece('waiting-bench', area(9.1, 12.3, 3.1, 0.58), 'up', 'chair'),
    piece('coffee-table', area(8.0, 11.2, 1.4, 0.75), 'up'),
    // The staff room.
    piece('coffee-bar', area(15.2, 9.2, 2.6, 0.9)),
    piece('water-cooler', area(18.65, 9.3, 0.5, 0.53)),
    piece('coffee-table', area(16.9, 10.9, 1.6, 0.8), 'up'),
    piece('sofa', area(16.2, 12.4, 3.0, 1.0), 'up', 'chair'),
    inAccent2(piece('armchair', area(19.5, 10.6, 1.0, 1.1), 'left', 'chair')),
    piece('plant', area(3.36, 13.16, 0.48, 0.48)),
    piece('plant', area(13.26, 13.16, 0.48, 0.48)),
    // Small desk lamps (approx; they stand on the desk tops and block nothing, PR B Ruling 7): desk 1, lab desk 10,
    // and desks 5 and 7 behind the counter.
    piece('desk-lamp', area(3.05, 2.85, 0.25, 0.25), 'down', null),
    piece('desk-lamp', area(1.3, 8.1, 0.25, 0.25), 'right', null),
    piece('desk-lamp', area(6.1, 7.6, 0.25, 0.25), 'up', null),
    piece('desk-lamp', area(10.1, 7.6, 0.25, 0.25), 'up', null),
  ],
  // Section 3 (all approx).
  wall: [
    wall('window', 'north', 1.4, 3.4, 0.9, 2.1),
    wall('art', 'north', 4.4, 5.4, 1.1, 2.0),
    wall('first-aid-sign', 'north', 5.7, 6.4, 1.2, 1.9),
    wall('window', 'north', 7.5, 9.5, 0.9, 2.1),
    wall('art', 'north', 10.7, 11.7, 1.1, 2.0),
    wall('first-aid-sign', 'north', 12.0, 12.7, 1.2, 1.9),
    wall('first-aid-sign', 'north', 19.4, 20.1, 1.2, 1.9),
    wall('wall-cabinet', 'west', 6.1, 9.8, 1.3, 2.2),
    wall('wall-cabinet', 'west', 10.3, 13.9, 1.3, 2.2),
  ],
  // Section 4: the staff room's floor lamp.
  lights: [{ kind: 'floor-lamp', x: 15.3, y: 12.9 }],
  stations: STATIONS,
  // Section 6 (PR B Ruling 6: the pharmacy, recovery beds and nurses' station are generic stand / sit spots; the scrub
  // sink is a water spot).
  spots: [
    spot('coffee', 'coffee', 15, 10, 'up'),
    spot('water', 'water', 18, 10, 'up'),
    spot('scrub-sink', 'water', 19, 2, 'up'),
    spot('pharmacy', 'stand', 15, 2, 'up'),
    spot('staff-sofa', 'lounge', 16, 11, 'up', { x: 17.7, y: 12.9 }),
    spot('waiting-coral', 'lounge', 6, 11, 'up', { x: 6.75, y: 10.6 }),
    spot('waiting-teal', 'lounge', 10, 13, 'up', { x: 10.65, y: 12.6 }),
    spot('recovery-1', 'sit', 17, 4, 'right', { x: 19.0, y: 3.9 }),
    spot('recovery-2', 'sit', 17, 5, 'right', { x: 19.0, y: 5.7 }),
    spot('nurses-station', 'stand', 8, 9, 'up'),
  ],
};
