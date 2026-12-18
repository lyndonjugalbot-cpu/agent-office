# Office floors redesign

**Status:** draft for review
**Source of truth:** the six design boards in [`2026-12-13-floors-redesign/`](2026-12-13-floors-redesign/). They were made in Claude Design and are followed strictly. This spec turns them into numbers the code can use. Where the spec and a board disagree, the board wins, unless a ruling at the end of this spec says otherwise.

| Board | File |
|---|---|
| G · Lobby | `1-lobby.png` |
| 1 · Design (a full department floor) | `2-design.png` |
| 2 · Support (one hire, eleven empty desks) | `3-support.png` |
| Quarter turns | `4-quarter-turns.png` |
| The plan (top-down, every department floor) | `5-plan.png` |
| Themes | `6-themes.png` |

## Goal

Every floor in the tower is rebuilt to the boards.

- **Department floors:** every department floor gets the same plan, in its department's theme. The plan has:
  - twelve desks in three pods of four;
  - a team bay;
  - a spine corridor;
  - a commons with a pantry island, a lift wall and a lounge.
- **The lobby:** the lobby is rebuilt around one clear line from the front door to reception.

Only what stands inside a floor changes. These stay as they are:

- the 22 × 15 tile shell, the wall ring and the lift door at (17, 0);
- the lobby's front door at (11, 14);
- the isometric dusk view;
- quarter-turn rotation;
- floor switching, labels, agents' walking and overflow floors.

## Starting point

- **Base:** the build branch starts from `develop`.
- **Theme values:** the theme values are the ones the boards were drawn from: the uncommitted `web/src/office/theme.ts` in the main checkout. They are copied verbatim into the Appendix, so nothing depends on that uncommitted file.
- **The earlier work:** the uncommitted work on `feature/department-office-themes` is kept on a local backup branch, `wip/department-themes-snapshot`, before anything else happens. That branch is never pushed. From that work, the build reuses:
  - the theme values;
  - the Blender interior prop kit (`art/blender/interior.py`), for every piece that matches a board.

  The build does not reuse that work's layout code. Every prop it reuses is checked against the boards.
- **PR #30:** it is superseded by this work. It is closed once the build PR is open, with the owner's yes.
- **`art/blender/merge_clips.py`:** it is not brought over as it stands, because it hard-codes a private folder. If an animation clip merge is needed, the build adds a version that reads its folder from an argument.

## Coordinates

- **Tile coordinates:** positions are in floor tiles. x runs west to east from 0 to 22, and y runs north to south from 0 to 15. Tile (x, y) covers [x, x+1) × [y, y+1). This is the frame `layout.ts` already uses: the inner floor is x 1–21 and y 1–14.
- **From the plan board:** the board draws one tile as 34 px with its inner floor starting at 17 px. Every number below was taken from its markup with `tile = 1 + (px − 17) / 34`, then rounded to 0.05.
- **Fractional values:** they place a model. Whole-tile rectangles are what blocks walking.

## Department floor

### Zones (floor colour)

| Zone | Rect (x, y, w, h) | Colour role |
|---|---|---|
| Work area | 1, 1, 12, 13 | `floorWork` |
| Spine | 13, 1, 1.5, 13 | `corridor` |
| Commons | 14.5, 1, 6.5, 13 | `floorBreak` |

The zone edges are drawn where the table puts them, including the half tile at x 14.5. They are not snapped to whole tiles.

### Pods and desks

There are always twelve desks, numbered 1–12 in the order agents fill them. A desk without an owner stays in place, with its screen dark and its chair tucked in. The Support board shows this.

| Pod | Rug (x, y, w, h) | Desks |
|---|---|---|
| A | 1.45, 1.85, 5.1, 4.3 | 1–4 |
| B | 7.45, 1.85, 5.1, 4.3 | 5–8 |
| C | 1.45, 7.85, 5.1, 4.3 | 9–12 |

Inside each pod, desks are 2 × 1 tiles: two side by side, and two rows back to back. The pod origin `(px, py)` is (2, 3) for A, (8, 3) for B and (2, 9) for C.

| Desk in pod | Desk rect | Chair tile | Chair drawn at | Faces |
|---|---|---|---|---|
| 1st | px, py | px, py − 1 | (px + 1, py − 0.45) | south |
| 2nd | px + 2, py | px + 2, py − 1 | (px + 3, py − 0.45) | south |
| 3rd | px, py + 1 | px, py + 2 | (px + 1, py + 2.45) | north |
| 4th | px + 2, py + 1 | px + 2, py + 2 | (px + 3, py + 2.45) | north |

