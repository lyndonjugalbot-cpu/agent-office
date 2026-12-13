# Office floors redesign 2: nine department floors

**Status:** draft for the owner's review · **Date:** 2026-12-14 · **Supersedes:** the shared department plan of
`2026-12-13-floors-redesign-design.md` for the nine departments below (its lobby, shell and quarter-turn rules stand).

The owner made a second set of boards in Claude Design and asked for the floors to be redesigned from them. The
boards are the authority: where this spec and a board disagree, the board wins, and where a board's caption and its
drawing disagree, the drawing wins. This spec fixes what the boards leave open.

## The boards

All 13 boards are committed beside this spec in `2026-12-14-floors-redesign-2/`:

| File | Board |
|---|---|
| `00-lobby.png` | G · Lobby (unchanged from redesign 1) |
| `01-academic.png` … `09-support.png` | One isometric board per department floor, with a numbered legend and its theme |
| `10-quarter-turns.png` | Any floor, four sides (Game Development as the example) |
| `11-nine-plans.png` | Top-down plans of all nine floors, with the six shared rules |
| `12-department-sheet.png` | One row per department: feels like, desks, signature pieces, wander spots, theme |

Exact data read from the boards' own drawings, also committed:

- `clusters.json`: every furniture footprint on the nine top-down plans, in tiles (`[x, y, w, h, boxes]`), indexed
  by the numbers on `maps/map-<Floor>.png`.
- `maps/map-<Floor>.png`: the top-down plans redrawn with those numbers, the twelve desks, rugs, glass and the lift.
- `floors/<division>.md`: one file per floor with its desks (area, facing, chair tile, seat), every piece (cluster,
  kind, area, facing, what it blocks), wall pieces, lights, rugs and zones, wander spots, the new models it needs,
  its theme, and the doubts met while reading it. **These nine files are part of this spec.** Desk areas, rugs,
  zones and cluster areas in them are exact; anything marked "approx" was read off the isometric board (about ±0.5
  tile) and is settled by the parity check below.

## What changes

1. **Each of the nine departments gets its own floor plan.** No two seat people the same way (board 11):

   | Division | Feels like | The twelve desks |
   |---|---|---|
   | `academic` | a college reading room | two long reading tables of six, a green lamp at each desk |
   | `design` | an art studio | three pods of four |
   | `engineering` | a dev lab | two long benches of six, two screens a seat |
   | `finance` | a trading floor | one ring of twelve around a brass bull |
   | `game-development` | a game room | battle stations along two walls, seven and five |
   | `healthcare` | a clinic | four consult bays, a four-seat nurses' station, a four-seat lab bench |
   | `marketing` | a campaign studio | three pinwheels of four around a planter |
   | `paid-media` | a broadcast control room | three console rows of four, all facing the wall of screens |
   | `support` | a call-centre help desk | twelve cubicles in four columns of three |

2. **A plan is chosen by the department's division slug, exactly.** `layoutBuilding` takes the plan registered
   for `department.division`; an overflow floor ("Design 2") uses its department's plan. Any other division (Product,
   Sales, Security, GIS, …) keeps today's shared department plan, unchanged.
3. **Themes are chosen by division slug first.** The nine divisions map to their board's theme exactly; only other
   divisions fall back to today's word matching. This fixes "Game Development" taking the Engineering theme and
   "Paid Media" taking Marketing's.
4. **Four new themes** (Academic, Game Development, Healthcare, Paid Media), with the board's eight swatches. The
   five existing themes (Design, Engineering, Finance, Marketing, Support) already match their boards exactly and
   stay as they are.
5. **About 60 new Blender models**, built by `art/blender/interior.py` like the current kit, listed per floor in the
   floor files (section 7) and merged below.

