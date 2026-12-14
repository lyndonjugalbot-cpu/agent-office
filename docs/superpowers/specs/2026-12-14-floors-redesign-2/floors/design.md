# Design (floor 2, "An art studio")

Sources: ../maps/map-Design.png, ../02-design.png, the plan data, ../clusters.json. Cluster ids = numbers on the map. Iso readings are "approx".

## 1. Desks
Three pods of four: pod 1 (desks 1-4, tables = clusters 8 and 9), pod 2 (desks 5-8, clusters 10 and 11), pod 3 (desks 9-12, clusters 24 and 25). Each table = a north desk and a south desk facing each other across a 0.08 gap with a low brown divider panel on the seam; a chair on each outer side.

Chair tile rule: the integer tile just outside the desk on the chair side (north: floor(desk.y)-1, south: ceil(desk.bottom)). Chair centre x is exactly on a tile boundary (3.00, 5.00, 9.00, 11.00); I took floor(centre) (the tile to the east). Seat point = chair centre.

| # | desk area (x,y,w,h) | facing | chair tile | seat | model | screens |
|---|---|---|---|---|---|---|
| 1 | 2.04, 3.04, 1.92, 0.92 | down | 3,2 | 3.00, 2.78 | desk (existing) | 1 |
| 2 | 4.04, 3.04, 1.92, 0.92 | down | 5,2 | 5.00, 2.78 | desk | 1 |
| 3 | 2.04, 4.04, 1.92, 0.92 | up | 3,5 | 3.00, 5.22 | desk | 1 |
| 4 | 4.04, 4.04, 1.92, 0.92 | up | 5,5 | 5.00, 5.22 | desk | 1 |
| 5 | 8.04, 3.04, 1.92, 0.92 | down | 9,2 | 9.00, 2.78 | desk | 1 |
| 6 | 10.04, 3.04, 1.92, 0.92 | down | 11,2 | 11.00, 2.78 | desk | 1 |
| 7 | 8.04, 4.04, 1.92, 0.92 | up | 9,5 | 9.00, 5.22 | desk | 1 |
| 8 | 10.04, 4.04, 1.92, 0.92 | up | 11,5 | 11.00, 5.22 | desk | 1 |
| 9 | 2.04, 9.04, 1.92, 0.92 | down | 3,8 | 3.00, 8.78 | desk | 1 |
| 10 | 4.04, 9.04, 1.92, 0.92 | down | 5,8 | 5.00, 8.78 | desk | 1 |
| 11 | 2.04, 10.04, 1.92, 0.92 | up | 3,11 | 3.00, 11.22 | desk | 1 |
| 12 | 4.04, 10.04, 1.92, 0.92 | up | 5,11 | 5.00, 11.22 | desk | 1 |

Board: warm wood desks, one flat monitor per desk (cyan lit or dark), keyboard, papers, small brass desk lamp with cream shade on some tables (about one per table, approx), tiny plant on some. Chairs are teal mesh-back office chairs (`office-chair`, tint accent2, blocks 'chair'). The low dark-brown divider panel between the two rows of each table is a NEW attachment `desk-divider` (~1.92 x 0.08 x 0.45), draw it with the desk model.