Each chair is drawn centred on its desk, so the "drawn at" x is the desk's middle. The agent walks to the chair tile, then sits at the drawn position.

### Team bay (the fourth quarter)

| Piece | Position |
|---|---|
| Round rug | centre (10.0, 10.2), radius 2.35 |
| Theme feature piece | x 8.2–11.6, y 8.1–8.6, along the rug's north edge |
| Team table | centre (10.0, 10.35), 2.6 × 1.2 |
| Stools | south row at (9.2, 11.4), (10.0, 11.4), (10.8, 11.4); one at each end, (8.3, 10.35) and (11.7, 10.35) |

The feature piece comes from the theme:

| Feature | Piece |
|---|---|
| `server` | two server racks |
| `easel` | two easels |
| `board` | a chart board |
| `meeting` | a whiteboard with sticky notes |
| `shelf` | a bookshelf |

### Spine

Two low bookshelves mark the spine's west edge without blocking it:

- x 12.5–13.0, y 2.2–5.8;
- x 12.5–13.0, y 8.2–11.8.

### Commons

| Piece | Position | Notes |
|---|---|---|
| Water cooler | x 14.25–14.75, y 1.2–1.7 | lift wall, west end |
| Fridge | x 15.1–15.9, y 1.1–1.9 | tall |
| Snack shelf | x 16.0–16.95, y 1.05–1.55 | |
| Lift door | x 17–18 on the north wall | unchanged |
| Arcade cabinet | x 18.2–19.0, y 1.1–2.0 | |
| Pinball table | x 19.35–20.05, y 1.1–2.9 | long side north–south |
| Pantry island | x 15.2–18.2, y 5.2–6.1 | coffee machine and fruit bowl on top |
| Island stools | (15.8, 6.6), (16.7, 6.6), (17.6, 6.6) | south side |
| Lounge rug | x 14.9–20.75, y 8.3–13.5 | |
| TV on a low unit | x 16.2–19.2, y 8.5–9.1 | faces south |
| Sofa | x 16.2–19.2, y 11.9–12.9 | faces north, toward the TV |
| Armchair | x 15.0–16.0, y 10.0–11.1 | faces east |
| Coffee table | x 16.9–18.5, y 10.2–11.0 | |
| Ottoman | x 19.5–20.25, y 10.2–11.0 | |

### Work-area edges

| Piece | Position |
|---|---|
| Window seat (armchair) | x 1.1–2.1, y 6.05–7.15, at the west end of the cross aisle between pods A and C, facing east |
| Tall bookshelf | against the west wall, x 1.05–1.55, y 8.5–10.7 |
| Plants | at (1.5, 1.5), (12.6, 1.5), (20.5, 1.5), (1.5, 13.5), (6.6, 13.5), (13.7, 13.5), (20.45, 13.5) |

### Wander spots

Every wander spot has furniture. The spot ids and kinds stay as they are today, so `wander.ts` keeps working.

| Spot id | Kind | Tile | Faces | Sits | Seat |
|---|---|---|---|---|---|
| `coffee` | coffee | (16, 4) | south, at the island | no | |
| `water` | water | (14, 2) | north | no | |
| `tv:0` | tv | (17, 12) | north | yes | (17.2, 12.4) |
| `tv:1` | tv | (18, 12) | north | yes | (18.2, 12.4) |
| `arcade` | arcade | (18, 2) | north | no | |
| `pinball` | pinball | (19, 3) | north | no | |
| `lounge` | lounge | (1, 6) | east | yes | (1.6, 6.6), the window seat |
| `window:0` | window | (3, 1) | north | no | |
| `window:1` | window | (10, 1) | north | no | |

