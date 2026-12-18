# Game Development (floor 5, "a game room")

Source: ../05-game-development.png, ../maps/map-Game-Development.png, the plan data, ../clusters.json. Cluster ids = map numbers (= ../clusters.json index).
Seat convention: `seat` = centre of the chair strip of the desk cluster (desk rect + ~0.5 tile strip on the side opposite the facing); chair tile = integer tile holding that centre.

## 1. Desks
Battle stations: 1-7 along the north wall (west to east), 8-12 along the west wall (north to south). Cream rects exact.

| # | desk area (x,y,w,h) | facing | chair tile | seat | model | screens |
|---|---|---|---|---|---|---|
| 1 | 2.44, 1.16, 1.92, 0.92 | up | 3,2 | 3.40, 2.36 | battle-desk (NEW) | 1 |
| 2 | 4.44, 1.16, 1.92, 0.92 | up | 5,2 | 5.40, 2.36 | battle-desk | 1 |
| 3 | 6.44, 1.16, 1.92, 0.92 | up | 7,2 | 7.40, 2.36 | battle-desk | 1 |
| 4 | 8.44, 1.16, 1.92, 0.92 | up | 9,2 | 9.40, 2.36 | battle-desk | 1 |
| 5 | 10.44, 1.16, 1.92, 0.92 | up | 11,2 | 11.40, 2.36 | battle-desk | 1 |
| 6 | 12.44, 1.16, 1.92, 0.92 | up | 13,2 | 13.40, 2.36 | battle-desk | 1 |
| 7 | 14.44, 1.16, 1.92, 0.92 | up | 15,2 | 15.40, 2.36 | battle-desk | 1 |
| 8 | 1.16, 3.54, 0.92, 1.92 | left | 2,4 | 2.36, 4.50 | battle-desk | 1 |
| 9 | 1.16, 5.54, 0.92, 1.92 | left | 2,6 | 2.36, 6.50 | battle-desk | 1 |
| 10 | 1.16, 7.54, 0.92, 1.92 | left | 2,8 | 2.36, 8.50 | battle-desk | 1 |
| 11 | 1.16, 9.54, 0.92, 1.92 | left | 2,10 | 2.36, 10.50 | battle-desk | 1 |
| 12 | 1.16, 11.54, 0.92, 1.92 | left | 2,12 | 2.36, 12.50 | battle-desk | 1 |

Desk look: black desk top with a thin neon edge strip along the front (alternating pink / cyan down the row), one wide flat monitor with a cyan glow, keyboard, mug; a gaming chair (racing bucket seat, black with vertical pink and cyan side stripes, on a round base). A soft coloured glow disc (cyan or pink, alternating) lies on the floor under each chair (decor decal). The last desk of the north row (7) and some west ones show a dark/off monitor.

