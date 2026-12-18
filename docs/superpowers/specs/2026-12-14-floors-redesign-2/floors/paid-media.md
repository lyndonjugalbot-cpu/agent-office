# Paid Media (floor 8, "A broadcast control room") - labels

Sources: `../08-paid-media.png`, `../maps/map-Paid-Media.png`, `../clusters.json["Paid Media"]` (45 clusters, ids 0-44), `the plan data["Paid Media"]`.
Iso positions read with a rough projection (screen x = 417 + 23(x-y), screen y = 125 + 11.5(x+y) - 29z on the 1000 px wide board view): "approx".

## 1. Desks

Three console rows of four, every seat faces the north wall of screens. Each desk cluster = cream console + office-chair on the south band (0.52 beyond the desk edge) + two screens (plan shows two 0.72-wide screen strips per desk). Chair seats are red (accent2). Seat point = chair centre (desk bottom edge + 0.22).

| # | desk area (x, y, w, h) | facing | chair tile | seat point | model | screens | cluster |
|---|---|---|---|---|---|---|---|
| 1 | 2.64, 3.34, 1.92, 0.92 | up | 3, 4 | 3.60, 4.48 | console-desk (NEW) | 2 | 6 |
| 2 | 4.64, 3.34, 1.92, 0.92 | up | 5, 4 | 5.60, 4.48 | console-desk | 2 | 7 |
| 3 | 6.64, 3.34, 1.92, 0.92 | up | 7, 4 | 7.60, 4.48 | console-desk | 2 | 8 |
| 4 | 8.64, 3.34, 1.92, 0.92 | up | 9, 4 | 9.60, 4.48 | console-desk | 2 | 9 |
| 5 | 2.64, 6.14, 1.92, 0.92 | up | 3, 7 | 3.60, 7.28 | console-desk | 2 | 17 |
| 6 | 4.64, 6.14, 1.92, 0.92 | up | 5, 7 | 5.60, 7.28 | console-desk | 2 | 18 |
| 7 | 6.64, 6.14, 1.92, 0.92 | up | 7, 7 | 7.60, 7.28 | console-desk | 2 | 19 |
| 8 | 8.64, 6.14, 1.92, 0.92 | up | 9, 7 | 9.60, 7.28 | console-desk | 2 | 20 |
| 9 | 2.64, 8.94, 1.92, 0.92 | up | 3, 10 | 3.60, 10.08 | console-desk | 2 | 27 |
| 10 | 4.64, 8.94, 1.92, 0.92 | up | 5, 10 | 5.60, 10.08 | console-desk | 2 | 28 |
| 11 | 6.64, 8.94, 1.92, 0.92 | up | 7, 10 | 7.60, 10.08 | console-desk | 2 | 29 |
| 12 | 8.64, 8.94, 1.92, 0.92 | up | 9, 10 | 9.60, 10.08 | console-desk | 2 | 30 |

Desk numbers run left to right, rows north to south. Screens (plan): two panels 0.24 wide stand at about x+0.44 and x+1.24 of each desk, strips 0.72 wide, near the desk's north edge, so the pair is visible from the chair. Amber light strip along the desk's south (front) edge (thin 0.02 rect at desk y + 0.91). Chair cluster: seat 0.46 square (desk 1: 3.37, 4.25, 0.46, 0.46), backrest strip 0.42 x 0.07 below it.

## 2. Pieces

Desk clusters covered by section 1: 6, 7, 8, 9 | 17, 18, 19, 20 | 27, 28, 29, 30 (console + office-chair, chair blocks `chair`, tint `accent2`).

