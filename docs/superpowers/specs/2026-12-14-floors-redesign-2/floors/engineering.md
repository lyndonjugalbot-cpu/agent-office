# Engineering (floor 3, "A dev lab")

Sources: ../maps/map-Engineering.png, ../03-engineering.png, the plan data, ../clusters.json. Cluster ids = numbers on the map. Iso readings are "approx".

## 1. Desks
Two long benches along the y axis. Bench one = clusters 5, 8, 12 (x 2.52-5.48), bench two = 6, 9, 13 (x 7.52-10.48). Each segment is 1.92 deep (y) with two desks side by side (west desk and east desk, 0.92 wide each, 0.08 gap) with a thin dark divider with the two monitors in between; chairs sit on the outer west and east sides, so west desks face right (east) and east desks face left (west). Numbering runs down the west column then the east column: west 1,2,3 / east 4,5,6 (bench one), west 7,8,9 / east 10,11,12 (bench two).

Chair tile rule: the integer tile just outside the desk on the chair side (west chair x: floor(desk.x)-1; east chair x: ceil(desk.right)); y = floor(desk centre y). Seat point = chair centre.

| # | desk area (x,y,w,h) | facing | chair tile | seat | model | screens |
|---|---|---|---|---|---|---|
| 1 | 3.04, 2.44, 0.92, 1.92 | right | 2,3 | 2.78, 3.40 | bench-desk (NEW) | 2 |
| 2 | 3.04, 4.44, 0.92, 1.92 | right | 2,5 | 2.78, 5.40 | bench-desk | 2 |
| 3 | 3.04, 6.44, 0.92, 1.92 | right | 2,7 | 2.78, 7.40 | bench-desk | 2 |
| 4 | 4.04, 2.44, 0.92, 1.92 | left | 5,3 | 5.22, 3.40 | bench-desk | 2 |
| 5 | 4.04, 4.44, 0.92, 1.92 | left | 5,5 | 5.22, 5.40 | bench-desk | 2 |
| 6 | 4.04, 6.44, 0.92, 1.92 | left | 5,7 | 5.22, 7.40 | bench-desk | 2 |
| 7 | 8.04, 2.44, 0.92, 1.92 | right | 7,3 | 7.78, 3.40 | bench-desk | 2 |
| 8 | 8.04, 4.44, 0.92, 1.92 | right | 7,5 | 7.78, 5.40 | bench-desk | 2 |
| 9 | 8.04, 6.44, 0.92, 1.92 | right | 7,7 | 7.78, 7.40 | bench-desk | 2 |
| 10 | 9.04, 2.44, 0.92, 1.92 | left | 10,3 | 10.22, 3.40 | bench-desk | 2 |
| 11 | 9.04, 4.44, 0.92, 1.92 | left | 10,5 | 10.22, 5.40 | bench-desk | 2 |
| 12 | 9.04, 6.44, 0.92, 1.92 | left | 10,7 | 10.22, 7.40 | bench-desk | 2 |

Board: honey-brown wood bench tops on steel/blue-grey side panels, two monitors per seat (some glowing cyan, others dark), keyboard, mug, paper. Chairs are pale blue office chairs (`office-chair`, tint accent2, blocks 'chair').

