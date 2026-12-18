# Academic (floor 1, "A college reading room")

Sources: ../maps/map-Academic.png, ../01-academic.png, the plan data, ../clusters.json. Cluster ids = the numbers drawn on the map (index in ../clusters.json). Everything read from the iso board is "approx".

## 1. Desks
Two reading tables (A: desks 1-6, B: desks 7-12). Each table is three 1.92-wide segments side by side; each segment has a north row desk and a south row desk facing each other across a 0.08 gap, a chair on each outer side, and a green banker lamp per desk. Desk numbering: north row 1,2,3 then south row 4,5,6 (table A); 7,8,9 / 10,11,12 (table B).

Chair tile rule used: the integer tile just outside the desk on the chair side (north chairs: floor(desk.y)-1; south chairs: ceil(desk.bottom)). The real chair rectangle is 0.52 deep and straddles the tile edge, so the seat point is the chair centre.

| # | desk area (x,y,w,h) | facing | chair tile | seat | model | screens |
|---|---|---|---|---|---|---|
| 1 | 2.64, 3.44, 1.92, 0.92 | down | 3,2 | 3.60, 3.18 | reading-desk (NEW) | 1 |
| 2 | 4.64, 3.44, 1.92, 0.92 | down | 5,2 | 5.60, 3.18 | reading-desk | 1 |
| 3 | 6.64, 3.44, 1.92, 0.92 | down | 7,2 | 7.60, 3.18 | reading-desk | 1 |
| 4 | 2.64, 4.44, 1.92, 0.92 | up | 3,6 | 3.60, 5.62 | reading-desk | 1 |
| 5 | 4.64, 4.44, 1.92, 0.92 | up | 5,6 | 5.60, 5.62 | reading-desk | 1 |
| 6 | 6.64, 4.44, 1.92, 0.92 | up | 7,6 | 7.60, 5.62 | reading-desk | 1 |
| 7 | 2.64, 8.44, 1.92, 0.92 | down | 3,7 | 3.60, 8.18 | reading-desk | 1 |
| 8 | 4.64, 8.44, 1.92, 0.92 | down | 5,7 | 5.60, 8.18 | reading-desk | 1 |
| 9 | 6.64, 8.44, 1.92, 0.92 | down | 7,7 | 7.60, 8.18 | reading-desk | 1 |
| 10 | 2.64, 9.44, 1.92, 0.92 | up | 3,11 | 3.60, 10.62 | reading-desk | 1 |
| 11 | 4.64, 9.44, 1.92, 0.92 | up | 5,11 | 5.60, 10.62 | reading-desk | 1 |
| 12 | 6.64, 9.44, 1.92, 0.92 | up | 7,11 | 7.60, 10.62 | reading-desk | 1 |

Per desk (board): one flat monitor on the table (alternating lit cyan and dark), keyboard, one green banker lamp (`banker-lamp`, NEW small prop, ~0.3 x 0.3 x 0.45, near the east end of each desk top, approx), a paper sheet. Chairs are maroon swivel office chairs (`office-chair`, tint accent2, blocks 'chair').

