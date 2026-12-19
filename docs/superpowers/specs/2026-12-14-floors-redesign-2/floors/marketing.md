# Marketing (floor 7, "A campaign studio") - labels

Sources: `../07-marketing.png`, `../maps/map-Marketing.png`, `../clusters.json["Marketing"]` (47 clusters, ids 0-46 as drawn on the map), `the plan data["Marketing"]`.
Iso positions were read with a rough projection (screen x = 417 + 23(x-y), screen y = 125 + 11.5(x+y) - 29z on the 1000 px wide board view); anything read that way is marked "approx".

## 1. Desks

Three pinwheels of four desks. Each desk cluster = cream desk + office-chair on the darker band + one screen. The chair band is the dark strip on the map cluster (0.52 beyond the desk edge). Seat point = centre of the 0.46 chair square (desk edge -/+ 0.22). Desk model: existing `desk` (wood top, wood drawers). Screens: 1 per desk (plan has a single 0.8-wide screen strip per desk; board shows one monitor per desk, dark or cyan). Chair seats are pink (accent2).

| # | desk area (x, y, w, h) | facing | chair tile | seat point | model | screens | cluster |
|---|---|---|---|---|---|---|---|
| 1 | 2.44, 2.44, 1.92, 0.92 | down | 3, 2 | 3.40, 2.22 | desk | 1 | 6 |
| 2 | 4.44, 2.44, 0.92, 1.92 | left | 5, 3 | 5.58, 3.40 | desk | 1 | 7 |
| 3 | 3.44, 4.44, 1.92, 0.92 | up | 4, 5 | 4.40, 5.58 | desk | 1 | 18 |
| 4 | 2.44, 3.44, 0.92, 1.92 | right | 2, 4 | 2.22, 4.40 | desk | 1 | 15 |
| 5 | 7.64, 5.74, 1.92, 0.92 | down | 8, 5 | 8.60, 5.52 | desk | 1 | 19 |
| 6 | 9.64, 5.74, 0.92, 1.92 | left | 10, 6 | 10.78, 6.70 | desk | 1 | 21 |
| 7 | 8.64, 7.74, 1.92, 0.92 | up | 9, 8 | 9.60, 8.88 | desk | 1 | 27 |
| 8 | 7.64, 6.74, 0.92, 1.92 | right | 7, 7 | 7.42, 7.70 | desk | 1 | 22 |
| 9 | 2.44, 9.24, 1.92, 0.92 | down | 3, 9 | 3.40, 9.02 | desk | 1 | 29 |
| 10 | 4.44, 9.24, 0.92, 1.92 | left | 5, 10 | 5.58, 10.20 | desk | 1 | 30 |
| 11 | 3.44, 11.24, 1.92, 0.92 | up | 4, 12 | 4.40, 12.38 | desk | 1 | 38 |
| 12 | 2.44, 10.24, 0.92, 1.92 | right | 2, 11 | 2.22, 11.20 | desk | 1 | 35 |

Notes: facing = the way the seated agent looks. Each pinwheel turns clockwise (top desk looks south, right desk west, bottom desk north, left desk east). Chair tile = floor of the seat point; the desks sit on a 0.44 offset so the chair tile partly overlaps the desk's edge tile (same as the plan's own geometry). Chair cluster bounds: desk 1 chair 3.17,1.99,0.46,0.46 (backrest strip 3.19,1.92,0.42,0.07), the others are the same shape rotated.

## 2. Pieces

Every map cluster is listed. Desk clusters are covered by section 1 (desk + chair + screen): 6, 7, 15, 18 | 19, 21, 22, 27 | 29, 30, 35, 38. The chair is an `office-chair`, blocks `chair`, tint `accent2`, area = seat point +/- 0.23, facing as the desk.