## 2. Pieces
| cluster(s) | kind | area (x,y,w,h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 0 | arcade | 18.17, 1.08, 0.76, 0.90 | down | furniture | - | 5 | cabinet, magenta body, cyan marquee/top; screen faces south |
| 1 | arcade | 19.12, 1.08, 0.76, 0.90 | down | furniture | - | 5 | cabinet, purple body, yellow marquee/top |
| 2 | pinball | 20.09, 1.08, 0.72, 1.80 | down | furniture | - | 5 | table runs north-south, magenta body, teal playfield, dark backbox with orange glow at the north end, legs; player stands at the south end |
| 3-9 | (desk row, north) | 2.44..14.44, 1.17, 1.92 each, 1.47 | up | - | - | 1 | desks 1-7 with chairs |
| 11, 15, 22, 27, 31 | (desk column, west) | 1.17, 3.54/5.54/7.54/9.54/11.54, 1.47, 1.92 | left | - | - | 2 | desks 8-12 with chairs |
| 10 | bookshelf | 1.12, 1.31, 0.44, 1.89 | right | furniture | - | - | tall wood shelf on the west wall near the NW corner, full of colourful books/toys (48 boxes); about 2.2 high |
| 12 | foosball-table (NEW) | 14.40, 3.78, 2.20, 1.64 | up | furniture | - | 6 | green pitch, pink and cyan rods/players, dark legs; long axis east-west; players stand on its north/south sides |
| 13 | tv-unit | 6.40, 4.66, 4.20, 0.56 | down | furniture | - | 3 | long low wood unit carrying a wide screen showing the sunset gradient; faces south to the sofa |
| 14 | coffee-bar | 17.40, 5.20, 3.20, 0.87 | down | furniture | accent2 (pink neon strip) | - | black snack counter: drinks, tablet, a coin; pink neon edge along the front. "snack bar" |
| 16, 17, 18 | stool | 17.80/18.80/19.80, 6.35, 0.40, 0.40 | up | chair | - | - | cyan stools on the bar's south side |
| 19 | beanbag (NEW) | 5.38, 6.58, 0.84, 0.84 | right | chair | accent (cyan) | 3 | console pit, west side, north one |
| 25 | beanbag | 5.38, 8.58, 0.84, 0.84 | right | chair | fixed yellow | 3 | console pit, west side, south one |
| 20 | beanbag | 10.68, 6.68, 0.84, 0.84 | left | chair | fixed green | 3 | console pit, east side |
| 21 | coffee-table | 7.70, 6.70, 1.60, 0.80 | up | furniture | - | 3 | wood low table, controllers/book |
| 24 | sofa | 6.90, 8.50, 3.20, 1.00 | up | chair | accent2 (magenta) | 3 | big magenta sofa on the pit's south side facing the TV |
| 23 | water-cooler | 20.17, 7.70, 0.53, 0.50 | left | furniture | - | - | white cooler, blue bottle, by the east wall |
| 26 | plant | 20.26, 9.46, 0.48, 0.48 | down | furniture | - | - | plant, east wall |
| 28 | coffee-table | 16.60, 10.20, 1.20, 0.75 | up | furniture | - | 7 | wood table, handheld console, glowing lamp-like cube |
| 30 | beanbag | 15.48, 10.58, 0.84, 0.84 | right | chair | accent2 (pink) | 7 | handheld corner, west |
| 29 | beanbag | 18.28, 10.38, 0.84, 0.84 | left | chair | fixed green | 7 | handheld corner, east |
| 32 | beanbag | 16.98, 11.98, 0.84, 0.84 | up | chair | accent (cyan) | 7 | handheld corner, south |
| 33 | floor lamp base (see Lights) | 19.99, 12.69, 0.42, 0.42 | - | null | - | 7 | slim floor lamp east of the round rug |
| 34 | plant | 3.76, 12.96, 0.48, 0.48 | down | furniture | - | - | big plant, SW |
| 35 | plant | 12.96, 13.16, 0.48, 0.48 | down | furniture | - | - | big plant, south |
| (no cluster) | vr-pad (NEW) x2 | approx 5.6, 11.0, 2.2, 2.2 and 9.1, 11.1, 2.2, 2.2 (centres approx 6.7, 12.1 and 10.2, 12.2) | - | null | cyan / pink | 4 | flat glowing circular pads on the floor, a player in a headset stands on each. Read from the iso board only (+-0.7 tile); not in clusters |

Clusters/map numbers all covered: 0-35 (3-9, 11, 15, 22, 27, 31 are desk rows).

## 3. Wall
x along the north wall = 17.5 + (screen px - lift px)/22.8 on the 1000px-wide board; y along the west wall similarly. All "approx".

| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| window | north | 2.5 | 6.0 | 0.8 | 2.0 | purple/violet frame, sunset glow, sill ledge; above desks 1-2 |
| neon | north | 8.5 | 9.6 | 1.0 | 2.0 | cyan gamepad outline |
| window | north | 9.7 | 13.4 | 0.8 | 2.0 | same style, above desks 4-6 |
| neon | north | 14.3 | 15.3 | 1.0 | 2.0 | yellow star |
| neon | north | 19.2 | 20.2 | 1.0 | 2.0 | pink heart, above the arcade cabinets |
| art | west | 4.0 | 5.4 | 1.2 | 2.0 | wood frame, colour blocks (pink, teal, grey); y centre approx 4.7 |
| neon | west | 6.7 | 7.7 | 1.0 | 2.0 | green "play" triangle in a ring; centre approx 7.2 |
| art | west | 9.4 | 10.8 | 1.2 | 2.0 | wood frame, yellow/cyan/green blocks; centre approx 10.1 |
| neon | west | 12.2 | 13.2 | 1.0 | 2.0 | pink ring with a cyan lightning bolt; centre approx 12.7 |

The bookshelf (cluster 10) stands against the west wall at y 1.31-3.2, so the first wall item on the west is at y ~4.

## 4. Lights
- floor-lamp: 20.20, 12.90 (cluster 33; warm white/pink glow beside the handheld corner, seen as a lit lamp on a thin stand)
- no pendants/chandeliers.
- under-chair glow discs (decor) beneath desks 1-7 and 8-12: cyan / pink alternating, radius ~0.8. Decor only.
- no desk lamps.

## 5. Rugs and zones
Rugs (the plan data, stroke #e8c39a):
- rect 5.00, 4.40, 6.90 x 5.70: console-pit rug (purple concentric borders on dark)
- round, centre 17.20, 11.30, radius 2.45: area 14.75, 8.85, 4.90 x 4.90: handheld corner (purple ring)
Zones (fill #ffffff, low opacity): rect 4.50, 4.00, 7.90 x 6.50 (console pit).

## 6. Wander spots
| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| coffee | coffee | 18,4 | down | no | - |
| water | water | 19,8 | right | no | - |
| snack-stool-1 | coffee (sit) | 17,7 | up | yes | 18.00, 6.55 |
| snack-stool-3 | coffee (sit) | 19,7 | up | yes | 20.00, 6.55 |
| console-sofa | tv (sit) | 8,10 | up | yes | 8.50, 9.05 |
| pit-beanbag-cyan | lounge (sit) | 4,7 | right | yes | 5.80, 7.00 |
| pit-beanbag-yellow | lounge (sit) | 4,9 | right | yes | 5.80, 9.00 |
| pit-beanbag-green | lounge (sit) | 11,7 | left | yes | 11.10, 7.10 |
| vr-1 | vr (new kind) | 6,12 | up | no | - |
| vr-2 | vr | 10,12 | up | no | - |
| arcade-1 | arcade | 18,2 | up | no | - |
| arcade-2 | arcade | 19,2 | up | no | - |
| pinball | pinball | 20,3 | up | no | - |
| foosball | foosball (new kind) | 15,6 | up | no | - |
| handheld-pink | lounge (sit) | 14,11 | right | yes | 15.90, 11.00 |
| handheld-green | lounge (sit) | 20,11 | left | yes | 18.70, 10.80 |
| handheld-cyan | lounge (sit) | 17,13 | up | yes | 17.40, 12.40 |

Notes: the sheet's wander spots: console pit, VR pads, arcade, pinball, foosball, snack bar. For sit spots `at` is the free tile next to the seat (the sofa's approach tile is behind it, south). handheld-cyan `at` (17,13) lies partly under the rug only; fine. The arcade cabinets' front (south) tiles (18,2)/(19,2) sit just below the cabinets (y up to 1.98), but the desk row ends x 16.36, so they are free.
Coffee (18,4) is ~3.5 tiles from the lift door. Water at (19,8) is ~7 tiles from the lift, the plan puts cluster 23 there; if the rule needs a closer one, add a second cooler near the lift.

## 7. New models
| kind | look | size (w x d x h) | colour |
|---|---|---|---|
| battle-desk | matte black desk, glowing edge strip along the front (pink or cyan), thin black monitor on a stand with cyan screen glow, keyboard, mug; small dark PC tower under | 1.92 x 0.92 x 0.75 (monitor +0.5) | body fixed black; edge strip alternates `accent`/`accent2`; screen glow fixed cyan |
| gaming-chair | racing bucket seat, high back, black with two vertical stripes (pink and cyan) on the back; round base | 0.5 x 0.5 x 1.1 | stripes follow `accent` + `accent2` |
| foosball-table | green playfield, dark wood sides and legs, 4 steel rods with pink and cyan player figures, scoring beads | 2.20 x 1.64 x 0.9 | green/wood fixed; players `accent`/`accent2` |
| beanbag | rounded squat blob with a small seat dip and a stitched top | 0.84 x 0.84 x 0.65 | cyan = `accent`, pink = `accent2`, yellow and green fixed |
| vr-pad | flat circle, 0.04 high, glowing ring + faint disc | 2.2 diameter | cyan pad `accent`, pink pad `accent2` |
| neon (existing wall kind; new shapes) | glowing tube outlines: gamepad, star, heart, triangle-in-ring, bolt-in-ring | ~1.0 x 1.0 | fixed per sign (cyan, yellow, pink, green, pink+cyan) |

Existing kinds reused: desk (for model fallback), arcade, pinball, bookshelf, tv-unit, coffee-bar, stool, coffee-table, sofa, water-cooler, plant, window, art, neon.

## 8. Theme (board says "THEME - GAMEDEV - NEW")
- wall #2a1f4a
- floorWork #40395e
- floorBreak #352f52
- corridor #2b2646
- rug #1f1a38
- rugBorder #a855f7
- accent #22d3ee
- accent2 #f0409a
NEW = yes (sheet: "New theme: gamedev").

## 9. Doubts
- Pinball and arcade `facing`: I used the front a player sees (south = down). If the app defines pinball's front differently, flip.
- VR pad positions come only from the iso image (no cluster); +-0.7 tile. Also unclear if the pads are drawn bigger (the glow rings are ~2.2 across).
- West wall art/neon y positions +-0.7.
- Snack bar 14: could be a `snack-shelf`; chose `coffee-bar` because it has stools and a counter. Foosball 12 is a new kind.
- Tint markings for beanbags/sofa are my reading of board colours.
- Screens per desk: 1 (one wide monitor).