## 2. Pieces
| cluster | kind | area (x,y,w,h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 6 | desk row (table A, segment 1): desks 1+4 + 2 chairs + lamps/monitors | 2.64, 2.92, 1.92, 2.96 | n/a (desks face each other) | furniture; chairs 'chair' | chairs accent2 | 1 | 28 boxes. Chair areas approx 0.5 x 0.5: (3.35,2.92) north, (3.35,5.38) south |
| 7 | desk row (table A, segment 2): desks 2+5 | 4.64, 2.92, 1.92, 2.96 | n/a | furniture | | 1 | same |
| 8 | desk row (table A, segment 3): desks 3+6 | 6.64, 2.92, 1.92, 2.96 | n/a | furniture | | 1 | same |
| 19 | desk row (table B, segment 1): desks 7+10 | 2.64, 7.92, 1.92, 2.96 | n/a | furniture | | 2 | same, y shifted +5 |
| 20 | desk row (table B, segment 2): desks 8+11 | 4.64, 7.92, 1.92, 2.96 | n/a | furniture | | 2 | |
| 21 | desk row (table B, segment 3): desks 9+12 | 6.64, 7.92, 1.92, 2.96 | n/a | furniture | | 2 | |
| 0 | coffee-bar (tea counter) | 18.3, 1.1, 2.5, 0.9 | down | furniture | | none (wander "tea counter") | maroon base, white top, black coffee/tea machine, fruit bowl, a small plant on top (13 boxes). Counter is ~1.0 high |
| 1 | bookshelf (north wall stack, ladder-free) | 1.7, 1.12, 3.4, 0.44 | down | furniture | | 3 | tall wood bookshelf against the north wall, ~2.2 high, coloured spines |
| 2 | water-cooler | 15.95, 1.22, 0.5, 0.53 | down | furniture | | | left of the lift |
| 3 | plant | 1.16, 1.26, 0.48, 0.48 | n/a | furniture | | | corner plant behind the shelves |
| 4 | lectern | 11.9, 2.0, 0.8, 0.5 | down | furniture | | 4 | NEW `lectern`: slim wood stand with a slanted top, ~0.8 x 0.5 x 1.1, stands under the blackboard |
| 5 | bookshelf (west wall stack) | 1.12, 2.3, 0.44, 3.4 | right | furniture | | 3 | the shelf the library ladder leans on |
| (in 5) | library-ladder | approx 1.12, 3.9, 0.44, 0.5 | right | null | | 3 | NEW. Not a separate cluster (merged into 5). Wood ladder leaning on shelf 5 at about y 3.9-4.4. Could be drawn as part of the shelf |
| 9 | lecture-bench (north bench) | 10.5, 3.5, 3.7, 0.45 | up | furniture | | 4 | NEW (see 7). Long dark-red wooden bench, seat ~0.5 high. Agents on it face the lectern |
| 13 | lecture-bench (south bench) | 10.5, 4.8, 3.7, 0.45 | up | furniture | | 4 | same |
| 12 | team-table (tutorial table) | 16.0, 4.3, 3.0, 1.2 | n/a | furniture | | 5 | light wood top with a laptop, papers, a few coloured notebooks (11 boxes) |
| 10 | office-chair | 16.47, 3.57, 0.46, 0.53 | down | chair | accent2 | 5 | north-west chair of the tutorial table |
| 11 | office-chair | 18.07, 3.57, 0.46, 0.53 | down | chair | accent2 | 5 | north-east chair |
| 14 | office-chair | 16.47, 5.7, 0.46, 0.53 | up | chair | accent2 | 5 | south-west chair |
| 15 | office-chair | 18.07, 5.7, 0.46, 0.53 | up | chair | accent2 | 5 | south-east chair |
| 16 | plant | 12.36, 6.66, 0.48, 0.48 | n/a | furniture | | | in front of the lecture nook rug |
| 17 | bookshelf (west wall stack, lower) | 1.12, 7.6, 0.44, 3.4 | right | furniture | | 3 | |
| 18 | bookshelf (free-standing divider, low) | 9.6, 7.7, 0.5, 3.4 | right | furniture | | 2 | shorter, ~1.3 high, books on the east face (visible from the iso camera). Standing at the east end of table B |
| 22 | plant | 20.26, 7.96, 0.48, 0.48 | n/a | furniture | | | east side |
| 23 | globe | 14.1, 8.3, 0.6, 0.6 | n/a | furniture | | 6 | NEW `globe`: brass stand with a blue sphere, ~1.3 high |
| 24 | floor lamp base | 19.89, 9.09, 0.42, 0.42 | n/a | null | | | -> section 4 (light) |
| 25 | armchair (wing chair, west) | 15.2, 10.3, 1.0, 1.1 | right | furniture | accent2 | 6 | maroon wing chair, seat is sit-able |
| 26 | armchair (wing chair, east) | 18.7, 10.3, 1.0, 1.1 | left | furniture | accent2 | 6 | |
| 27 | coffee-table (with chess board) | 16.95, 10.4, 0.9, 0.9 | n/a | furniture | | 6 | small wood table, chessboard on top |
| 28 | sofa | 15.9, 12.6, 3.0, 1.0 | up | furniture | | 6 | dark green sofa, back to the south wall |
| 29 | plant | 1.26, 13.16, 0.48, 0.48 | n/a | furniture | | | south-west corner |
| 30 | plant | 13.26, 13.16, 0.48, 0.48 | n/a | furniture | | | south edge |

## 3. Wall
Positions along the wall in tiles, approx (matched from iso screen x). Wall is 2.5 high.

| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| window | north | 5.70 | 8.70 | 0.90 | 2.05 | three-pane window, sunset sky, wood frame (approx) |
| blackboard (NEW) | north | 10.30 | 14.60 | 0.80 | 1.90 | green chalkboard in a wood frame with chalk waves/triangle drawings, above the lecture nook (approx) |
| clock | north | 15.30 | 15.80 | 1.55 | 2.00 | round white-faced wall clock, right of the blackboard |
| art | west | 11.60 | 13.10 | 1.00 | 1.80 | framed picture, orange/blue/teal blocks |
| clock | west | 6.00 | 6.50 | 1.55 | 2.00 | round clock between the two west shelves |
| (wall trim) | all | | | ~0.5 | | thin gold picture-rail along the wall at low height; part of the wall model, not a piece |

## 4. Lights
| kind | x | y | note |
|---|---|---|---|
| pendant | 3.60 | 4.40 | over table A west half, brass cone shade (approx; hidden behind shelf on the board) |
| pendant | 7.60 | 4.40 | over table A east half (approx) |
| pendant | 3.60 | 9.40 | over table B west half (approx) |
| pendant | 7.60 | 9.40 | over table B east half (approx) |
| pendant | 17.50 | 4.90 | over the tutorial table (approx) |
| floor-lamp | 20.10 | 9.30 | cluster 24, warm cream shade, next to the east armchair rug |
Desk lamps: one green banker lamp on every one of the 12 desks (see section 1).

## 5. Rugs and zones
Rugs (stroke #e8c39a, fill opacity .1 on the plan; board draws maroon with a gold border):
| shape | area (x,y,w,h) | note |
|---|---|---|
| rect | 2.1, 2.65, 7.0, 3.5 | under table A |
| rect | 2.1, 7.65, 7.0, 3.5 | under table B |
| rect | 10.0, 1.75, 4.7, 4.45 | lecture nook |
| round | 15.3, 2.7, 4.4, 4.4 (cx 17.5, cy 4.9, r 2.2) | tutorial table |
| round | 14.7, 8.2, 5.4, 5.4 (cx 17.4, cy 10.9, r 2.7) | reading lounge |
Zones (white, opacity .07): rect 13.2, 1.0, 7.8, 13.0 (the break/east zone, floorBreak colour).

## 6. Wander spots
| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| coffee | coffee | 19,2 | up | false | null |
| water | water | 16,2 | up | false | null |
| stacks | stacks (NEW kind: browse the shelves) | 2,2 | up | false | null |
| lecture-nook | lecture (NEW) | 12,6 | up | true | 12.00, 5.03 (sits on bench 13) |
| tutorial-table | tutorial (NEW) | 16,6 | up | true | 16.70, 5.97 (chair 14) |
| chess | chess (NEW) | 14,11 | right | true | 15.70, 10.85 (west wing chair, faces the chess table) |
Lift is at x 17-18 on the north wall: coffee 1-2 tiles east, water 1 tile west.

## 7. New models
| kind | look | size (w x d x h) | colour |
|---|---|---|---|
| reading-desk | dark walnut long table segment with a modesty front panel and turned-in legs; a monitor, keyboard and banker lamp sit on it | 1.92 x 0.92 x 0.78 per desk | wood fixed; no accent |
| banker-lamp | green glass shade on a brass stem, warm bulb glow | 0.3 x 0.3 x 0.45 | green fixed (shade) with brass accent |
| lectern | slanted-top wooden stand | 0.8 x 0.5 x 1.1 | wood fixed |
| lecture-bench | long low dark-red wood bench, no back | 3.7 x 0.45 x 0.5 | accent2 (maroon) |
| globe | brass stand and ring, blue sphere | 0.6 x 0.6 x 1.3 | blue fixed, brass accent |
| library-ladder | slim wood ladder leaning against a shelf | 0.4 x 0.5 x 2.0 | wood fixed |
| blackboard (wall) | dark green board in a wood frame, white chalk drawings | 4.3 x 0.08 x 1.1 | fixed |
Existing kinds reused with a re-skin: bookshelf (tall, dark wood), coffee-bar (maroon base), armchair (maroon wing chair, tint accent2), sofa (dark green), team-table (light wood), office-chair (maroon).

## 8. Theme (board says NEW)
wall #2f4a3c, floorWork #7a5a3a, floorBreak #6e5034, corridor #5f442b, rug #6a2a2a, rugBorder #c9a24a, accent #c9a24a, accent2 #7a2f2f. The board heading reads "THEME · ACADEMIC · NEW".

## 9. Doubts
- Chair tile vs seat: the chair rects straddle tile edges (0.08 over a tile boundary for north chairs); I gave the clear tile outside the desk. If the app uses floor(seat) instead the north chairs would be tile y 3 (desk overlap).
- Pendant positions are inferred by reverse-projecting the iso board (about +-0.7 tile). Four pendants are the pattern; the west one over table A is hidden by a shelf on the board.
- Library ladder is not its own cluster; placed as an add-on to cluster 5.
- Window x-range, blackboard range etc. +-0.3 tile.
- Wander spots: the sheet lists stacks, lecture nook, tutorial table, chess, tea counter; I added water. No window spot (shelves block the window).
- Face-screen count: one monitor per desk (lit/dark alternate).
