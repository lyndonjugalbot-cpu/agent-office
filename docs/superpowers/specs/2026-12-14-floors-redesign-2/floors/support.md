# Support (floor 9, "A call centre help desk") - labels

Sources: `../09-support.png`, `../maps/map-Support.png`, `../clusters.json["Support"]` (45 clusters, ids 0-44), `the plan data["Support"]`.
Iso positions read with a rough projection (screen x = 417 + 23(x-y), screen y = 125 + 11.5(x+y) - 29z on the 1000 px wide board view): "approx".

## 1. Desks

Twelve cubicles in four columns (x) of three (y). Each cubicle cluster (1.53 x 2.0) = wood desk (0.92 x 1.92, vertical) + one screen + a green office-chair on the east side inside a three-sided felt partition. The agent sits east of the desk and looks west. Seat point = chair centre (desk right edge + 0.22). Desk model: existing `desk` (wood), partitions are NEW `cubicle-panel`. Screens: 1 per desk (one 0.06 x 0.8 screen strip on the plan; cyan or dark on the board). Chair seats are teal (accent2).

| # | desk area (x, y, w, h) | facing | chair tile | seat point | model | screens | cluster |
|---|---|---|---|---|---|---|---|
| 1 | 2.04, 2.64, 0.92, 1.92 | left | 3, 3 | 3.18, 3.60 | desk | 1 | 5 |
| 2 | 2.04, 4.74, 0.92, 1.92 | left | 3, 5 | 3.18, 5.70 | desk | 1 | 10 |
| 3 | 2.04, 6.84, 0.92, 1.92 | left | 3, 7 | 3.18, 7.80 | desk | 1 | 19 |
| 4 | 4.74, 2.64, 0.92, 1.92 | left | 5, 3 | 5.88, 3.60 | desk | 1 | 6 |
| 5 | 4.74, 4.74, 0.92, 1.92 | left | 5, 5 | 5.88, 5.70 | desk | 1 | 11 |
| 6 | 4.74, 6.84, 0.92, 1.92 | left | 5, 7 | 5.88, 7.80 | desk | 1 | 20 |
| 7 | 7.44, 2.64, 0.92, 1.92 | left | 8, 3 | 8.58, 3.60 | desk | 1 | 7 |
| 8 | 7.44, 4.74, 0.92, 1.92 | left | 8, 5 | 8.58, 5.70 | desk | 1 | 12 |
| 9 | 7.44, 6.84, 0.92, 1.92 | left | 8, 7 | 8.58, 7.80 | desk | 1 | 21 |
| 10 | 10.14, 2.64, 0.92, 1.92 | left | 11, 3 | 11.28, 3.60 | desk | 1 | 8 |
| 11 | 10.14, 4.74, 0.92, 1.92 | left | 11, 5 | 11.28, 5.70 | desk | 1 | 13 |
| 12 | 10.14, 6.84, 0.92, 1.92 | left | 11, 7 | 11.28, 7.80 | desk | 1 | 22 |

Desk numbers run down each column (north to south), columns left to right. Cubicle cluster origins: x = 1.97, 4.67, 7.37, 10.07; y = 2.60, 4.70, 6.80 (each 1.53 x 2.00).
Desk lamps: the plan puts a small lamp-sized item (0.18 x 0.24 at desk x + 0.10, y + 0.84) on every desk and the board shows amber desk lamps on roughly half of them. I treat it as one small desk lamp per desk (approx).

## 2. Pieces

Cubicle clusters (5-8, 10-13, 19-22) are covered by section 1; the chair is an `office-chair`, blocks `chair`, tint `accent2`, area seat point +/- 0.23.

Each cubicle also carries (NEW `cubicle-panel`, felt navy, blocks furniture, about 1.3 high), offsets from the cubicle origin (ox, oy):
- west panel: ox + 0.03, oy, 0.05 x 2.00 (e.g. cubicle 1: 2.00, 2.60, 0.05, 2.00)
- north panel: ox + 0.08, oy, 1.45 x 0.05 (cubicle 1: 2.05, 2.60, 1.45, 0.05)
- south panel: ox + 0.08, oy + 1.95, 1.45 x 0.05 (cubicle 1: 2.05, 4.55, 1.45, 0.05)
- status-light (NEW): ox, oy + 0.06, 0.12 x 0.12, on top of the west panel's north end (cubicle 1: 1.97, 2.66). One per cubicle, green/amber/red glow.