## 2. Pieces
| cluster | kind | area (x,y,w,h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 5 | desk-row segment + 2 chairs (bench one, y 1: desks 1,4) | 2.52, 2.44, 2.96, 1.92 | n/a | furniture; chairs 'chair' | chairs accent2 | 1 | 32 boxes |
| 8 | bench one segment 2 (desks 2,5) | 2.52, 4.44, 2.96, 1.92 | n/a | same | | 1 | |
| 12 | bench one segment 3 (desks 3,6) | 2.52, 6.44, 2.96, 1.92 | n/a | same | | 1 | |
| 6 | bench two segment 1 (desks 7,10) | 7.52, 2.44, 2.96, 1.92 | n/a | same | | 2 | |
| 9 | bench two segment 2 (desks 8,11) | 7.52, 4.44, 2.96, 1.92 | n/a | same | | 2 | |
| 13 | bench two segment 3 (desks 9,12) | 7.52, 6.44, 2.96, 1.92 | n/a | same | | 2 | |
| 0 | arcade | 15.82, 1.08, 0.76, 0.9 | down | furniture | | 7 | blue cabinet with a cyan-lit screen and an amber marquee, ~1.7 high, left of the lift |
| 1 | drinks-cooler | 18.18, 1.08, 0.84, 0.77 | down | furniture | | | NEW (see 7): dark glass-door cabinet lit cyan, right of the lift |
| 2 | fridge | 19.15, 1.08, 0.8, 0.81 | down | furniture | | | silver double-door fridge, ~1.7 high |
| 3 | water-cooler | 20.2, 1.22, 0.5, 0.53 | down | furniture | | | |
| 4 | plant | 1.26, 1.26, 0.48, 0.48 | n/a | furniture | | | north-west corner, under the window |
| 7 | ping-pong-table | 14.5, 3.44, 2.74, 1.64 | n/a | furniture | | 5 | NEW: green table, white centre line, net across the middle (net across the short axis at x about 15.9), blue steel legs, ~0.8 high; players stand at the west and east ends |
| 10 | island (coffee island) | 18.2, 5.7, 2.6, 0.9 | down | furniture | accent2 | 6 | blue-grey base, pale top, black coffee machine, fruit bowl; stools south |
| 14 | stool | 18.7, 6.9, 0.4, 0.4 | n/a | chair | | 6 | wooden seat, steel pole |
| 15 | stool | 19.8, 6.9, 0.4, 0.4 | n/a | chair | | 6 | |
| 11 | plant | 13.66, 6.16, 0.48, 0.48 | n/a | furniture | | 2 | |
| 17 | plant | 12.36, 9.36, 0.48, 0.48 | n/a | furniture | | | |
| 18 | server-rack | 2.6, 9.88, 0.8, 0.77 | down | furniture | | 3 | NEW. LED face toward the room (south) |
| 19 | server-rack | 3.6, 9.88, 0.8, 0.77 | down | furniture | | 3 | |
| 21 | server-rack | 1.1, 10.08, 0.77, 0.8 | right | furniture | | 3 | west-wall row |
| 25 | server-rack | 1.1, 11.08, 0.77, 0.8 | right | furniture | | 3 | |
| 27 | server-rack | 1.1, 12.08, 0.77, 0.8 | right | furniture | | 3 | |
| 31 | server-rack | 1.1, 13.08, 0.77, 0.8 | right | furniture | | 3 | |
| (not a cluster) | glass-wall panel | 5.23, 9.66, 0.14, 1.68 | right | furniture | | 3 | NEW. Cyan rects in the plan data (fill #7fd3ff). Translucent blue-grey glass, ~2.2 high, thin steel frame |
| (not a cluster) | glass-wall panel | 5.23, 12.56, 0.14, 1.48 | right | furniture | | 3 | same, south part |
| (gap 11.34-12.56) | glass door | 5.23, 11.34, 0.14, 1.22 | right | null | | 3 | walkable gap; the board draws a framed glass door leaf with a steel handle bar here |
| 20 | whiteboard (free-standing) | 6.7, 9.95, 3.2, 0.18 | down | furniture | | 4 | NEW: wheeled steel-frame whiteboard with a row of coloured sticky notes, ~1.6 high, front faces south toward the stand-up circle |
| 29 | stool | 11.1, 12.4, 0.4, 0.4 | n/a | chair | | 4 | tall bar stool, orange seat |
| 30 | maker-bench | 6.6, 12.85, 4.0, 0.85 | up | furniture | | 3 (label near it) / 4 | NEW: long wood workbench on steel legs with a black 3D printer (orange frame), a red toolbox, green mat, ~0.95 high |
| 16 | tv-unit | 16.2, 8.56, 3.0, 0.56 | down | furniture | | 7 | low wood unit, big TV showing a sunset |
| 22 | coffee-table | 16.9, 10.2, 1.6, 0.8 | n/a | furniture | | 7 | low wood table with a mug and snacks |
| 23 | beanbag (west) | 15.23, 10.28, 0.84, 0.84 | right | furniture | accent2 | 7 | NEW: pale-blue rounded beanbag, ~0.6 high |
| 24 | beanbag (east) | 19.48, 10.38, 0.84, 0.84 | left | furniture | accent2 | 7 | teal-ish beanbag |
| 26 | sofa | 16.2, 11.9, 3.0, 1.0 | up | furniture | accent | 7 | tan sofa facing the tv |
| 28 | floor lamp base | 19.99, 12.29, 0.42, 0.42 | n/a | null | | 7 | -> section 4 |
| 32 | plant | 13.46, 13.26, 0.48, 0.48 | n/a | furniture | | | |
| 33 | plant | 20.21, 13.26, 0.48, 0.48 | n/a | furniture | | | |
Note: the board also has a raised-floor look (blue grid tiles with a faint cyan grid) inside the server room zone; treat it as a floor treatment for zone (1.0, 9.7, 4.3, 4.3), not a piece.

## 3. Wall
Approx, matched from iso screen x. Wall is 2.5 high.
| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| window | north | 1.70 | 4.70 | 0.90 | 2.10 | three panes, sunset; sits over the north end of bench one |
| window | north | 5.90 | 9.00 | 0.90 | 2.10 | over bench two |
| build-wall (NEW) | north | 9.80 | 13.00 | 0.95 | 2.05 | black status screen with three coloured cards (green / amber / red) and progress bars |
| sprint-board (NEW) | north | 13.40 | 15.70 | 0.90 | 1.95 | pale board with columns of coloured sticky notes |
| screen (NEW; chart) | west | 5.70 | 8.50 | 1.00 | 2.00 | dark monitor-style wall display with two cyan/purple line charts (the "dashboard") |
| clock | west | 4.40 | 4.90 | 1.55 | 2.00 | round clock |
| art | west | 2.00 | 3.50 | 1.00 | 1.85 | framed board with small coloured sticky-note blocks (could use the sprint-board model) |
Lift door at 17-18 on the north wall. No neon.

## 4. Lights
| kind | x | y | note |
|---|---|---|---|
| pendant | 4.00 | 3.40 | over bench one north part (approx) |
| pendant | 4.00 | 6.40 | over bench one south part (approx) |
| pendant | 9.00 | 3.40 | over bench two (approx) |
| pendant | 9.00 | 6.40 | over bench two (approx) |
| pendant | 19.50 | 6.15 | over the coffee island (approx) |
| floor-lamp | 20.20 | 12.50 | lounge, by the sofa (cluster 28) |
Warm orange cone shades with a glow pool.

## 5. Rugs and zones
Rugs (board draws dark slate rugs with an orange border):
| shape | area (x,y,w,h) | note |
|---|---|---|
| rect | 1.9, 2.0, 4.2, 6.8 | bench one |
| rect | 6.9, 2.0, 4.2, 6.8 | bench two |
| round | 6.95, 10.15, 2.7, 2.7 (cx 8.3, cy 11.5, r 1.35) | stand-up circle |
| rect | 14.9, 8.3, 5.85, 5.2 | hack lounge |
Zones (white opacity .07): rect 13.3, 1.0, 7.7, 13.0 (east break area); rect 1.0, 9.7, 4.3, 4.3 (server room, raised-floor look).
Glass (cyan) rects: 5.23, 9.66, 0.14 x 1.68 and 5.23, 12.56, 0.14 x 1.48.

## 6. Wander spots
| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| coffee | coffee | 19,4 | down | false | null |
| water | water | 20,2 | up | false | null |
| arcade | arcade | 16,2 | up | false | null |
| table-tennis | table-tennis (NEW) | 13,4 | right | false | null |
| server-room | server (NEW) | 3,12 | left | false | null |
| stand-up | standup (NEW) | 8,11 | up | false | null |
| maker-bench | maker (NEW) | 7,12 | down | false | null |
| lounge-sofa | lounge | 17,13 | up | true | 17.70, 12.40 |
| lounge-beanbag | lounge | 14,11 | right | true | 15.65, 10.70 |
Lift door is at 17-18; arcade is 1 tile west, water 3 east, coffee about 4 south-east. The maker-bench `at` tile overlaps the bench by 0.15 tile; fine to move to 7,11 if the app is strict.

## 7. New models
| kind | look | size (w x d x h) | colour |
|---|---|---|---|
| bench-desk | honey-brown wood top, steel side panel, dark divider in the seam, two monitors on arms | 0.92 x 1.92 x 0.78 per desk | wood fixed, side panel follows accent2 |
| server-rack | dark steel cabinet with rows of blinking amber and cyan LEDs on the front | 0.8 x 0.77 x 1.9 | steel fixed, LEDs: accent (amber) + accent2 (cyan) |
| glass-wall | translucent blue-grey glass panel in a thin steel frame, plus a glass door with a steel handle bar | 0.14 x 1.4-1.7 x 2.2 | glass fixed |
| ping-pong-table | green top, white lines, white net, steel legs | 2.74 x 1.64 x 0.8 | green fixed |
| whiteboard | wheeled steel-frame board with sticky notes | 3.2 x 0.18 x 1.6 | fixed (notes multicolour) |
| maker-bench | wood workbench on steel legs, a 3D printer (black, orange frame), red toolbox, green cutting mat | 4.0 x 0.85 x 0.95 | wood fixed; printer frame = accent |
| beanbag | rounded fabric beanbag | 0.84 x 0.84 x 0.6 | accent2 |
| drinks-cooler | dark tall cabinet with a cyan-lit glass door | 0.84 x 0.77 x 1.8 | dark fixed, glow cyan |
| build-wall (wall) | black screen with three coloured cards and bars | 3.2 x 0.08 x 1.1 | screen glow: green/amber/red fixed |
| sprint-board (wall) | pale board with coloured notes | 2.3 x 0.08 x 1.05 | fixed |
| chart-screen (wall; call it "screen") | dark display with two line charts | 2.8 x 0.08 x 1.0 | glow cyan/purple fixed |
Existing kinds reused: arcade, fridge, water-cooler, island, stool, tv-unit, coffee-table, sofa (tan, tint accent), plant, office-chair (tint accent2).

## 8. Theme (not NEW: "theme.ts: engineering")
wall #33475e, floorWork #8a6844, floorBreak #7d5f3e, corridor #6e5436, rug #2e4257, rugBorder #c98a3d, accent #e0a458, accent2 #7fb3c8.

## 9. Doubts
- Glass: the plan has only the east-side panels at x 5.23 (door gap y 11.34-12.56); the iso board also appears to show a glass panel along the north side of the server room (y about 9.66, x 1.0-5.2) above racks 18, 19. It is not on the plan, so I did not add it; add it (thin, 0.14, from x 1.0 to 5.23) if you want the room fully enclosed.
- Server-rack facing: the board shows LED faces on the south-facing side for all six racks. I set the north pair to face down and the west row to face right (toward the glass); the row of four is spaced 1.0 so either reads fine.
- Whiteboard is the thing the legend calls "stand-up (whiteboard and maker bench)"; round stand-up rug is under/south of it.
- Pendant y positions (3.40 / 6.40) are +-1 tile guesses from the iso projection.
- Desk numbering: the plan data tags give west column 1,2,3 then east column 4,5,6 (benches in y order), which I kept.
- Chair x tile: west chair centres 2.78 / 7.78, east 5.22 / 10.22 (not on a tile boundary).
- Wall item positions are +-0.3 tile. The small framed board on the west wall at y 2.0-3.5 could be the same model as the sprint board.