| cluster | kind | area (x, y, w, h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 0 | fridge | 13.60, 1.08, 0.80, 0.81 | down | furniture | - | - | grey two-door fridge against north wall |
| 1 | water-cooler | 14.70, 1.22, 0.50, 0.53 | down | furniture | - | - | blue bottle on cream base |
| 2 | plant | 1.26, 1.26, 0.48, 0.48 | down | furniture | - | - | back corner |
| 3 | plant | 6.16, 1.26, 0.48, 0.48 | down | furniture | - | - | left of the stage |
| 4 | mic-stand (NEW) | 7.96, 1.71, 0.28, 0.28 | down | null | - | 4 | on the stage, left end |
| - (not on map) | stage (NEW) | approx 7.20, 1.00, 6.00, 2.00 | down | null | - | 4 | dark purple low platform under the big screen; no cluster drawn, read from board |
| 5 | prop-stand (NEW) | 19.40, 1.80, 0.40, 0.40 | down | furniture | - | 6 | small grey post with round base on the photo sweep |
| 8 | softbox (NEW) | 20.15, 2.95, 0.70, 0.30 | up | furniture | - | 6 | black softbox head on tall stand, lit face towards the backdrop |
| 9 | softbox (NEW) | 18.25, 3.25, 0.70, 0.30 | up | furniture | - | 6 | same, left of the camera, in front of the lift |
| 17 | camera-tripod (NEW) | 19.46, 4.08, 0.28, 0.34 | up | furniture | - | 6 | camera on tripod, facing the backdrop |
| 10 | stool | 8.00, 3.35, 0.40, 0.40 | up | chair | - | 4 | audience stool, gold seat |
| 11 | stool | 9.00, 3.35, 0.40, 0.40 | up | chair | - | 4 | |
| 12 | stool | 10.00, 3.35, 0.40, 0.40 | up | chair | - | 4 | |
| 13 | stool | 11.00, 3.35, 0.40, 0.40 | up | chair | - | 4 | |
| 14 | stool | 12.00, 3.35, 0.40, 0.40 | up | chair | - | 4 | |
| 16 | planter-box | 3.48, 3.48, 0.84, 0.84 | down | furniture | - | 1 | centre of pinwheel one (planter with greenery) |
| 23 | planter-box | 8.68, 6.78, 0.84, 0.84 | down | furniture | - | 2 | centre of pinwheel two |
| 36 | planter-box | 3.48, 10.28, 0.84, 0.84 | down | furniture | - | 3 | centre of pinwheel three |
| 20 | coffee-bar | 14.60, 5.70, 3.00, 0.90 | down | furniture | accent2 | - | pink-fronted island, grey top, coffee machine + fruit bowl on top; serving side north? stools on south side (24-26) so front faces down |
| 24 | stool | 15.00, 6.90, 0.40, 0.40 | up | chair | - | - | island stool |
| 25 | stool | 15.90, 6.90, 0.40, 0.40 | up | chair | - | - | |
| 26 | stool | 16.80, 6.90, 0.40, 0.40 | up | chair | - | - | |
| 28 | tv-unit | 16.20, 8.56, 3.00, 0.56 | down | furniture | - | 7 | wood low unit with a big TV (sunset ad reel) |
| 32 | armchair | 15.00, 10.00, 1.00, 1.10 | right | chair | accent2 | 7 | pink armchair |
| 33 | coffee-table | 16.90, 10.20, 1.60, 0.80 | up | furniture | - | 7 | wood, small items on top |
| 34 | ottoman | 19.50, 10.20, 0.75, 0.75 | left | furniture | accent2 | 7 | pink |
| 41 | sofa | 16.20, 11.90, 3.00, 1.00 | up | chair | - | 7 | mustard sofa facing the TV (accent default) |
| 43 | floor-lamp base | 19.99, 12.29, 0.42, 0.42 | - | furniture | - | 7 | lamp is a light (section 4) |
| 37 | brainstorm-board (NEW) | 7.60, 10.60, 3.20, 0.18 | down | furniture | - | 5 | white board on two legs, many sticky notes, used from the south side |
| 40 | pouf (NEW) | 7.78, 11.58, 0.84, 0.84 | up | chair | - | 5 | pink pouf |
| 42 | pouf (NEW) | 9.18, 12.18, 0.84, 0.84 | up | chair | - | 5 | mustard pouf |
| 39 | pouf (NEW) | 10.58, 11.48, 0.84, 0.84 | up | chair | - | 5 | cyan pouf |
| 31 | plant | 12.36, 9.36, 0.48, 0.48 | down | furniture | - | - | beside pinwheel two |
| 44 | plant | 6.66, 13.06, 0.48, 0.48 | down | furniture | - | - | south edge, left of the poufs |
| 45 | plant | 13.46, 13.26, 0.48, 0.48 | down | furniture | - | - | south edge |
| 46 | plant | 20.21, 13.26, 0.48, 0.48 | down | furniture | - | 7 | south-east corner of the lounge |
| - (not on map) | photo-sweep (NEW) | approx 18.30, 1.00, 2.70, 2.30 | down | null | - | 6 | pink paper floor sweep under the backdrop (flat, walkable) |

Facing for `up/down` pieces here means front direction (e.g. fridge door faces south = `down`).

## 3. Wall

All positions are along the wall in tiles (north wall = x, west wall = y). Heights approx (wall is 2.5).

| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| window | north | 1.20 | 4.20 | 0.80 | 2.10 | three-pane window with sunset, above pinwheel one (approx) |
| neon | north | 5.20 | 6.10 | 1.30 | 1.90 | gold trend-arrow neon (approx) |
| screen (NEW) | north | 6.90 | 12.40 | 0.60 | 2.20 | big pitch screen: slides (cream + yellow + pink bars, cyan picture), above the stage (approx) |
| art | north | 15.20 | 16.60 | 0.90 | 2.00 | sticky-note / campaign calendar board, between water cooler and lift (approx) |
| backdrop (NEW) | north | 18.30 | 21.00 | 0.00 | 2.20 | pink paper roll on a grey roller bar, hangs to the floor; continues as the floor sweep (section 2). Right of the lift (approx) |
| art | west | 2.20 | 4.80 | 0.90 | 2.00 | large campaign-calendar board with coloured sticky notes (approx, near back corner) |
| art | west | 5.90 | 7.10 | 1.00 | 1.80 | small sticky-note frame (approx) |
| neon | west | 7.80 | 8.60 | 1.00 | 1.70 | pink heart neon (approx) |
| art | west | 9.40 | 10.50 | 1.00 | 1.80 | small sticky-note frame (approx) |
| art | west | 11.00 | 12.00 | 1.00 | 1.80 | small sticky-note frame, nearest the front (approx) |

## 4. Lights

- pendant: 3.90, 3.90 (over pinwheel one, centre of its rug)
- pendant: 9.10, 7.20 (over pinwheel two)
- pendant: 3.90, 10.70 (over pinwheel three)
- pendant: 15.50, 6.15 and 17.00, 6.15 (two over the coffee island, approx)
- floor-lamp: 20.20, 12.50 (cluster 43, beside the lounge coffee table / ottoman)
- Wall: photo softboxes (clusters 8, 9) carry a warm glow; give them a point light, no extra light entry.
- Desk lamps: none visible per desk on this floor.

## 5. Rugs and zones

Rugs (dashed, `#e8c39a`):
- round, bounding square 1.30, 1.30, 5.20, 5.20 (centre 3.90, 3.90, r 2.60), pinwheel one
- round, bounding square 6.50, 4.60, 5.20, 5.20 (centre 9.10, 7.20, r 2.60), pinwheel two
- round, bounding square 1.30, 8.10, 5.20, 5.20 (centre 3.90, 10.70, r 2.60), pinwheel three
- rect 14.90, 8.30, 5.85, 5.20 (lounge; rx 0.15)

Zones (white, 7 % opacity): rect 13.30, 1.00, 7.70, 13.00 (the break/east side of the floor).
Lift: 17.00, 0.50, 1.00, 0.50 on the north wall.

## 6. Wander spots

| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| water | water | 15, 2 | up | false | - |
| coffee | coffee | 16, 5 | down | false | - |
| island-stool | coffee | 15, 7 | up | true | 15.20, 7.10 |
| pitch-stage | stage (new) | 10, 2 | down | false | - |
| stage-stool | lounge | 9, 3 | up | true | 9.20, 3.55 |
| brainstorm | board (new) | 9, 11 | up | false | - |
| pouf-pink | lounge | 8, 11 | up | true | 8.20, 12.00 |
| photo-set | photo (new) | 19, 3 | down | false | - |
| lounge-sofa | lounge | 17, 12 | up | true | 17.70, 12.40 |
| lounge-armchair | lounge | 15, 10 | right | true | 15.50, 10.55 |
| tv | tv | 17, 9 | up | false | - |
| window | window | 4, 1 | up | false | - |

Water and coffee are 2.5-5 tiles from the lift door (17-18, y 0.5). Sit spots use the chair-style rule (tile = floor of the seat point).

## 7. New models

| kind | look | size w x d x h | colour |
|---|---|---|---|
| stage | low dark-purple platform with a lighter top edge, under the big screen | 6.0 x 2.0 x 0.30 | `rug`/wall-purple family: follow theme `main` |
| mic-stand | black boom stand with round base and short mic | 0.28 x 0.28 x 1.5 | fixed black |
| screen (wall kind) | flat black-bezel wall display, content graphic (here slides: pink/cream bars + cyan picture) | 5.5 x 0.1 x 1.6 | bezel fixed, content uses `accent`/`accent2` + cyan |
| backdrop (wall kind) | pink paper roll hanging from a grey roller bar, reaching the floor | 2.7 x 0.1 x 2.2 | `accent2` (pink), bar fixed grey |
| photo-sweep | flat pink paper sheet on the floor under the backdrop | 2.7 x 2.3 x 0.02 | `accent2` lighter |
| softbox | black box head with warm glowing front on a thin black stand with round base | 0.70 x 0.30 x 1.8 | fixed black, glow warm |
| camera-tripod | black tripod with small box camera | 0.28 x 0.34 x 1.3 | fixed black |
| prop-stand | small grey post on a round dark base | 0.40 x 0.40 x 0.6 | fixed grey |
| brainstorm-board | white board with silver frame on two legs, many pastel sticky notes | 3.2 x 0.18 x 1.7 | fixed white, notes use accent / accent2 / pastels |
| pouf | rounded stacked beanbag-like seat | 0.84 x 0.84 x 0.6 | pink = `accent2`, mustard = `accent`, cyan fixed |
| neon (existing wall kind) | arrow and heart variants | - | arrow `accent`, heart `accent2` |

## 8. Theme (not NEW; department sheet says "theme.ts: marketing")

| wall | floorWork | floorBreak | corridor | rug | rugBorder | accent | accent2 |
|---|---|---|---|---|---|---|---|
| #4e3670 | #8a6844 | #7d5f3e | #6e5436 | #3d2a58 | #d9a441 | #d9a441 | #c65d7b |

(The board prints `rugBorder` and `accent` both as #d9a441; the header says "THEME - MARKETING" with no NEW tag.)

## 9. Doubts

- Stage platform has no cluster; I placed it from the iso (approx x 7.2-13.2, y 1-3) under the big screen, with stools at y 3.35 as the front. Mic stand cluster 4 is at its left end.
- Backdrop and pink sweep are not drawn on the plan (cluster 5 at 19.4,1.8 may be a small stand, I called it `prop-stand`). The backdrop is treated as a north-wall piece 18.3-21.
- Cluster 20 front: stools are on the south side so I set `facing down`; the coffee machine may sit on the north side.
- Chair tile for desks 1, 5, 9 and others overlaps the desk's edge tile because desks are offset 0.44 from the grid.
- Wall positions come from the projection formula; error about +/- 0.5 tile. West-wall frames are all read as `art`.
- Lights: pendant positions over the island read as approx; the pinwheel pendants match the rug centres exactly.
