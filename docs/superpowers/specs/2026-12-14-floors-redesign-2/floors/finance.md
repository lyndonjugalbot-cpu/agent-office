# Finance (floor 4, "a trading floor")

Source: ../04-finance.png, ../maps/map-Finance.png, the plan data, ../clusters.json. Cluster ids = numbers on the map (= ../clusters.json index).
Convention used for seats: a seated agent's `seat` is the centre of the chair part of the desk cluster (desk cluster = desk rect + a ~0.5 tile chair strip on the side opposite the facing). Chair tile = integer tile that contains that chair centre (the other side of the strip is under the desk).

## 1. Desks
Ring of twelve: 1-4 north row, 5-7 east column, 8-9 south row (two desks, 8 east, 9 west), 10-12 west column. Seated agents look OUT at the desk (screens stand on the outer edge, chairs on the inside of the ring); the board's "facing in" means the desks face the ring centre/bull. Cream rects are exact.

| # | desk area (x,y,w,h) | facing | chair tile | seat | model | screens |
|---|---|---|---|---|---|---|
| 1 | 3.24, 3.04, 1.92, 0.92 | up | 4,4 | 4.20, 4.22 | trading-desk (NEW) | 2 |
| 2 | 5.24, 3.04, 1.92, 0.92 | up | 6,4 | 6.20, 4.22 | trading-desk | 2 |
| 3 | 7.24, 3.04, 1.92, 0.92 | up | 8,4 | 8.20, 4.22 | trading-desk | 2 |
| 4 | 9.24, 3.04, 1.92, 0.92 | up | 10,4 | 10.20, 4.22 | trading-desk | 2 |
| 5 | 11.24, 4.54, 0.92, 1.92 | right | 10,5 | 10.98, 5.50 | trading-desk | 2 |
| 6 | 11.24, 6.54, 0.92, 1.92 | right | 10,7 | 10.98, 7.50 | trading-desk | 2 |
| 7 | 11.24, 8.54, 0.92, 1.92 | right | 10,9 | 10.98, 9.50 | trading-desk | 2 |
| 8 | 9.24, 10.54, 1.92, 0.92 | down | 10,10 | 10.20, 10.28 | trading-desk | 2 |
| 9 | 3.24, 10.54, 1.92, 0.92 | down | 4,10 | 4.20, 10.28 | trading-desk | 2 |
| 10 | 2.24, 8.54, 0.92, 1.92 | left | 3,9 | 3.42, 9.50 | trading-desk | 2 |
| 11 | 2.24, 6.54, 0.92, 1.92 | left | 3,7 | 3.42, 7.50 | trading-desk | 2 |
| 12 | 2.24, 4.54, 0.92, 1.92 | left | 3,5 | 3.42, 5.50 | trading-desk | 2 |

Desk look (board): dark walnut desk, keyboard, mug/papers, small potted plant on a few; a tiered "stacked screens" array on the outer edge (drawn as 3 panes in front + 2 behind, about 5 panes; counted here as 2 tiers). Cyan-lit on the north row, dark/back-turned on the others in the picture (cosmetic). Seat chair: brown leather office chair on a round base (office-chair).