| cluster | kind | area (x, y, w, h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 0 | fridge | 19.10, 1.08, 0.80, 0.81 | down | furniture | - | - | grey fridge, north wall, right of the lift |
| 1 | side-cabinet | 20.00, 1.10, 0.90, 0.70 | down | furniture | accent2 | - | teal cabinet, white top, black appliance on top (coffee machine) |
| 2 | water-cooler | 18.35, 1.22, 0.50, 0.53 | down | furniture | - | - | |
| 3 | plant | 1.26, 1.26, 0.48, 0.48 | down | furniture | - | - | back corner |
| 4 | plant | 12.66, 1.36, 0.48, 0.48 | down | furniture | - | - | under window B |
| 9 | help-bar (NEW) | 14.60, 3.50, 4.40, 0.87 | down | furniture | accent2 | 6 | long walk-up counter: grey top, teal front with a yellow sign, monitor, small plant and bell on top; staff stand on the north side |
| 14 | stool | 15.20, 4.75, 0.40, 0.40 | up | chair | - | 6 | bar stool, gold seat |
| 15 | stool | 16.60, 4.75, 0.40, 0.40 | up | chair | - | 6 | |
| 16 | stool | 18.00, 4.75, 0.40, 0.40 | up | chair | - | 6 | |
| 17 | plant | 20.26, 6.16, 0.48, 0.48 | down | furniture | - | - | |
| 18 | plant | 13.36, 6.36, 0.48, 0.48 | down | furniture | - | - | |
| 23 | tv-unit | 16.20, 8.56, 3.00, 0.56 | down | furniture | - | 7 | wood unit with big TV |
| 25 | armchair | 15.00, 10.00, 1.00, 1.10 | right | chair | accent2 | 7 | teal armchair |
| 27 | coffee-table | 16.90, 10.20, 1.60, 0.80 | up | furniture | - | 7 | |
| 28 | ottoman | 19.50, 10.20, 0.75, 0.75 | left | furniture | accent2 | 7 | teal |
| 36 | sofa | 16.20, 11.90, 3.00, 1.00 | up | chair | - | 7 | mustard sofa facing the TV |
| 38 | floor-lamp base | 19.99, 12.29, 0.42, 0.42 | - | furniture | - | 7 | light, section 4 |
| 44 | plant | 20.21, 13.26, 0.48, 0.48 | down | furniture | - | 7 | |
| 43 | plant | 13.46, 13.26, 0.48, 0.48 | down | furniture | - | - | |
| 24 | quiet-booth (NEW) | 1.16, 9.85, 1.02, 1.10 | right | furniture | - | 3 | pod against the west wall, flat dark roof, felt sides, open to the east |
| 32 | quiet-booth (NEW) | 1.16, 11.15, 1.02, 1.10 | right | furniture | - | 3 | second pod |
| 29 | floor-lamp base | 3.99, 10.39, 0.42, 0.42 | - | furniture | - | 4 | tall lamp beside the recharge rug; light, section 4 |
| 31 | beanbag (NEW) | 4.88, 10.98, 0.84, 0.84 | right | chair | - | 4 | teal beanbag on the recharge rug |
| 37 | beanbag (NEW) | 5.88, 12.28, 0.84, 0.84 | up | chair | - | 4 | pink |
| 30 | beanbag (NEW) | 6.68, 10.68, 0.84, 0.84 | left | chair | - | 4 | mustard |
| 39 | plant | 3.66, 13.06, 0.48, 0.48 | down | furniture | - | 4 | |
| 40 | plant | 8.16, 13.06, 0.48, 0.48 | down | furniture | - | 4 | |
| 26 | gong (NEW) | 8.64, 10.16, 1.12, 0.08 | down | furniture | - | 5 | wood frame with a brass gong disc, faces the cubicles' south side |
| 35 | team-table | 9.80, 11.90, 2.40, 1.10 | down | furniture | - | 5 | huddle table, laptop and colour tiles |
| 33 | stool | 10.20, 11.25, 0.40, 0.40 | down | chair | - | 5 | north of the huddle table |
| 34 | stool | 11.40, 11.25, 0.40, 0.40 | down | chair | - | 5 | |
| 41 | stool | 10.20, 13.25, 0.40, 0.40 | up | chair | - | 5 | south |
| 42 | stool | 11.40, 13.25, 0.40, 0.40 | up | chair | - | 5 | |

Legend marker 5 ("the gong") sits between the gong (26) and the huddle table (35), so I tied both to it.

## 3. Wall

North wall x, west wall y. Heights approx (wall 2.5).

| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| window | north | 1.00 | 4.10 | 0.80 | 2.10 | window A with sunset (approx) |
| screen (NEW) | north | 4.40 | 9.40 | 0.70 | 2.20 | queue board: black bezel, green/yellow/pink ticket cards and coloured rows; "open tickets, wait time, satisfaction" |
| window | north | 10.30 | 12.80 | 0.80 | 2.10 | window B with sunset |
| screen | north | 13.50 | 16.40 | 0.90 | 2.10 | second queue board near the lift: amber panels with two dark slots and a green bar |
| art | west | 1.90 | 3.30 | 1.00 | 1.90 | small ticket-card frame (approx) |
| clock | west | 4.20 | 4.80 | 1.40 | 2.00 | round clock (approx) |
| art | west | 5.60 | 8.20 | 0.90 | 2.00 | large pin board with coloured ticket cards (approx) |

## 4. Lights

- pendant: 2.50, 3.60 (above cubicle column 1, between desks 1 and 2, approx)
- pendant: 2.50, 6.90 (column 1 south, approx)
- pendant: 8.10, 3.65 (column 3 north, approx)
- pendant: 8.10, 6.70 (column 3 south, approx)
- pendant: 15.80, 3.90 and 17.80, 3.90 (over the help bar, approx)
- floor-lamp: 4.20, 10.60 (cluster 29, recharge corner)
- floor-lamp: 20.20, 12.50 (cluster 38, lounge)
- status lights: one per cubicle (see section 2).
- desk lamps: see section 1 (small amber desk lamp per desk, approx).

## 5. Rugs and zones

Rugs (dashed `#e8c39a`):
- round, bounding square 4.20, 9.80, 4.00, 4.00 (centre 6.20, 11.80, r 2.00), recharge corner
- rect 14.90, 8.30, 5.85, 5.20 (rx 0.15), lounge

Zones (white 7 %): rect 13.30, 1.00, 7.70, 13.00 (east/break side); rect 1.50, 2.20, 11.00, 7.10 (cubicle area).
Lift: 17.00, 0.50, 1.00, 0.50.

## 6. Wander spots

| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| water | water | 18, 2 | up | false | - |
| coffee | coffee | 20, 2 | up | false | - |
| help-bar | help-bar (new) | 16, 2 | down | false | - |
| help-bar-stool | lounge | 15, 4 | up | true | 15.40, 4.95 |
| quiet-booth | booth (new) | 3, 10 | left | false | - |
| quiet-booth-2 | booth (new) | 3, 12 | left | false | - |
| recharge-teal | lounge | 5, 11 | right | true | 5.30, 11.40 |
| recharge-pink | lounge | 6, 12 | up | true | 6.30, 12.70 |
| recharge-gold | lounge | 7, 11 | left | true | 7.10, 11.10 |
| gong | gong (new) | 9, 11 | up | false | - |
| huddle-north | lounge | 10, 11 | down | true | 10.40, 11.45 |
| huddle-south | lounge | 10, 13 | up | true | 10.40, 13.45 |
| lounge-sofa | lounge | 17, 12 | up | true | 17.70, 12.40 |
| tv | tv | 17, 9 | up | false | - |
| window | window | 11, 1 | up | false | - |

Water (18,2) and coffee (20,2) are 1-3 tiles from the lift door (x 17-18).

## 7. New models

| kind | look | size w x d x h | colour |
|---|---|---|---|
| cubicle-panel | thin navy felt partition with a thin lighter top edge | 1.45 x 0.05 x 1.30 (long sides), 0.05 x 2.00 x 1.30 (west side) | `main`/wall blue family |
| status-light | small post with a glowing green dot (can be amber/red) | 0.12 x 0.12 x 1.40 | glow fixed green; post follows wall |
| quiet-booth | closed pod: felt navy sides, flat dark roof, warm light glow under the roof at the open front, small seat inside | 1.02 x 1.10 x 1.9 | felt = `main`, interior accent2 |
| beanbag | big rounded lumpy seat, two stacked blobs | 0.84 x 0.84 x 0.6 | teal = `accent2`, pink and mustard = fixed / `accent` |
| gong | dark wood frame (two posts, top bar) with a brass disc | 1.12 x 0.08 x 1.4 | wood fixed, disc fixed brass |
| help-bar | long walk-up counter, grey top, teal front panel with a small yellow sign, monitor, tiny plant, bell | 4.40 x 0.87 x 1.05 | front = `accent2`, top fixed light grey, sign `accent` |
| screen (wall kind) | black-bezel queue board with cards and bars in green, yellow, pink, amber | 5.0 x 0.1 x 1.5 | bezel fixed; content `accent`, `accent2`, pink |

## 8. Theme (not NEW; department sheet: "theme.ts: support")

| wall | floorWork | floorBreak | corridor | rug | rugBorder | accent | accent2 |
|---|---|---|---|---|---|---|---|
| #3e6484 | #96714a | #87663f | #775833 | #2f4d66 | #d9a441 | #d9a441 | #5fa88a |

## 9. Doubts

- Facing of the cubicles: chair on the east, so agents look west. In the iso the desks look orientated the same way, but I could not read the screens' direction exactly.
- Desk-lamp count: the plan suggests one per desk, the board shows lamps on some; I assumed one per desk.
- Cluster 1 (teal cabinet with a black box) might be a microwave rather than a coffee machine; I used it as the coffee spot.
- Quiet booths 24 and 32: door side read as east (open to the room); the board also shows a dark roof slab.
- Wall board positions and pendant positions come from the projection formula, error about +/- 0.5 tile.
- Legend 5 marker sits at the huddle table, but the legend text says "the gong". I labelled both.
