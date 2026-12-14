# Healthcare (floor 6, "a clinic")

Source: ../06-healthcare.png, ../maps/map-Healthcare.png, the plan data, ../clusters.json. Cluster ids = map numbers (= ../clusters.json index).
Seat convention: `seat` = centre of the chair strip of the desk cluster; chair tile = integer tile that holds it (on the side opposite the facing).

## 1. Desks
Desks 1-4: one per consult bay (north). 5-8: nurses' station (behind the long counter). 9-12: lab bench on the west wall. Cream rects exact.

| # | desk area (x,y,w,h) | facing | chair tile | seat | model | screens |
|---|---|---|---|---|---|---|
| 1 | 1.64, 2.79, 1.92, 0.92 | up | 2,4 | 2.60, 3.97 | clinic-desk (NEW) | 1 |
| 2 | 4.64, 2.79, 1.92, 0.92 | up | 5,4 | 5.60, 3.97 | clinic-desk | 1 |
| 3 | 7.64, 2.79, 1.92, 0.92 | up | 8,4 | 8.60, 3.97 | clinic-desk | 1 |
| 4 | 10.64, 2.79, 1.92, 0.92 | up | 11,4 | 11.60, 3.97 | clinic-desk | 1 |
| 5 | 4.64, 7.04, 1.92, 0.92 | down | 5,6 | 5.60, 6.78 | clinic-desk (inside counter) | 1 |
| 6 | 6.64, 7.04, 1.92, 0.92 | down | 7,6 | 7.60, 6.78 | clinic-desk | 1 |
| 7 | 8.64, 7.04, 1.92, 0.92 | down | 9,6 | 9.60, 6.78 | clinic-desk | 1 |
| 8 | 10.64, 7.04, 1.92, 0.92 | down | 11,6 | 11.60, 6.78 | clinic-desk | 1 |
| 9 | 1.19, 5.94, 0.92, 1.92 | left | 2,6 | 2.37, 6.90 | lab-bench (NEW) | 1 |
| 10 | 1.19, 7.94, 0.92, 1.92 | left | 2,8 | 2.37, 8.90 | lab-bench | 1 |
| 11 | 1.19, 9.94, 0.92, 1.92 | left | 2,10 | 2.37, 10.90 | lab-bench | 1 |
| 12 | 1.19, 11.94, 0.92, 1.92 | left | 2,12 | 2.37, 12.90 | lab-bench | 1 |

Desk looks: bays 1-4: light grey-white desk top with a teal drawer pedestal, black/cyan-glow monitor, keyboard, small potted plant or teal desk lamp, teal swivel chair. Lab bench 9-12: white bench top, teal cabinet doors underneath, monitor (some off/black), keyboard, little test-tube rack, teal chair. Nurses' desks sit behind the teal counter (5-8), same desk with a monitor each.
Seats 1-4: the chair strip spans y 3.71-4.23, so the seat y (3.97) is on the tile edge 3/4; chair tile given as y=4 so it is not under the desk (desk y 2.79-3.71).