`beside` spots (standing next to a colleague's desk) stay as they are today.

### Light

There is a pool of light for each zone:

- one pendant over each pod, centred on its four desks;
- one pendant over the team table;
- one pendant over the island;
- a floor lamp in the lounge;
- a floor lamp by the window seat.

Lamps are warm. The only cool light comes from screens and windows. Pendants and lamps light the floor beneath them. They don't each need a real-time three.js light, if a baked or emissive pool gives the same look.

## Walls, windows and quarter turns

- **Windows:** three windows on the north wall, each 2.8 tiles wide and showing the dusk sky. Their centres are at x 3.2, 7.0 and 10.8. They replace today's two window tiles.
- **Wall-hung pieces:** art frames, the clock and wall shelves go where each board draws them. On department floors, two frames and a clock hang on the west wall above the window seat and pod A, and one small frame hangs on the north wall beside the fridge. Frame colours come from the theme's `art` list.
- **Tall and low pieces:** tall pieces stand on the north and west walls (fridge, shelves, arcade, the west bookshelf). Low pieces stand toward the south and east edges (sofas, the ottoman, planters).
- **Quarter turns:** on every turn, the two walls nearest the camera drop to a kerb, and everything hung on those walls goes with them. The two far walls stand. Nothing else moves. This uses the existing `nearSides(turn)`.

## Colour by role

| Role | Used on |
|---|---|
| `wall` | walls |
| `floorWork`, `corridor`, `floorBreak` | the three floor zones |
| `rug`, `rugBorder` | every rug |
| `accent` | sofas, stools and lamp shades |
| `accent2` | desk chairs, drawers and the island |

A department that matches no theme keeps today's fallback: a theme built from its own colour, with the same roles.

## Themes

There are ten themes, each matched by words in the department name. The values are in the Appendix. In the boards they are unchanged from the uncommitted `theme.ts`.

| Theme | Feature | Matching words |
|---|---|---|
| Engineering | server | engineer, develop, software, tech, platform, infra |
| Design | easel | design, creative, art, brand, ux, ui |
| Marketing | board | market, growth, social, content, media, seo |
| Data | board | data, analytic, research, science |
| Product | board | product, project, program |
| Sales | meeting | sales, business, revenue |
| Finance | shelf | financ, legal, accounting, billing |
| People | shelf | people, hr, human, talent, culture |
| Support | meeting | support, success, service, help |
| Operations | shelf | ops, operation, logistic, admin |

## Lobby

The lobby keeps its theme (Appendix). It has no pods and no wander spots. The numbers below come from the lobby board's drawing, mapped back to floor tiles. They are good to about ¼ tile. The board is the reference for anything finer.

| # | Zone | Pieces and positions |
|---|---|---|
| 1 | Reception | <ul><li>White counter with a wood top: x 9.5–13.5, y 2.6–3.3. A desk lamp, flowers and papers sit on top.</li><li>Feature wall panel on the north wall, behind the counter: x 8.6–13.4, from about 0.7 to 2.7 tiles high. It carries a key board, a neon logo and a clock.</li><li>Two pendants over the counter: (10.5, 2.9) and (12.5, 2.9).</li><li>A large plant left of the counter.</li></ul> |
| 2 | Hiring nook | <ul><li>Rug: x 2.2–6.9, y 2.7–6.9.</li><li>Hiring desk with a monitor: about x 3.0–5.9, y 3.4–4.6. The office chair is behind it, to the north.</li><li>Two guest armchairs facing the desk: about x 2.6–4.0 and 4.5–5.8, y 5.6–6.5.</li><li>Tall bookshelf and a large plant against the north wall.</li><li>Floor lamp at (6.5, 3.2).</li></ul>The "Hiring desk" label and click target move with the desk. |
| 3 | Projects wall | <ul><li>Project board on the north wall, east of the lift: about x 18.3–20.6. A low credenza stands under it.</li><li>Small rug: x 18.1–20.6, y 2.7–5.2.</li><li>Standing table: x 18.4–20.3, y 3.4–4.3, with three stools on its south side at (18.75, 4.8), (19.4, 4.8) and (20.0, 4.8).</li><li>Pendant at (19.4, 3.9).</li></ul>The "Project board" label and click target move with the board. |
| 4 | Coffee bar | <ul><li>Counter against the west wall: x 0.7–1.8, y 5.9–9.2, with a coffee machine, cups and a small plant.</li><li>Clock on the west wall above it.</li></ul> |
| 5 | Lounges | One lounge on each side of the runner, the same lounge moved 11.2 tiles east:<ul><li>Rug: x 2.9–8.6 (east lounge 14.1–19.8), y 8.9–13.3.</li><li>Three-seat sofa: x 2.4–3.3, y 8.4–12.3, facing east.</li><li>Two armchairs: x 4.8–6.0 and 6.4–7.6, y 9.0–10.1, facing south.</li><li>Coffee table: about x 5.0–6.9, y 10.7–11.8.</li><li>Ottoman: x 7.4–8.0, y 10.8–11.4.</li><li>Floor lamp at (3.6, 12.8), or (14.8, 12.8) in the east lounge.</li></ul> |
| 6 | Arrival runner | <ul><li>Runner rug: x 10.2–12.8, y 4.3–13.9, centred on the front door.</li><li>Brass stanchions with red ropes at (10.0, 13.4) and (13.0, 13.4), roping the entrance from the lounges.</li><li>Low planter boxes at x 8.1–9.7 and 13.2–14.8, y 13.3–13.9.</li></ul> |
| 7 | Lift | <ul><li>Lift door at (17, 0), unchanged.</li><li>Water cooler at (14.5, 1.5).</li><li>Brass luggage cart with suitcases between the cooler and the lift.</li><li>A small side cabinet beside the lift.</li></ul> |

Throughout the lobby:

- **Candle-ring chandelier:** over the open floor between the hiring nook and the runner head, at about (9, 6).
- **Plants:** in the corners.
- **Art frames:** on the west and north walls, as drawn.

## Props

The pieces are built in Blender, through `pnpm art`, like the rest of the interior. They are tinted at runtime through the `main`, `accent`, `accent2`, `rug` and `rug_border` materials.

- **Reused from the kit:** the build reuses the kit's pieces where they match a board: sofa, coffee table, rug, desk, chair, easel, server, whiteboard, chart board, bookshelf, meeting table, stool, large plant, pendant, art frame, coffee counter, water cooler, floor lamp, side table, clock, armchair, big TV, chandelier, reception, key board, suitcase, rope and stanchion.
- **New pieces:** the build adds any piece a board shows that the kit lacks. Expected candidates:
  - fridge, snack shelf, arcade cabinet and pinball table, unless the existing Kenney ones already match the boards;
  - low spine shelf;
  - ottoman;
  - round rug;
  - pantry island;
  - TV unit;
  - neon sign;
  - luggage cart;
  - planter box;
  - credenza;
  - standing table.
- **Rule:** every piece on a board appears in the app.

## Acceptance

- **Layout tests:** unit tests pin the numbers in this spec:
  - zones, pods and desk rects, chair tiles and seats, team bay, commons pieces and spot table;
  - walkability: every spot and chair tile can be reached from the lift;
  - twelve desks on every department floor, whatever the hire count;
  - desk order 1–12 as numbered.
- **Visual parity:** for each board, the app is screenshotted at the same floor, turn and theme, at the default dusk view:
  - Lobby;
  - Design with six hires;
  - Support with one hire;
  - all four quarter turns of a department floor.

  Each screenshot is saved beside the board's PNG and compared with it piece by piece. Every piece on the board must be present and in the same place. Each difference is fixed, or listed in the PR with its reason.
- **Existing suites:** typecheck, the unit tests and the browser tests pass.
- **Privacy:** no personal names, emails or local paths are committed.

## Rulings

1. **Support's feature piece.** The Themes board gives Support a `meeting` piece, but the Support floor board draws a whiteboard with sticky notes there. Ruling: `meeting` is drawn as that whiteboard, for Sales and Support alike. Cost if wrong: one model swap.
2. **Half-tile edges.** The spine ends at x 14.5, and several pieces sit off the tile grid. Ruling: models and floor zones use the fractional numbers. What blocks walking is the whole tiles a piece covers. Cost if wrong: an agent may brush a piece's edge.
3. **Lobby precision.** The lobby has no top-down plan, so its numbers are read off the isometric drawing. Ruling: the table is a starting point, and parity with the Lobby board is the test.
4. **Unowned desks.** The plan says "twelve desks, always". Today, a floor only draws desks for its agents. Ruling: department floors always have twelve desks. The hire order fills desks 1 to 12, and each further twelve hires make an overflow floor as today.

## Out of scope

- The street, the tower's outside, cars and trees.
- Agent behaviour beyond sitting at the new seats and wander spots.
- The paused tree-stutter fix.
- PR #29.

## Appendix: theme values (verbatim)

```ts
{ match: /engineer|develop|software|tech|platform|infra/, theme: {
  name: 'engineering', wall: '#33475e', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
  rug: '#2e4257', rugBorder: '#c98a3d', accent: '#e0a458', accent2: '#7fb3c8',
  art: ['#fde68a', '#a7f3d0', '#bfdbfe', '#fbcfe8'], feature: 'server' } },
{ match: /design|creative|art|brand|ux|ui/, theme: {
  name: 'design', wall: '#b45a41', floorWork: '#a97a50', floorBreak: '#9c6f47', corridor: '#8a623d',
  rug: '#7a3b2e', rugBorder: '#e8c39a', accent: '#e8c39a', accent2: '#2f6f6a',
  art: ['#ef476f', '#ffd166', '#06d6a0', '#118ab2'], feature: 'easel' } },
{ match: /market|growth|social|content|media|seo/, theme: {
  name: 'marketing', wall: '#4e3670', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
  rug: '#3d2a58', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#c65d7b',
  art: ['#facc15', '#f472b6', '#67e8f9', '#a3e635'], feature: 'board' } },
{ match: /data|analytic|research|science/, theme: {
  name: 'data', wall: '#2c3557', floorWork: '#7d5f3e', floorBreak: '#725636', corridor: '#63492d',
  rug: '#232b47', rugBorder: '#4fa3a5', accent: '#4fa3a5', accent2: '#c9a86a',
  art: ['#67e8f9', '#a78bfa', '#f9a8d4', '#fde68a'], feature: 'board' } },
{ match: /product|project|program/, theme: {
  name: 'product', wall: '#20554e', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
  rug: '#173f3a', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#c65d4e',
  art: ['#fbbf24', '#fb7185', '#a7f3d0', '#bfdbfe'], feature: 'board' } },
{ match: /sales|business|revenue/, theme: {
  name: 'sales', wall: '#3c5c3e', floorWork: '#96714a', floorBreak: '#87663f', corridor: '#775833',
  rug: '#2c4630', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#e8c39a',
  art: ['#f59e0b', '#a3e635', '#fde68a', '#fca5a5'], feature: 'meeting' } },
{ match: /financ|legal|accounting|billing/, theme: {
  name: 'finance', wall: '#26344a', floorWork: '#6e5436', floorBreak: '#63492d', corridor: '#554026',
  rug: '#1d2939', rugBorder: '#b08d3e', accent: '#b08d3e', accent2: '#8aa5c4',
  art: ['#d4af37', '#93c5fd', '#e5e7eb', '#a7f3d0'], feature: 'shelf' } },
{ match: /people|hr|human|talent|culture/, theme: {
  name: 'people', wall: '#7d9471', floorWork: '#b08a5e', floorBreak: '#a27d54', corridor: '#8f6f49',
  rug: '#5c7052', rugBorder: '#e0b48c', accent: '#c96f4a', accent2: '#e8c39a',
  art: ['#f4a261', '#a8dadc', '#e9c46a', '#f1fa8c'], feature: 'shelf' } },
{ match: /support|success|service|help/, theme: {
  name: 'support', wall: '#3e6484', floorWork: '#96714a', floorBreak: '#87663f', corridor: '#775833',
  rug: '#2f4d66', rugBorder: '#d9a441', accent: '#d9a441', accent2: '#5fa88a',
  art: ['#fbbf24', '#34d399', '#f9a8d4', '#bfdbfe'], feature: 'meeting' } },
{ match: /ops|operation|logistic|admin/, theme: {
  name: 'operations', wall: '#6b5a45', floorWork: '#8a6844', floorBreak: '#7d5f3e', corridor: '#6e5436',
  rug: '#4f4232', rugBorder: '#c96f4a', accent: '#c96f4a', accent2: '#2f6f6a',
  art: ['#e8836b', '#2a9d8f', '#e9c46a', '#a8dadc'], feature: 'shelf' } },

// Lobby
{ name: 'lobby', wall: '#8a6a4e', floorWork: '#7d5f3e', floorBreak: '#725636', corridor: '#63492d',
  rug: '#5e2f26', rugBorder: '#b08d3e', accent: '#b08d3e', accent2: '#3e6484',
  art: ['#d4af37', '#5b8db8', '#e8836b', '#7d9b76'], feature: 'shelf' }
```

Unmatched departments use the fallback in `themeFor`: walls, floors and rug are mixed from the department's colour, `rugBorder` and `accent` are that colour, `accent2` is `#fbbf24`, and the feature is `shelf`.