Unchanged: the lobby (board 00 is redesign 1's lobby), the building, the street, the lift door at tile (17, 0) on
every floor so the tower still stacks, twelve desks on every floor whether owned or not (a desk without an owner
stays with a dark screen), the floor's 22 × 15 shell, and redesign 1's quarter-turn rule (the two near walls drop to
a kerb and what hangs on them drops too; tall pieces live on the north and west walls).

## Floor data

The floor files are the per-floor spec. The model the code needs to carry them:

- **Stations face four ways.** `StationPlan.facing` becomes `'up' | 'down' | 'left' | 'right'` (the Finance ring,
  Support cubicles, Game Development's west run, the Engineering benches and the Marketing pinwheels need left and
  right). Sitting, the agent's drawn point and the click target follow the facing as they do today for up and down.
- **A station names its desk model and screen count.** Each floor file names the desk kind (`reading-desk`,
  `bench-desk`, `trading-desk`, `battle-desk`, `clinic-desk`, `lab-bench`, `console-desk`, or the existing `desk`)
  and screens per desk (1 or 2). A desk's screens light when its owner works, as today.
- **Chair tile and seat.** The chair tile is the integer walkable tile next to the desk on the chair's side (where
  the plan's chair straddles a tile edge, the tile outside the desk); the seat point is the chair's centre from the
  plan. Every chair tile must be reachable from the lift door.
- **Wander spots.** Every floor has at least five, from the board's legend and the department sheet. Spots at
  existing furniture keep their kinds (`coffee`, `water`, `window`, `tv`, `arcade`, `pinball`, `lounge`); every other
  spot is a new generic kind `stand` (or `sit`, when the agent sits there), with the spot's `id` naming the place
  (`gong`, `server-room`, `vr-pad:0`, …). Every spot tile must be walkable and reachable from the lift door.
- **New piece kinds** carry their own collision (`blocks`) as given per floor. Glass walls and clinic curtains block
  movement; rugs, VR pads and the photo sweep do not.
- **New wall kinds**: `blackboard`, `swatch-wall`, `pin-board`, `build-wall`, `sprint-board`, `screen` (any wall
  screen: dashboards, the video wall, the pitch screen, chart screens, queue boards), `ticker-tape`, `vault-door`,
  `first-aid-sign`, `wall-cabinet`, `backdrop`, `foam-panel`, `on-air-sign`; plus the existing `window`, `art`,
  `clock` and `neon`. They hang on the north and west walls only.

## New models

Shared across floors (build once): `glass-wall` (Engineering, Finance, Paid Media), `beanbag` (Engineering, Game
Development, Support), wall `screen` (Engineering, Finance, Marketing, Paid Media, Support), `office-chair` and the
existing kit pieces (sofa, armchair, tv-unit, coffee-bar, fridge, water-cooler, plants, lamps, bookshelf, arcade,
pinball).

Per floor (from the floor files, section 7):

- **Academic:** `reading-desk`, `banker-lamp`, `lectern`, `lecture-bench`, `globe`, `library-ladder`; wall
  `blackboard`.
- **Design:** `plotter`, `paper-roll-rack`, `easel`, `cutting-table`, `desk-divider`; wall `swatch-wall`, `pin-board`.
- **Engineering:** `bench-desk`, `server-rack`, `ping-pong-table`, `whiteboard`, `maker-bench`, `drinks-cooler`;
  wall `build-wall`, `sprint-board`.
- **Finance:** `trading-desk` (stacked screens), `brass-bull`; wall `ticker-tape`, `vault-door`.
- **Game Development:** `battle-desk`, `gaming-chair`, `foosball-table`, `vr-pad`; neon in the board's shapes
  (gamepad, star, heart, triangle, bolt).
- **Healthcare:** `clinic-desk`, `lab-bench`, `nurses-counter`, `partition-panel`, `exam-bed`, `curtain`,
  `iv-stand`, `sink-counter`, `pharmacy-shelf`, `filing-cabinet`, `waiting-bench`; wall `first-aid-sign`,
  `wall-cabinet`.
- **Marketing:** `stage`, `mic-stand`, `photo-sweep`, `softbox`, `camera-tripod`, `prop-stand`,
  `brainstorm-board`, `pouf`; wall `backdrop`.
- **Paid Media:** `console-desk`, `console-end`, `broadcast-desk`, `vending-fridge`, `light-box`; wall
  `foam-panel`, `on-air-sign`.
- **Support:** `cubicle-panel`, `status-light`, `quiet-booth`, `gong`, `help-bar`.

Rules for the models, as for redesign 1's kit:
- built by script in Blender, exported as compressed glb;
- each file under 120 KB;
- theme colours carried by the tinted material slots (`main`, `accent`, `accent2`, `rug`, `rug_border`) as each
  floor file says;
- fixed materials for steel, wood, glass and screen glow;
- no untinted `main` showing the kit's default purple.

## Themes

The four new themes, swatches exactly as printed on their boards (wall, floorWork, floorBreak, corridor, rug,
rugBorder, accent, accent2). Each also needs its four wall-art colours, which the boards don't list. They're taken
from each board's artwork:

| Theme | Swatches | Art |
|---|---|---|
| `academic` | `#2f4a3c #7a5a3a #6e5034 #5f442b #6a2a2a #c9a24a #c9a24a #7a2f2f` | `#c9a24a #7a2f2f #5b8db8 #e8c39a` |
| `gamedev` | `#2a1f4a #40395e #352f52 #2b2646 #1f1a38 #a855f7 #22d3ee #f0409a` | `#22d3ee #f0409a #a855f7 #facc15` |
| `healthcare` | `#bfd8d2 #d9dfe0 #c8d4d6 #a9c4c4 #3f8f8a #e6f2ef #2a9d8f #e76f6f` | `#2a9d8f #e76f6f #e9c46a #a8dadc` |
| `paidmedia` | `#30343f #6b5a48 #5f4f3f #514335 #23262f #f5b63a #f5b63a #e5533d` | `#f5b63a #e5533d #67e8f9 #a3e635` |

Division to theme: academic → `academic`, design → `design`, engineering → `engineering`, finance → `finance`,
game-development → `gamedev`, healthcare → `healthcare`, marketing → `marketing`, paid-media → `paidmedia`,
support → `support`.

## Rulings on the boards' open points

Each was raised in a floor file's "Doubts" section:

1. **Finance desks face out.** The caption says "facing in", but the drawing seats the traders inside the ring with
   their backs to the bull, facing screens on the ring's outer edge. The drawing wins. Each trading desk carries a
   two-tier stack of screens (screens = 2).
2. **Coffee and water near the lift.** Board 11's rule says every floor has both within a short walk of the lift. The
   Game Development water and the Healthcare staff room are drawn further away. The drawings win: the spots go where
   the pieces are drawn, and no extra pieces are added near the lift. Healthcare's scrub sink beside the lift is a
   `water` spot.
3. **Pieces with no footprint on the plan** are placed from the isometric board and marked approx in the floor
   files:
   - the Marketing stage and photo backdrop;
   - the Game Development VR pads;
   - the Paid Media booth's west glass and door.

   The Engineering server room's north glass is not on the plan and is left out.
4. **Curtains and glass block walking**, so agents go round them. VR pads, rugs and the photo sweep don't block.
5. **Tints:** where a floor file marks a tint (chairs, beanbags, sofas), the board's colour is followed through the
   `tint` override, as in redesign 1.
6. **Pendant, wall-piece and lamp positions** marked approx are a starting point. The parity check moves them to
   match the board.

## How it is built: three PRs

The owner chose three floors per PR. Each PR is merged after the owner's review, before the next starts.

1. **PR A: the foundation, plus Academic, Design and Engineering.**
   - The foundation is:
     - the plan registry chosen by division;
     - four-way station facing;
     - desk models and screen counts per station;
     - the generic `stand` and `sit` spot kinds;
     - theme by division plus all four new themes;
     - the new wall-kind plumbing;
     - the shared models (`glass-wall`, `beanbag`, wall `screen`).
   - Then the three floors and their models.
   - The other six departments keep the shared plan until their PR, but get their board themes right away.
2. **PR B: Finance, Game Development and Healthcare.**
3. **PR C: Marketing, Paid Media and Support.** Once this lands, the shared plan is used only by divisions without a
   board.

Each PR has its own plan file, written when the PR before it has merged. That way it builds on the merged code, not
on guesses.

## How we know it works

Every PR:
- **Plan tests**, for every registered plan:
  - twelve stations numbered 1 to 12;
  - desk areas equal to the floor file's;
  - every chair tile and every spot tile walkable and reachable from the lift door;
  - no piece overlapping a desk or another blocking piece;
  - nothing tall or hung on the south or east wall;
  - the lift door at (17, 0).
- **Theme tests:** the nine divisions get their theme by slug, including "Game Development" → `gamedev` and
  "Paid Media" → `paidmedia`. Other divisions get the word-matched theme as before.
- **Model tests:**
  - each new model's file exists and is under 120 KB;
  - it carries the material slots its floor file names;
  - no untinted `main`.
- **Parity check:** a screenshot of each floor built in that PR, at the board's view, turn and theme, compared with
  its board piece by piece. Every difference is either fixed or listed in the PR as a kept difference, with why.
- **Quarter turns:** a screenshot of one floor of the PR at all four turns, against board 10's rule.
- **Browser tests and performance:**
  - the full browser suite passes;
  - the busiest new floor holds 60 fps with twelve agents working, measured the same way as redesign 1.

## Out of scope

- Lobby staff seats (a separate, still-open proposal).
- New layouts for divisions without a board.
- Windows or wall pieces on the south and east walls.
- The deep floor plinth the boards draw, and the boards' edge colours. Both keep redesign 1's kept differences.