## 2. Pieces
| cluster(s) | kind | area (x,y,w,h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 0, 1, 2, 3 | partition-panel (NEW) | 4.00/7.00/10.00/13.00, 1.00, 0.10, 3.80 | right | furniture | accent (teal top cap) | 1 | grey solid panels between the four consult bays, ~1.7 high, teal cap rail. Panel 0 at x=4 separates bay 1 (x 1-4) from bay 2 (4-7); panel 3 at x=13 closes bay 4 |
| 6, 7, 8, 9 | exam-bed (NEW) | 1.40/4.40/7.40/10.40, 1.15, 2.00, 0.74 | down | furniture | - | 1 | narrow bed against the north wall of each bay, under the window: white sheet + pillow, teal blanket edge, grey base; long axis east-west |
| 10, 11, 12, 13 | curtain (NEW) | 2.50/5.50/8.50/11.50, 2.22, 1.45, 0.06 | down | furniture | accent | 1 | translucent teal curtain hanging from a grey ceiling rail between bed and desk in each bay; ~1.6 high (cyan on the map) |
| 14, 15, 16, 17 | (desk row, bays) | 1.64/4.64/7.64/10.64, 2.80, 1.92, 1.43 | up | - | - | 1 | desks 1-4 with chairs |
| 4 | sink-counter (NEW) | 18.30, 1.10, 2.40, 0.70 | down | furniture | - | 6 | white scrub-sink counter on the north wall right of the lift: steel tap + basin, red cup, paper stack. "scrub sink" |
| 5 | pharmacy-shelf (NEW) | 13.70, 1.12, 3.00, 0.44 | down | furniture | - | 5 | tall wood shelving (~2.0 high) on the north wall left of the lift, 4 shelves packed with coloured medicine boxes (69 boxes). Could reuse `bookshelf` geometry with box colours |
| 18 | filing-cabinet (NEW) | 14.28, 3.38, 0.84, 0.78 | down | furniture | - | - | white three-drawer cabinet, dark handles, ~1.1 high |
| 21 | stool | 15.70, 3.70, 0.40, 0.40 | down | chair | accent | - | teal round stool beside the cabinet |
| 19 | exam-bed | 18.50, 3.53, 2.00, 0.74 | down | furniture | - | 6 | recovery bed 1 (white mattress, grey base) |
| 20 | iv-stand (NEW) | 18.06, 3.65, 0.30, 0.10 | down | furniture | - | 6 | slim steel IV pole with a bag, ~1.6 high, west of bed 1 |
| 22 | curtain | 18.10, 4.82, 2.80, 0.06 | down | furniture | accent | 6 | long teal curtain on a grey rail, south of bed 1 (cyan on the map); also appears to drape in front of the bed |
| 23 | exam-bed | 18.50, 5.33, 2.00, 0.74 | down | furniture | - | 6 | recovery bed 2 |
| 24 | iv-stand | 18.06, 5.45, 0.30, 0.10 | down | furniture | - | 6 | second IV pole |
| 31 | curtain | 18.10, 6.62, 2.80, 0.06 | down | furniture | accent | 6 | curtain south of bed 2 |
| 25, 34, 38, 44 | (desk column, lab) | 1.20, 5.94/7.94/9.94/11.94, 1.43, 1.92 | left | - | - | 3 | desks 9-12 with chairs |
| 26 | plant | 13.36, 5.96, 0.48, 0.48 | down | furniture | - | - | tall plant at the corridor mouth between bays and station |
| 27, 28, 29, 30 | (desk row, station) | 4.64/6.64/8.64/10.64, 6.52, 1.92, 1.43 | down | - | - | 2 | desks 5-8 with chairs |
| 32 | nurses-counter (NEW) | 4.20, 6.90, 8.80, 1.60 | down | furniture | accent (teal front) | 2 | long reception counter: teal front panel, pale top, a raised ledge at the west end; sits south of desks 5-8 and wraps their work surfaces; small plant, lamp, papers on it |
| 33 | plant | 20.26, 7.36, 0.48, 0.48 | down | furniture | - | - | plant by the east wall |
| 35 | plant | 13.26, 8.76, 0.48, 0.48 | down | furniture | - | - | plant between waiting room and staff room |
| 39 | waiting-bench (NEW) | 5.20, 10.30, 3.10, 0.58 | up | chair | accent2 (coral red) | 4 | row of 4 seats facing the station; coral |
| 40 | waiting-bench | 9.10, 10.30, 3.10, 0.58 | up | chair | accent2 | 4 | coral, east half of the same row |
| 45 | waiting-bench | 5.20, 12.30, 3.10, 0.58 | up | chair | accent (teal) | 4 | teal row |
| 46 | waiting-bench | 9.10, 12.30, 3.10, 0.58 | up | chair | accent | 4 | teal row, east half |
| 43 | coffee-table | 8.00, 11.20, 1.40, 0.75 | up | furniture | - | 4 | wood table with magazines, between the benches |
| 36 | coffee-bar | 15.20, 9.20, 2.60, 0.90 | down | furniture | accent2 | 7 | coral staff-room counter with coffee machine and a plant; "coffee" |
| 37 | water-cooler | 18.65, 9.30, 0.50, 0.53 | down | furniture | - | 7 | white cooler with blue bottle |
| 42 | coffee-table | 16.90, 10.90, 1.60, 0.80 | up | furniture | - | 7 | wood table, magazine, small plant |
| 47 | sofa | 16.20, 12.40, 3.00, 1.00 | up | chair | accent (teal) | 7 | teal sofa on the south side facing the counter/table |
| 41 | armchair | 19.50, 10.60, 1.00, 1.10 | left | chair | accent2 | 7 | coral armchair facing west |
| 48 | floor lamp base (see Lights) | 15.09, 12.69, 0.42, 0.42 | - | null | - | 7 | floor lamp |
| 49 | plant | 3.36, 13.16, 0.48, 0.48 | down | furniture | - | - | big plant SW |
| 50 | plant | 13.26, 13.16, 0.48, 0.48 | down | furniture | - | - | big plant south, left of the staff room rug |

All cluster ids 0-50 appear above (14-17, 25, 27-30, 34, 38, 44 are desk rows).
Not in the plan: a thin teal floor stripe ("way-finding line") visible in the iso on the corridor floor, approx along y = 5.0 from x 13 to 18 and a short run beside the recovery area. Treat as a decor decal; very approximate.

## 3. Wall
x along the north wall = 17.5 + (screen px - lift px)/22.8 on the 1000px-wide board; all positions "approx" (+-0.5).

| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| window | north | 1.4 | 3.4 | 0.9 | 2.1 | white frame, two sashes, sunset glow; over bay 1's bed |
| art | north | 4.4 | 5.4 | 1.1 | 2.0 | wood frame, red/yellow/blue/teal blocks; over bay 2 |
| first-aid-sign (NEW) | north | 5.7 | 6.4 | 1.2 | 1.9 | white square with a red cross; over bay 2 |
| window | north | 7.5 | 9.5 | 0.9 | 2.1 | over bay 3's bed |
| art | north | 10.7 | 11.7 | 1.1 | 2.0 | wood frame, teal/red/blue blocks; over bay 4 |
| first-aid-sign | north | 12.0 | 12.7 | 1.2 | 1.9 | over bay 4 |
| first-aid-sign | north | 19.4 | 20.1 | 1.2 | 1.9 | above the scrub-sink counter (cluster 4) |
| wall-cabinet (NEW) | west | 6.1 | 9.8 | 1.3 | 2.2 | white glass-door medicine cabinet, 3 doors, bottles in blue/amber/red inside; above desks 9-10 |
| wall-cabinet | west | 10.3 | 13.9 | 1.3 | 2.2 | second 3-door cabinet above desks 11-12 |

The lift door is the only north-wall item between x 17 and 18. The pharmacy shelf stands in front of the north wall (not a wall piece).

## 4. Lights
- floor-lamp: 15.30, 12.90 (cluster 48; slim stand, warm shade with glow; staff room)
- desk lamps (small teal gooseneck/dome lamps, a few): approx on desk 1, on a lab bench desk (10 or 12), and two on the nurses' counter near desks 5 and 7
- no pendants/chandeliers (ceiling not shown).

## 5. Rugs and zones
Rugs (the plan data, stroke #e8c39a):
- rect 4.60, 9.50, 8.20 x 4.25: waiting room (teal rug, pale border)
- rect 14.80, 8.90, 5.95 x 4.80: staff room (teal rug, pale border)
Zones (fill #ffffff, low opacity): bay 1: 1.00, 1.00, 3.00 x 3.80; bay 2: 4.00, 1.00, 3.00 x 3.80; bay 3: 7.00, 1.00, 3.00 x 3.80; bay 4: 10.00, 1.00, 3.00 x 3.80; and 13.40, 1.00, 7.60 x 13.00 (right-hand side: pharmacy / recovery / staff).

## 6. Wander spots
| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| coffee | coffee | 15,10 | up | no | - |
| water | water | 18,10 | up | no | - |
| scrub-sink | water (sink) | 19,2 | up | no | - |
| pharmacy | pharmacy (new kind) | 15,2 | up | no | - |
| staff-sofa | lounge (sit) | 16,11 | up | yes | 17.70, 12.90 |
| waiting-coral | lounge (sit) | 6,11 | up | yes | 6.75, 10.60 |
| waiting-teal | lounge (sit) | 10,13 | up | yes | 10.65, 12.60 |
| recovery-1 | recovery (new kind) | 17,4 | right | yes | 19.00, 3.90 |
| recovery-2 | recovery | 17,5 | right | yes | 19.00, 5.70 |
| nurses-station | station (new kind) | 8,9 | up | no | - |

Notes: sheet wander spots: waiting room, pharmacy, recovery beds, scrub sink, staff room. The plan puts coffee and water in the staff room at the south-east, 9 tiles from the lift (the same distance as the whole floor allows). The scrub sink (19,2) is the closest water point (~2 tiles from the lift), the pharmacy shelf the next; the spec rule (coffee and water close to the lift) cannot be met by the drawn pieces for coffee. waiting-teal `at` (10,13) is south of the bench, valid only if the rug/south edge is walkable (y 13-14 is inside the floor). waiting-coral approach (6,11) is the gap between the coral and teal rows.

## 7. New models
| kind | look | size (w x d x h) | colour |
|---|---|---|---|
| clinic-desk | pale grey/white laminate top, teal drawer pedestal on the chair side, monitor (cyan-lit or black), keyboard | 1.92 x 0.92 x 0.75 | top fixed pale; pedestal and chair follow `accent` |
| lab-bench | white top, teal cabinet doors under, monitor, keyboard, test-tube rack | 0.92 x 1.92 x 0.9 | top fixed white; doors `accent` |
| partition-panel | grey flat panel, teal rail cap on top | 0.10 x 3.80 x 1.7 | panel fixed grey; cap `accent` |
| exam-bed | grey metal base, white mattress with a teal blanket stripe, pillow | 2.00 x 0.74 x 0.55 | fixed whites; stripe `accent` |
| curtain | translucent vertical teal strips hanging from a grey rail | length x 0.06 x 1.6 | `accent` at ~50% alpha |
| iv-stand | steel pole, base star, a drip bag and a small box | 0.30 x 0.10 x 1.6 | steel fixed |
| sink-counter | white cabinet counter, steel basin and tap, small items | 2.40 x 0.70 x 0.9 | fixed white |
| pharmacy-shelf | brown wood frame, four shelves of coloured boxes (red, teal, blue, yellow, cream) | 3.00 x 0.44 x 2.0 | wood fixed; boxes mixed fixed |
| filing-cabinet | white 3-drawer cabinet with dark handles | 0.84 x 0.78 x 1.1 | fixed |
| nurses-counter | long counter: teal front, pale top, thick cap strip | 8.80 x 1.60 x 1.0 | front/trim `accent` |
| waiting-bench | row of 4 seat-and-back modules on a frame | 3.10 x 0.58 x 0.8 | coral = `accent2`, teal = `accent` |
| first-aid-sign (wall) | white square plate with a red cross | 0.7 x 0.7 | cross `accent2` |
| wall-cabinet (wall) | white 3-door glass cabinet with bottles inside | 3.7 x 0.35 x 0.9 | fixed |

Existing kinds reused: stool, coffee-bar, coffee-table, sofa, armchair, water-cooler, plant, window, art.

## 8. Theme (board says "THEME - HEALTHCARE - NEW")
- wall #bfd8d2
- floorWork #d9dfe0
- floorBreak #c8d4d6
- corridor #a9c4c4
- rug #3f8f8a
- rugBorder #e6f2ef
- accent #2a9d8f
- accent2 #e76f6f
NEW = yes (sheet: "New theme: healthcare").

## 9. Doubts
- Clusters 6-9 as beds: the board shows the white bed + curtain near the windows in each bay; the plan sizes (2.0 x 0.74) fit.
- Curtains 10-13 and 22/31 cyan on the map: I made them standalone `curtain` pieces that block movement. If curtains should be walk-through, set blocks null.
- The nurses' counter (32) overlaps the desk clusters 27-30 on the plan (it covers the desk tops); I kept both, desks as stations, counter as front furniture. Chair tiles (y=6) are on the open side of the counter.
- Facing of desks 1-4: board shows the agent looking toward the monitor on the north/left; I used up.
- Waiting bench colours: coral on the north row (closest to the station), teal on the south, by iso positions.
- The way-finding stripe has no cluster; skipped.
- Window/sign x ranges +-0.5; lab cabinets span about 6.1-9.8 and 10.3-13.9 (could be 6.0-9.8 and 10.2-13.9).