## 2. Pieces
| cluster | kind | area (x,y,w,h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 8 | desk pair + 2 chairs (pod 1, left table: desks 1,3) | 2.04, 2.52, 1.92, 2.96 | n/a | furniture; chairs 'chair' | chairs accent2 | 1 | 24 boxes |
| 9 | desk pair + 2 chairs (pod 1, right: desks 2,4) | 4.04, 2.52, 1.92, 2.96 | n/a | same | | 1 | |
| 10 | desk pair (pod 2 left: desks 5,7) | 8.04, 2.52, 1.92, 2.96 | n/a | same | | 1 | |
| 11 | desk pair (pod 2 right: desks 6,8) | 10.04, 2.52, 1.92, 2.96 | n/a | same | | 1 | |
| 24 | desk pair (pod 3 left: desks 9,11) | 2.04, 8.52, 1.92, 2.96 | n/a | same | | 1 | |
| 25 | desk pair (pod 3 right: desks 10,12) | 4.04, 8.52, 1.92, 2.96 | n/a | same | | 1 | cluster 25 is the second 1.92-wide table beside 24 (x 4.04) |
| 0 | fridge | 15.1, 1.08, 0.8, 0.81 | down | furniture | | | stainless double door, ~1.7 high |
| 1 | low-shelf (paper/book shelf next to the lift) | 16.0, 1.12, 0.95, 0.44 | down | furniture | | | short wood shelf with coloured books, ~1.5 high (21 boxes) |
| 2 | plotter | 18.25, 1.15, 1.7, 0.64 | down | furniture | | 4 | NEW: wide-format printer on a grey stand with a paper sheet feeding out, a pink/green print on the tray; agent stands in front |
| 3 | paper-roll-rack | 20.15, 1.15, 0.7, 0.6 | down | furniture | | 4 | NEW: bin of paper rolls (teal and white tubes) beside the plotter |
| 4 | water-cooler | 14.25, 1.22, 0.5, 0.53 | down | furniture | | | left of the fridge, 4 tiles west of the lift |
| 5 | plant | 1.26, 1.26, 0.48, 0.48 | n/a | furniture | | | north-west corner |
| 6 | plant | 12.36, 1.26, 0.48, 0.48 | n/a | furniture | | | north wall, between pod 2 and the print bay |
| 7 | low-shelf (east of pod 2) | 12.5, 2.2, 0.5, 3.6 | right | furniture | | | wood shelf, books/boxes on both rows, ~1.0 high (46 boxes) |
| 12 | island (coffee island) | 15.2, 5.2, 3.0, 0.9 | down | furniture | accent2 | 5 | teal base, pale counter top, coffee machine (black), fruit bowl, a small plant; stools on the south face |
| 14 | stool | 15.6, 6.4, 0.4, 0.4 | n/a | chair | | 5 | |
| 15 | stool | 16.5, 6.4, 0.4, 0.4 | n/a | chair | | 5 | |
| 16 | stool | 17.4, 6.4, 0.4, 0.4 | n/a | chair | | 5 | cream seat, dark legs |
| 13 | armchair (window seat) | 1.12, 6.05, 1.0, 1.1 | right | furniture | | 7 | cream armchair with a teal cushion on a small round rug; sit-able |
| 17 | floor lamp base | 1.21, 7.29, 0.42, 0.42 | n/a | null | | 7 | -> section 4 |
| 18, 19 | easel top pegs | 8.67, 8.12 and 10.77, 8.12 (0.06 x 0.06) | down | n/a | | 2 | part of easels 21, 22 (the apex of each easel) |
| 21 | easel (west) | 8.28, 8.4, 0.84, 0.16 | down | furniture | | 2 | NEW: wooden A-frame easel with a canvas (yellow/pink shapes) facing south toward the table, ~1.6 high |
| 22 | easel (east) | 10.38, 8.4, 0.84, 0.16 | down | furniture | | 2 | NEW: canvas in blue/green/pink |
| 27 | cutting-table | 8.7, 9.75, 2.6, 1.2 | n/a | furniture | | 2 | NEW: big wood table with a green cutting mat, ruler, paper stack, yellow roll, cup (10 boxes), ~0.85 high |
| 29 | stool | 8.1, 10.15, 0.4, 0.4 | n/a | chair | | 2 | west end of the cutting table |
| 30 | stool | 11.5, 10.15, 0.4, 0.4 | n/a | chair | | 2 | east end |
| 33 | stool | 9.0, 11.2, 0.4, 0.4 | n/a | chair | | 2 | south side |
| 34 | stool | 9.8, 11.2, 0.4, 0.4 | n/a | chair | | 2 | |
| 35 | stool | 10.6, 11.2, 0.4, 0.4 | n/a | chair | | 2 | |
| 20 | low-shelf (south of crit corner) | 12.5, 8.2, 0.5, 3.6 | right | furniture | | | long wood shelf with books, papers on top (57 boxes), ~1.0 high |
| 23 | bookshelf (west wall) | 1.12, 8.5, 0.44, 2.2 | right | furniture | | | tall wood bookshelf, coloured books, ~2.0 high |
| 26 | tv-unit | 16.2, 8.56, 3.0, 0.56 | down | furniture | | 6 | low wood media unit with a big screen showing a sunset "showreel" on top |
| 28 | armchair | 15.0, 10.0, 1.0, 1.1 | right | furniture | accent2 | 6 | teal armchair with a box/cushion on it |
| 31 | coffee-table | 16.9, 10.2, 1.6, 0.8 | n/a | furniture | | 6 | wood, a red book and a bowl on top |
| 32 | ottoman | 19.5, 10.2, 0.75, 0.75 | n/a | furniture | accent2 | 6 | teal pouf |
| 36 | sofa | 16.2, 11.9, 3.0, 1.0 | up | furniture | | 6 | cream sofa facing the tv |
| 37 | floor lamp base | 19.99, 12.29, 0.42, 0.42 | n/a | null | | 6 | -> section 4 |
| 38 | plant | 1.26, 13.26, 0.48, 0.48 | n/a | furniture | | | |
| 39 | plant | 6.36, 13.26, 0.48, 0.48 | n/a | furniture | | | |
| 40 | plant | 13.46, 13.26, 0.48, 0.48 | n/a | furniture | | | |
| 41 | plant | 20.21, 13.26, 0.48, 0.48 | n/a | furniture | | | |

## 3. Wall
Approx, matched from iso screen x. Wall is 2.5 high.
| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| window | north | 1.60 | 4.60 | 0.90 | 2.10 | three panes, sunset |
| window | north | 5.50 | 8.50 | 0.90 | 2.10 | |
| window | north | 9.40 | 12.40 | 0.90 | 2.10 | |
| art | north | 14.30 | 15.20 | 1.00 | 1.80 | small framed picture (teal/yellow blocks) over the water cooler/fridge |
| swatch-wall (NEW) | north | 18.60 | 21.00 | 0.80 | 2.00 | grid of colour swatches (print bay), above the plotter |
| pin-board (NEW; or "art" re-skin) | west | 1.90 | 5.40 | 1.00 | 2.10 | big cork board covered in coloured sticky notes (mood boards) |
| clock | west | 6.10 | 6.60 | 1.55 | 2.00 | round clock between the pin-up wall and the window seat |
| art | west | 11.20 | 12.70 | 1.00 | 1.90 | framed abstract (red/blue/yellow blocks) |
Lift door is at 17-18 on the north wall.

## 4. Lights
| kind | x | y | note |
|---|---|---|---|
| floor-lamp | 1.42 | 7.50 | by the window-seat armchair (cluster 17) |
| floor-lamp | 20.20 | 12.50 | lounge, right of the sofa (cluster 37) |
| pendant | 10.00 | 10.35 | over the cutting table (approx) |
| pendant | 16.70 | 5.65 | over the coffee island (approx) |
Desk lamps: small brass/cream lamps on some pod tables (about one per table, approx; not exact).

## 5. Rugs and zones
Rugs (board draws a dark red-brown rug with a cream border):
| shape | area (x,y,w,h) | note |
|---|---|---|
| rect | 1.45, 1.85, 5.1, 4.3 | pod 1 |
| rect | 7.45, 1.85, 5.1, 4.3 | pod 2 |
| rect | 1.45, 7.85, 5.1, 4.3 | pod 3 |
| round | 7.65, 7.85, 4.7, 4.7 (cx 10, cy 10.2, r 2.35) | crit corner |
| round | 0.9, 5.6, 2.0, 2.0 (cx 1.9, cy 6.6, r 1.0) | window seat |
| rect | 14.9, 8.3, 5.85, 5.2 | lounge |
Zones (white opacity .07): rect 14.5, 1.0, 6.5, 13.0 and rect 13.0, 1.0, 1.5, 13.0 (east break area, floorBreak colour; the second is the strip beside it).

## 6. Wander spots
| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| coffee | coffee | 17,4 | down | false | null |
| water | water | 14,2 | up | false | null |
| print-bay | print (NEW) | 19,2 | up | false | null |
| crit-corner | crit (NEW) | 9,12 | up | false | null |
| pin-up | pinup (NEW) | 1,3 | left | false | null |
| window-seat | window | 3,6 | right | true | 1.62, 6.60 (armchair 13, faces east) |
| lounge | lounge | 17,13 | up | true | 17.70, 12.40 (sofa 36) |
Coffee island is ~6 tiles from the lift; the coffee machine is on the north half of the island so an agent standing north of it (17,4) reaches it. Water cooler is 3 tiles west of the lift.

## 7. New models
| kind | look | size (w x d x h) | colour |
|---|---|---|---|
| plotter | white/grey wide-format printer on a stand, paper tongue out, pink-green print | 1.7 x 0.64 x 1.0 | steel/white fixed, print is accent |
| paper-roll-rack | open bin with upright paper rolls, teal and white tubes | 0.7 x 0.6 x 0.9 | teal = accent2, white fixed |
| easel | wooden A-frame with a canvas | 0.84 x 0.16 x 1.6 (canvas is flat painting facing south) | wood fixed, canvas colours fixed |
| cutting-table | wood table with a green self-healing mat, ruler, paper | 2.6 x 1.2 x 0.85 | mat = accent2 |
| desk-divider | dark brown low panel on the table seam | 1.92 x 0.08 x 0.45 | wood fixed |
| swatch-wall (wall) | grid of coloured squares in a frame | 2.4 x 0.08 x 1.2 | fixed (many colours) |
| pin-board (wall) | cork board with coloured sticky notes | 3.5 x 0.08 x 1.1 | fixed |

## 8. Theme (not NEW: "theme.ts: design")
wall #b45a41, floorWork #a97a50, floorBreak #9c6f47, corridor #8a623d, rug #7a3b2e, rugBorder #e8c39a, accent #e8c39a, accent2 #2f6f6a.

## 9. Doubts
- Cluster 25 reads as the table at x 4.04 beside 24; cluster 24 matches desks 9 and 11, cluster 25 desks 10 and 12.
- Chair x lands exactly on a tile boundary (3.00 etc.); chose floor() (3, 5, 9, 11). 2, 4, 8, 10 are equally valid.
- Easel peaks (18, 19) are 0.06-wide clusters; treated as part of the easels.
- Pendant positions and desk-lamp count are inferred from the iso board (+-0.7 tile).
- Window-seat is not a window; it is a chair against the west wall.
- Wall positions are +-0.3 tile.