| cluster | kind | area (x, y, w, h) | facing | blocks | tint | legend | note |
|---|---|---|---|---|---|---|---|
| 0 | fridge | 13.60, 1.08, 0.80, 0.81 | down | furniture | - | - | grey fridge on north wall |
| 1 | vending-fridge (NEW) | 14.58, 1.08, 0.84, 0.77 | down | furniture | - | - | dark brown cabinet with amber-lit glass front (drinks / coffee) |
| 2 | water-cooler | 15.85, 1.22, 0.50, 0.53 | down | furniture | - | - | |
| 3 | stool | 19.50, 1.55, 0.40, 0.40 | down | chair | - | 4 | presenter's red stool inside the booth, against north wall |
| 4 | broadcast-desk (NEW) | 18.70, 2.30, 2.00, 0.70 | down | furniture | - | 4 | dark counter with mic on top, inside the booth |
| 5 | console-end (NEW) | 2.20, 3.35, 0.40, 0.92 | right | furniture | - | 2 | left end cap of row 1 |
| 10 | console-end | 10.60, 3.35, 0.40, 0.92 | left | furniture | - | 2 | right end cap of row 1 |
| 16 | console-end | 2.20, 6.15, 0.40, 0.92 | right | furniture | - | 2 | row 2 left |
| 21 | console-end | 10.60, 6.15, 0.40, 0.92 | left | furniture | - | 2 | row 2 right |
| 26 | console-end | 2.20, 8.95, 0.40, 0.92 | right | furniture | - | 2 | row 3 left |
| 31 | console-end | 10.60, 8.95, 0.40, 0.92 | left | furniture | - | 2 | row 3 right |
| 11 | light-box (NEW) | 14.03, 4.40, 0.23, 1.20 | right | furniture | - | 5 | street-size ad box, orange face with colour blocks |
| 22 | light-box | 14.03, 6.20, 0.23, 1.20 | right | furniture | - | 5 | second ad box |
| 12 | plant | 20.26, 4.96, 0.48, 0.48 | down | furniture | - | 4 | beside the booth |
| 13 | office-chair | 16.37, 4.97, 0.46, 0.53 | down | chair | accent2 | 6 | pacing table, north side, red |
| 14 | office-chair | 18.37, 4.97, 0.46, 0.53 | down | chair | accent2 | 6 | |
| 23 | office-chair | 16.37, 7.10, 0.46, 0.53 | up | chair | accent2 | 6 | south side |
| 24 | office-chair | 18.37, 7.10, 0.46, 0.53 | up | chair | accent2 | 6 | |
| 15 | team-table | 15.90, 5.70, 3.40, 1.20 | down | furniture | - | 6 | wooden pacing table with a laptop and colour tiles |
| 25 | tv-unit | 16.20, 8.66, 3.00, 0.56 | down | furniture | - | 7 | wood unit with big TV (creative on screen) |
| 32 | armchair | 15.00, 10.10, 1.00, 1.10 | right | chair | accent2 | 7 | red |
| 33 | coffee-table | 16.90, 10.30, 1.60, 0.80 | up | furniture | - | 7 | |
| 34 | ottoman | 19.50, 10.30, 0.75, 0.75 | left | furniture | accent2 | 7 | red |
| 35 | sofa | 16.20, 12.00, 3.00, 1.00 | up | chair | - | 7 | amber sofa facing the TV |
| 39 | floor-lamp base | 19.99, 12.39, 0.42, 0.42 | - | furniture | - | 7 | lamp is a light (section 4) |
| 36 | standing-table | 3.60, 12.10, 6.00, 0.70 | down | furniture | - | 3 | supervisors' rail: long dark counter with one cyan screen, stools on south side. Existing kind stretched to 6 wide (or new `supervisor-rail`) |
| 40 | stool | 4.40, 13.05, 0.40, 0.40 | up | chair | - | 3 | |
| 41 | stool | 6.40, 13.05, 0.40, 0.40 | up | chair | - | 3 | |
| 42 | stool | 8.40, 13.05, 0.40, 0.40 | up | chair | - | 3 | |
| 37 | plant | 1.26, 12.36, 0.48, 0.48 | down | furniture | - | - | left corner |
| 38 | plant | 12.16, 12.36, 0.48, 0.48 | down | furniture | - | - | |
| 43 | plant | 13.46, 13.26, 0.48, 0.48 | down | furniture | - | - | |
| 44 | plant | 20.21, 13.36, 0.48, 0.48 | down | furniture | - | 7 | |
| glass | glass-wall (NEW) | 18.16, 4.23, 1.28, 0.14 | down | furniture | - | 4 | cyan rect in plan: front glass of the on-air booth. Board also shows a glass side wall along x about 18.2 (y 1-4.3) and a second glass leaf at the front right (approx, not on plan) |

## 3. Wall

North wall x, west wall y. Heights approx (wall 2.5).

| kind | side | from | to | bottom | top | note |
|---|---|---|---|---|---|---|
| screen (NEW) | north | 1.20 | 3.40 | 0.45 | 2.20 | wall of screens column 1: two stacked dashboards (top line chart, bottom bars) |
| screen | north | 3.60 | 5.60 | 0.45 | 2.20 | column 2 (two stacked: green/pink bars, line chart) |
| screen | north | 5.80 | 8.10 | 0.45 | 2.20 | column 3 (colour-tile heat map above, chart below) |
| screen | north | 8.30 | 10.40 | 0.45 | 2.20 | column 4 (bar chart, scatter) |
| screen | north | 10.60 | 12.80 | 0.45 | 2.20 | column 5 (line chart, small bars). Together 5 columns x 2 rows = ten dashboards (board: "ten live dashboards across the north wall") |
| foam-panel (NEW) | north | 18.80 | 21.00 | 0.45 | 1.90 | dark grid of acoustic foam tiles behind the booth |
| on-air-sign (NEW) | north | 19.00 | 19.90 | 1.40 | 1.70 | red glowing "on air" bar on the foam panel, with soft red halo |
| screen | west | 2.10 | 5.40 | 0.90 | 2.10 | wide dashboard (multi-colour blocks) near back corner |
| clock | west | 6.30 | 6.90 | 1.40 | 2.00 | round clock (approx) |
| screen | west | 7.90 | 11.20 | 0.90 | 2.10 | bar-chart dashboard (rainbow bars) |