## 2. Pieces
| cluster(s) | kind | area (x,y,w,h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 0 | coffee-bar | 18.25, 1.12, 2.5, 0.90 | down | furniture | - | - | white espresso counter on the north wall right of the lift; black machine, fruit bowl, plant on top. "espresso bar" |
| 1 | water-cooler | 16.00, 1.22, 0.50, 0.53 | down | furniture | - | - | white cooler with blue bottle, beside the lift, in front of the vault |
| 2 | plant | 1.26, 1.26, 0.48, 0.48 | down | furniture | - | - | big floor plant in the back (NW) corner |
| 3 | stool | 18.70, 2.40, 0.40, 0.40 | up | chair | - | - | brass bar stool at the espresso bar |
| 4 | stool | 19.70, 2.40, 0.40, 0.40 | up | chair | - | - | brass bar stool |
| 5, 6, 32, 33 | desk (ring corner return) | 5: 2.20, 3.00, 1.00, 1.50; 6: 11.20, 3.00, 1.00, 1.50; 32: 2.20, 10.50, 1.00, 1.00; 33: 11.20, 10.50, 1.00, 1.00 | - | furniture | - | 1 | corner pieces that close the ring; same dark walnut top with monitors, no seat (approx: could be one mitred corner desk each) |
| 7, 8, 9, 10 | (desk row, north) | 3.24..11.16, 3.05, 1.92 each, 1.43 | up | - | - | 1 | desks 1-4 with their chairs |
| 12, 20, 24 | (desk column, west) | 2.25, 4.54/6.54/8.54, 1.43, 1.92 | left | - | - | 1 | desks 12, 11, 10 with chairs |
| 13, 21, 25 | (desk column, east) | 10.72, 4.54/6.54/8.54, 1.43, 1.92 | right | - | - | 1 | desks 5, 6, 7 with chairs |
| 29, 30 | (desk row, south) | 29: 3.24, 10.02, 1.92, 1.43; 30: 9.24, 10.02, 1.92, 1.43 | down | - | - | 1 | desks 9 and 8 with chairs |
| 11, 16, 18 | side-cabinet | 11: 20.05, 3.78, 0.78, 0.84; 16: 20.05, 4.78, 0.78, 0.84; 18: 20.05, 5.78, 0.78, 0.84 | left | furniture | - | - | three grey filing lockers along the east wall, stepped heights (approx 1.3 / 1.1 / 0.9, tallest at the north end) |
| 14 | armchair | 14.90, 4.70, 1.00, 1.10 | right | chair | - | 5 | brown leather club chair facing the table |
| 15 | armchair | 17.30, 4.70, 1.00, 1.10 | left | chair | - | 5 | its pair, facing west |
| 17 | coffee-table | 16.10, 4.85, 1.00, 0.80 | up | furniture | - | 5 | wood low table with books/box and a small ornament |
| 19 | floor lamp base (see Lights) | 15.09, 6.19, 0.42, 0.42 | - | null | - | 5 | lamp between armchair 14 and the cabinet; brass, warm glow |
| 22 | brass-bull (NEW) | 6.50, 6.88, 1.40, 0.84 | down | furniture | - | 2 | white stone plinth with a brass bull on top, centre of the ring and of the round rug |
| 23 | plant | 20.26, 7.16, 0.48, 0.48 | down | furniture | - | - | plant by the boardroom's NE corner |
| 26, 27, 28 | office-chair | 16.27/17.57/18.87, 9.37, 0.46, 0.53 | down | chair | - | 6 | north side of the boardroom table, face south |
| 34, 35, 36 | office-chair | 16.27/17.57/18.87, 11.60, 0.46, 0.53 | up | chair | - | 6 | south side, face north |
| 31 | team-table | 15.90, 10.10, 3.80, 1.30 | up | furniture | - | 6 | long wood boardroom table, laptop, papers, coloured folders |
| 39 | credenza | 16.20, 13.15, 3.20, 0.50 | up | furniture | - | 6 | long low wood sideboard along the south wall of the boardroom (reads as a bench in the iso view; it is shown as a thick, seat-height wood block, approx 0.55 high) |
| 37 | plant | 5.56, 12.66, 0.48, 0.48 | down | furniture | - | - | big plant, SW |
| 38 | plant | 8.36, 12.66, 0.48, 0.48 | down | furniture | - | - | big plant, SW |
| 40 | plant | 13.36, 13.16, 0.48, 0.48 | down | furniture | - | - | big plant beside the boardroom glass |
| (no cluster) | glass-wall (NEW) | north: 14.46, 8.13, 6.58, 0.14; west A: 14.43, 8.16, 0.14, 2.08; west B: 14.43, 11.56, 0.14, 2.48 | - | furniture | - | 6 | boardroom glass, cyan on the map. West wall has a 1.32-wide door gap at y 10.24-11.56. Frame brass/steel, height ~2.0 (approx). Taken from the plan data, not clusters |

## 3. Wall
Positions read from the iso board by matching to floor pieces (x along the north wall = 17.5 + (screen px - lift px)/22.8 on the 1000px-wide board). All "approx".

| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| ticker-tape (NEW) | north | 1.0 | 17.0 | 2.05 | 2.35 | LED tape just under the wall top, red/green/amber dashes, runs the wall up to the lift |
| ticker-tape | north | 18.0 | 21.0 | 2.05 | 2.35 | short stretch right of the lift |
| ticker-tape | west | 1.0 | 14.0 | 2.05 | 2.35 | same tape on the west wall |
| window | north | 1.3 | 4.0 | 0.8 | 2.0 | sunset glow; approx; over desk 1-2 area |
| chart-screen (NEW) | north | 4.7 | 8.7 | 0.6 | 1.9 | dark panel, red/green candlestick strip |
| window | north | 9.5 | 12.8 | 0.8 | 2.0 | sunset glow; over desks 4-5 end of the ring |
| vault-door (NEW) | north | 13.6 | 15.6 | 0.3 | 2.2 | round steel vault door, brass ring and spoked wheel; "on the lift wall" |
| clock | west | 3.0 | 3.6 | 1.55 | 2.05 | four brass-ringed world clocks, centres approx y = 3.3, 4.6, 6.0, 7.4 (each 0.5 across, 1.4 apart); listed as 4 separate clocks |
| chart-screen | west | 9.5 | 13.3 | 0.6 | 1.9 | dark panel, gold + green line chart; at the south end of the west wall |

## 4. Lights
- pendant: 17.80, 10.75 (brass dome shade over the boardroom table, dim warm)
- floor-lamp: 15.30, 6.40 (cluster 19, beside the club chairs; tall brass, warm glow)
- floor-lamp (approx): 3.60, 4.55 - a brass lamp with a round base glowing next to desk 1/12 end of the ring. It has no cluster (not in the plan), so treat as optional; position from the iso reading is rough (+-1 tile)
- spotlight: warm glow pool around the bull (decor only; not a light object needed)
- desk lamps: none (small mugs/plants only)

## 5. Rugs and zones
Rugs (the plan data, stroke #e8c39a):
- rect 1.70, 2.50, 11.00 x 9.50: the ring rug (navy field, gold border)
- round, centre 7.20, 7.30, radius 1.90: area 5.30, 5.40, 3.80 x 3.80: under the bull (darker/spot-lit)
- rect 14.50, 3.70, 4.20 x 3.20: club chairs
- rect 15.00, 8.70, 5.75 x 5.00: boardroom
Zones (fill #ffffff, low opacity): 13.40, 1.00, 7.60 x 13.00 (the lift/break side of the floor).

## 6. Wander spots
`at` = the free tile to walk to; for sit spots `seat` is the sitting point.

| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| coffee | coffee | 17,2 | right | no | - |
| water | water | 16,2 | up | no | - |
| espresso-stool-1 | coffee (sit) | 18,3 | up | yes | 18.90, 2.60 |
| espresso-stool-2 | coffee (sit) | 19,3 | up | yes | 19.90, 2.60 |
| vault | vault (new kind) | 14,2 | up | no | - |
| bull | bull (new kind) | 7,8 | up | no | - |
| club-chair-1 | lounge | 14,5 | right | yes | 15.40, 5.25 |
| club-chair-2 | lounge | 19,5 | left | yes | 17.80, 5.25 |
| boardroom-1 | boardroom (new kind) | 17,12 | up | yes | 17.80, 11.87 |

Notes: the department sheet lists wander spots "the bull, vault, boardroom, espresso bar, club chairs". Coffee (17,2) and water (16,2) are 1-2 tiles from the lift door. The north-side boardroom chairs (26-28) have no free approach tile (glass wall at y 8.13), so only one boardroom spot is given on the south side; add more on chairs 34/36 (approach (16,12), (18,12), seats 16.50/18.10, 11.87) if wanted.

## 7. New models
| kind | look | size (w x d x h) | colour |
|---|---|---|---|
| trading-desk | dark walnut desk (#3c2a1e-ish), keyboard, mug, papers; stacked monitor array (a 3-wide front tier plus a 2-wide back tier) on the outer edge; lower pedestal in dim blue-grey on the chair side | 1.92 x 0.92 x 0.75 (screens to 1.5) (rotated for the E/W columns) | desk fixed walnut; screen glow fixed cyan; no accent |
| brass-bull | white/pale grey stone plinth with a brass (gold) bull standing on it, spot-lit; horns pale | 1.40 x 0.84 x 0.35 plinth + bull ~0.9 x 0.45 x 0.55 | plinth fixed stone; bull follows `accent` (#b08d3e) |
| glass-wall | clear pane, very pale cyan tint, thin brass/steel frame and mullions every ~1.2 | length per plan x 0.14 x 2.0 | fixed glass |
| ticker-tape (wall) | black strip with scrolling dashes in red, green and amber, subtle glow | length x 0.30 high | fixed LED colours |
| chart-screen (wall) | dark navy screen, thin bezel; candlestick chart (red/green) or gold-and-green line chart | 3-4 wide x 1.3 high | fixed screen glow |
| vault-door (wall) | round steel disc, brass rim, spoked wheel handle, rivets, in a dark frame | ~1.9 diameter, 0.15 deep | steel fixed; wheel/rim follows `accent` |

Existing kinds reused here: coffee-bar, water-cooler, plant, stool, side-cabinet, armchair, coffee-table, team-table, office-chair, credenza, desk, clock, window.

## 8. Theme (not NEW; board title is "THEME - FINANCE", sheet says theme.ts: finance)
- wall #26344a
- floorWork #6e5436
- floorBreak #63492d
- corridor #554026
- rug #1d2939
- rugBorder #b08d3e
- accent #b08d3e
- accent2 #8aa5c4

## 9. Doubts
- Screen count: each desk shows about 5 panes; I wrote 2 (two tiers) since the brief allows 1 or 2. Please pick; "stacked" is the legend wording.
- Corner clusters 5, 6, 32, 33: I treat them as small corner returns of the ring desk with no seat; they could also be a plant or lamp each. The plan size (1 x 1.5 and 1 x 1, 4 boxes) fits a desk corner.
- Ring desks face outward (agent looks at the screens on the outer edge); the board text says "facing in". If the app wants the agent to look at the centre, flip the facings and chair sides, but then they would sit with their back to the screens, so I kept the geometry as drawn.
- The wall/ticker/window x ranges are +-0.5 tile; clocks may be 5 not 4 (the legend says "clocks"; I see four).
- The cabinets at 11/16/18 might be a fridge/snack stack; they look like grey lockers.
- The brass lamp near desk 1 has no cluster; listed as optional.
- Boardroom bench/credenza (39): drawn like a seat-high bench; I kept `credenza` as the existing kind.