Gold rail along the wall base is shared trim, not listed.

## 4. Lights

- pendant: 17.60, 6.30 (over the pacing table, approx)
- floor-lamp: 20.20, 12.60 (cluster 39)
- on-air-sign: red point light, 19.40, 1.10 (north wall)
- Console desks: amber edge strip on each desk's front edge (part of the console-desk model, no separate light).

## 5. Rugs and zones

Rugs (dashed `#e8c39a`, rect with rx 0.15): 
- rect 1.90, 3.00, 9.40, 2.40 (console row 1)
- rect 1.90, 5.80, 9.40, 2.40 (row 2)
- rect 1.90, 8.60, 9.40, 2.40 (row 3)
- rect 14.90, 8.40, 5.85, 5.20 (review lounge)

Zones (white 7 %): rect 13.30, 1.00, 7.70, 13.00 (break side); rect 18.20, 1.00, 2.80, 3.30 (on-air booth).
Lift: 17.00, 0.50, 1.00, 0.50.

## 6. Wander spots

| id | kind | at | facing | sit | seat |
|---|---|---|---|---|---|
| water | water | 16, 2 | up | false | - |
| coffee | coffee | 15, 2 | up | false | - |
| wall-of-screens | screens (new) | 6, 2 | up | false | - |
| supervisor-rail | rail (new) | 6, 11 | down | false | - |
| rail-stool | lounge | 6, 13 | up | true | 6.60, 13.25 |
| on-air | booth (new) | 19, 1 | down | true | 19.70, 1.75 |
| on-air-guest | booth (new) | 20, 3 | up | false | - |
| light-boxes | lightbox (new) | 15, 4 | left | false | - |
| pacing-table | lounge | 16, 5 | down | true | 16.60, 5.25 |
| pacing-table-south | lounge | 16, 7 | up | true | 16.60, 7.40 |
| review-sofa | lounge | 17, 12 | up | true | 17.70, 12.50 |
| review-armchair | lounge | 15, 10 | right | true | 15.50, 10.65 |
| tv | tv | 17, 9 | up | false | - |

Coffee (vending-fridge) and water are 2.5-3 tiles from the lift door.

## 7. New models

| kind | look | size w x d x h | colour |
|---|---|---|---|
| console-desk | long low dark-steel control console (navy/black body), flat top, two cyan monitors side by side, thin amber light strip on the front edge | 1.92 x 0.92 x 0.80 | body fixed dark; amber strip = `accent` |
| console-end | dark end panel closing a row of consoles, amber edge | 0.40 x 0.92 x 0.80 | fixed dark + `accent` edge |
| screen (wall kind) | flat black-bezel dashboard display; content graphics: line charts, bar charts, heat-map tiles in amber/pink/blue/green | 2.2 x 0.1 x 0.85 each (two stacked per column) | bezel fixed; content `accent`/`accent2` + chart colours |
| foam-panel (wall kind) | dark acoustic foam grid (square tiles in two greys) | 2.2 x 0.1 x 1.45 | fixed dark grey |
| on-air-sign (wall kind) | red glowing bar with halo | 0.9 x 0.1 x 0.3 | `accent2` red, emissive |
| glass-wall | clear glass panel with thin amber frame/rail and grey top rail | 1.28 x 0.14 x 2.0 (booth side wall approx 3.3 long) | glass fixed, frame `accent` |
| broadcast-desk | dark counter, small mic and desk lamp on top | 2.00 x 0.70 x 0.95 | fixed dark |
| vending-fridge | tall dark-brown cabinet with amber backlit glass door | 0.84 x 0.77 x 1.7 | fixed; glow `accent` |
| light-box | tall freestanding street-size ad panel, thin, orange-yellow face with colour blocks (blue/pink/green), dark frame | 1.20 x 0.23 x 1.9 | face `accent` + `accent2` blocks, frame fixed |
| supervisor-rail (optional) | existing standing-table stretched, dark top, one cyan monitor | 6.0 x 0.7 x 1.05 | fixed dark |

## 8. Theme (NEW per board: "THEME - PAIDMEDIA - NEW")

| wall | floorWork | floorBreak | corridor | rug | rugBorder | accent | accent2 |
|---|---|---|---|---|---|---|---|
| #30343f | #6b5a48 | #5f4f3f | #514335 | #23262f | #f5b63a | #f5b63a | #e5533d |

## 9. Doubts

- Booth glass: plan has only the front pane (18.16-19.44 at y 4.23). The iso also shows a west glass wall and a glass door leaf; I list them as approx, not from the plan.
- Light-box orientation: thin in x, so the ad faces east (`right`); it is likely printed on both faces.
- Console end caps (0.4 x 0.92) are not distinct in the iso; I treated them as end panels of the rows.
- Wall of screens: ten panels read as 5 columns x 2 rows from the board; column edges approx. West wall dashboards are extra to the ten.
- Supervisors' rail uses stools on its south side; stool agents face the rail (`up`).
