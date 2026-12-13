# Office Floors Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the lobby and every department floor to the Claude Design boards, in each department's theme.

**Architecture:**
- **The plan as data:** a new pure-data module (`floorPlan.ts`) holds every number from the spec. `layout.ts` turns it into the walk grid, the twelve desk stations and the wander spots. `scene/parts.ts` turns it into placed, theme-tinted pieces, which `scene/Floor.tsx` draws.
- **Props:** they come from the Blender interior kit (`art/blender/interior.py`), carried over from the snapshot of the earlier work and extended with the pieces the boards add.
- **Themes:** `theme.ts` holds the spec's theme values verbatim.

**Tech Stack:** TypeScript, React 19, React Three Fiber / three.js, Vitest, Playwright, Blender (headless, `pnpm art`).

**Spec:** `docs/superpowers/specs/2026-12-13-floors-redesign-design.md`. Its boards are in `docs/superpowers/specs/2026-12-13-floors-redesign/` and are the source of truth.

## Global Constraints

- **The boards win:** where the spec and a board disagree, the board wins, unless a ruling in the spec says otherwise.
- **Unchanged:** the 22 × 15 shell, the wall ring, the lift door at (17, 0) and the lobby's front door at (11, 14), plus floor switching, labels and overflow floors.
- **Coordinates:** tile (x, y) covers [x, x+1) × [y, y+1). Fractional values place a model. Whole tiles block walking.
- **Blocking rule (spec Ruling 2):** on each axis, a piece covers the tile indices whose centre (i + 0.5) lies in its closed range. If none do, it covers the index containing the range's midpoint.
- **Twelve desks always:** every department floor has twelve desks. Unowned desks are dark, with their chairs tucked in.
- **`meeting` feature (spec Ruling 1):** drawn as a whiteboard with sticky notes.
- **Public repo:** commit no personal names, emails, local paths or keys. Never commit `art/blender/merge_clips.py`, the `protagonist-*` or `kenney-*` files from the snapshot.
- **Owner-only commands:** never run `pnpm test:smoke`, `pnpm spike` or `pnpm claude-login` / `claude-logout`.
- **E2E lock:** browser tests run under the shared lock `/Volumes/ORICO/agent-office/.superpowers/e2e.lock` (mkdir to take, rmdir to release) on fixed ports 7420/7421. Stop the dev server first if it holds those ports, and only if this session started it.
- **Commits:** small, with messages like `feat: ...` and the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A department of 13 or more people:** floor 2 must show one owner and eleven dark desks, and leavers must not free desk tiles. Tested in Task 3.
2. **A department whose name matches no theme:** it falls back to its own colour, with a `shelf` feature. Tested in Task 1.
3. **Rotating to each quarter turn:** pieces hung on a near wall disappear with it, and windows and the lift are drawn only while the north wall stands. Tested in Task 6.
4. **An agent at a sitting spot (TV, window seat) when the floor changes or the agent is fired:** they must return or leave without being drawn off-floor. Tested in Task 4.
5. **Clicking the lobby's moved hiring desk and project board:** hit-testing must use the new rectangles. Tested in Task 7.

---

## File Structure

| File | Responsibility |
|---|---|
| `web/src/office/theme.ts` (new) | Theme data and `themeFor`, verbatim from the spec's Appendix. |
| `web/src/office/floorPlan.ts` (new) | Pure data: `DEPARTMENT_PLAN` and `LOBBY_PLAN` (zones, rugs, pieces, wall pieces, lights, stations, spots), plus `coveredTiles`. |
| `web/src/office/layout.ts` | Builds each `FloorMap` from the plan: tile kinds, `stations` (all 12), `desks` (occupied only), and spots. |
| `web/src/office/wander.ts`, `scene/Agents.tsx` | Spot facing, sitting and seats; desk facing; drawn seat positions. |
| `art/blender/interior.py`, `common.py`, `build.sh`, `README.md` | The prop kit, carried over and extended. Its GLBs are written to `web/public/assets/office-look/interior-*.glb`. |
| `web/src/office/art.ts`, `models.tsx` | Interior asset list; loading, and material tinting in `prepareModel`. |
| `web/src/office/scene/parts.ts` | `floorParts`: plan + theme + turn → placed pieces, wall pieces, zones, rugs, lights, screens. |
| `web/src/office/scene/Floor.tsx`, `Screens.tsx` | Draws the parts with the kit. |
| `web/src/office/hit.ts`, `Labels.tsx` | Lobby click targets and labels at the new positions. |

---

### Task 0: Workspace (controller, no subagent)

- [ ] **Step 1:** In `/Volumes/ORICO/agent-office`, check that `git status` shows only the known Muse changes. Then:
  - run `git switch -c wip/department-themes-snapshot`, `git add -A` and `git commit -m "wip: snapshot of the department themes work"`;
  - never push this branch;
  - confirm with `git status` that the main checkout is clean.
- [ ] **Step 2:** Run `git worktree add -b feature/floors-redesign /Volumes/ORICO/agent-office-floors origin/develop` and `pnpm install` there. Run `git merge --no-ff origin/chore/floors-redesign-spec` so the spec, the boards and this plan are on the branch. All later tasks run in `/Volumes/ORICO/agent-office-floors`.
- [ ] **Step 3:** Run `pnpm typecheck && pnpm test`. Expected: green on develop, which is the baseline.

### Task 1: Themes

**Files:** Create `web/src/office/theme.ts`, `web/test/theme.test.ts`.

**Interfaces:**
- **Produces:**
  - `FeatureProp = 'server' | 'easel' | 'board' | 'shelf' | 'meeting'`;
  - `FloorTheme` (fields as in the spec's Appendix);
  - `LOBBY_THEME`;
  - `themeFor(floor: Pick<FloorMap, 'kind' | 'division' | 'label' | 'color'>): FloorTheme`.

- [ ] **Step 1: Write `web/test/theme.test.ts`:**
  - `themeFor` returns the Appendix values for one department per theme, matched by a word from its list. For example, label `'UX Research'` → `design`. Assert `wall`, `rugBorder` and `feature`.
  - It matches on `division` or `label`, case-insensitive.
  - The lobby gets `LOBBY_THEME`, with `wall: '#8a6a4e'`.
  - An unmatched department, `{ label: 'Moonshots', color: '#3366ff' }`, gets `name: 'department'`, `rugBorder: '#3366ff'`, `accent: '#3366ff'`, `accent2: '#fbbf24'` and `feature: 'shelf'`.
  - Every theme colour is `#rrggbb`.
- [ ] **Step 2:** Run `pnpm --filter @agent-office/web test -- theme`. Expected: FAIL (no module).
- [ ] **Step 3:** Create `theme.ts`. Its data is copied verbatim from the spec's Appendix, including the `mixHex` fallback. It imports `FALLBACK_COLOUR` and `normaliseColour` from `./colour`.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat: add department floor themes`.

### Task 2: The floor plan as data

**Files:** Create `web/src/office/floorPlan.ts`, `web/test/floor-plan.test.ts`.

**Interfaces:**
- **Consumes:** `Facing`, `Side` from `./iso`; `Pt`, `TileRect` from `./tiles`.
- **Produces:**

```ts
export interface Area { x: number; y: number; w: number; h: number }      // fractional tiles
export type PieceKind =
  | 'desk' | 'chair' | 'low-shelf' | 'bookshelf' | 'window-seat' | 'plant' | 'team-table' | 'stool' | 'feature'
  | 'water-cooler' | 'fridge' | 'snack-shelf' | 'arcade' | 'pinball' | 'island' | 'tv-unit' | 'sofa'
  | 'armchair' | 'coffee-table' | 'ottoman'
  | 'reception' | 'hiring-desk' | 'office-chair' | 'coffee-bar' | 'credenza' | 'standing-table'
  | 'stanchion' | 'rope' | 'planter-box' | 'luggage-cart' | 'side-cabinet';
export interface Piece { kind: PieceKind; area: Area; facing: Facing; blocks: 'furniture' | 'chair' | null }
export type WallKind = 'window' | 'art' | 'clock' | 'neon' | 'feature-wall' | 'key-board' | 'project-board';
export interface WallPiece { kind: WallKind; side: Side; from: number; to: number; bottom: number; top: number }
export interface Zone { role: 'floorWork' | 'corridor' | 'floorBreak'; area: Area }
export interface Rug { shape: 'rect' | 'round'; area: Area }               // round: area is its bounding square
export interface Light { kind: 'pendant' | 'floor-lamp' | 'chandelier'; x: number; y: number }
export interface StationPlan { number: number; desk: TileRect; chair: Pt; seat: { x: number; y: number }; facing: 'up' | 'down' }
export type SpotKind = 'coffee' | 'water' | 'window' | 'beside' | 'tv' | 'arcade' | 'pinball' | 'lounge';
export interface SpotPlan { id: string; kind: SpotKind; at: Pt; facing: Facing; sit: boolean; seat: { x: number; y: number } | null }
export interface FloorPlan {
  zones: Zone[]; rugs: Rug[]; pieces: Piece[]; wall: WallPiece[]; lights: Light[];
  stations: StationPlan[]; spots: SpotPlan[];
}
export const DEPARTMENT_PLAN: FloorPlan;
export const LOBBY_PLAN: FloorPlan;            // stations: [], spots: []
export function coveredTiles(a: Area): Pt[];   // the Global Constraints blocking rule
```

`facing` uses the existing convention: `'up'` is north, toward −y. `'right'` is east.

**Values:** every value is the spec's. Read the "Department floor" and "Lobby" tables, and use those numbers unchanged.

- **Zones:** the three zone rows.
- **Rugs:** pods A, B and C (rect); the team bay (round: centre (10.0, 10.2), radius 2.35 → area x 7.65, y 7.85, w 4.7, h 4.7); the lounge rug; the lobby rugs (the hiring nook, both lounges, the runner and the projects rug).
- **Stations:** `number` runs 1–12 in pod order A, B, C. Within each pod, take the spec's 1st–4th rows with pod origins (2, 3), (8, 3) and (2, 9). The chair tile is the row's tile. `seat` is the row's "drawn at" point. `facing` is `'down'` for the 1st and 2nd desks and `'up'` for the 3rd and 4th.
- **Pieces, and what each blocks:**

  | Pieces | `blocks` |
  |---|---|
  | desks and the lobby's office chair | `'furniture'`, from the station, not listed twice |
  | sofas (department and lobby), the window seat and the lobby guest armchairs | `'chair'` (walkable, so the sit spots on them are reachable) |
  | stools and ropes | `null` (rugs and lights are not pieces) |
  | everything else, including stanchion posts | `'furniture'` |

  The team table, the feature and the TV unit are `'furniture'`. Plants are 0.6 × 0.6 areas centred on the spec's points. Stanchion posts are 0.3 × 0.3 areas. `rope` pieces run between the posts and the lounge rugs' corners, as the Lobby board draws them. Floor lamps are `lights`, not pieces.
- **Department facings:** water cooler, fridge, snack shelf, arcade and pinball face `'down'`. The island faces `'down'`. The TV unit faces `'down'`, the sofa `'up'`, and the armchair and window seat `'right'`. Low shelves face `'left'` and the west bookshelf `'right'`.
- **Lobby facings:**
  - reception and the hiring desk face `'down'`, and the office chair faces `'down'`;
  - the guest chairs face `'up'`;
  - the coffee bar faces `'right'`;
  - the lounge sofas face `'right'`, and their armchairs face `'down'`;
  - the credenza faces `'down'`.
- **Lights:**
  - department pendants at (4.0, 4.0), (10.0, 4.0), (4.0, 10.0), (10.0, 10.35) and (16.7, 5.65);
  - department floor lamps at (19.6, 12.5) in the lounge and (1.5, 5.6) by the window seat;
  - lobby pendants at (10.5, 2.9), (12.5, 2.9) and (19.4, 3.9);
  - lobby floor lamps at (6.5, 3.2), (3.6, 12.8) and (14.8, 12.8);
  - the lobby chandelier at (9.0, 6.0).
- **Department wall pieces:**
  - three `window` pieces, north, `from/to` = centre ± 1.4 for centres 3.2, 7.0 and 10.8, bottom 0.6, top 2.1;
  - on the west wall: `art` at y 1.8–2.8 and 3.0–4.2, a `clock` at 6.35–6.85 and `art` at 11.2–12.2, all bottom 1.2, top 1.9 (the clock 1.6–2.1);
  - on the north wall: `art` at x 14.3–14.9 (1.3–1.8) and a `neon` sign at x 19.0–19.8 (1.4–2.0).

  These follow the Design board. It shows a fourth frame, which the spec's text left out, and the board wins.
- **Lobby wall pieces:**
  - north: `feature-wall` x 8.6–13.4 (0.7–2.7), with `key-board` x 9.2–10.0, `neon` x 10.7–11.6 and `clock` x 12.4–12.8 on it (each 1.3–2.2), and `project-board` x 18.3–20.6 (1.1–2.1);
  - west: `clock` y 7.4–7.9 (1.6–2.1) and `art` at y 2.0–3.0 and 3.4–4.4 (1.2–1.9);
  - north: `art` at x 6.9–7.8 (1.2–1.9).

- [ ] **Step 1: Write `web/test/floor-plan.test.ts`:**
  - `coveredTiles` returns:
    - `[{x:14,y:1}]` for the water cooler (14.25–14.75 × 1.2–1.7);
    - x 15–17 × y 5 for the island (15.2–18.2 × 5.2–6.1);
    - x 12 × y 2–5 for the low shelf (12.5–13.0 × 2.2–5.8).
  - `DEPARTMENT_PLAN.stations` has 12 entries, numbered 1–12. Station 1 is `desk {2,3,2,1}`, `chair {2,2}`, `seat {3,2.55}`, `facing 'down'`. Station 4 is `desk {4,4,2,1}`, `chair {4,5}`, `seat {5,5.45}`, `facing 'up'`. Station 5's desk is at (8, 3) and station 9's at (2, 9).
  - The spot table equals the spec's "Wander spots" table, row by row: id, kind, `at`, facing, `sit` and seat.
  - The zones equal the spec's three rows.
  - There is one `feature` piece, area x 8.2–11.6, y 8.1–8.6.
  - `LOBBY_PLAN` has a `reception` piece covering x 9.5–13.5, and a `hiring-desk` piece whose covered tiles are exactly x 3–5 × y 3–4.
  - No two `'furniture'` pieces cover the same tile, and none cover a station's desk or chair tile.
- [ ] **Step 2:** Run `pnpm --filter @agent-office/web test -- floor-plan`. Expected: FAIL.
- [ ] **Step 3:** Write `floorPlan.ts`. It is data only, with each block commented with the spec section it comes from.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat: add the redesigned floor plans as data`.

### Task 3: Layout from the plan

**Files:** Modify `web/src/office/layout.ts`, `web/test/layout-building.test.ts`.

**Interfaces:**
- **Consumes:** Task 2's plan and types.
- **Produces:**
  - `Station { number: number; desk: TileRect; chair: Pt; seat: {x,y}; facing: 'up'|'down'; agentId: number | null }`;
  - `DeskMap` gains `seat` and `facing`. `desks` still lists occupied desks only, so `Labels`, `OfficeMap`, `useOfficeMoves` and `wander` keep working;
  - `FloorMap` gains `stations: Station[]` (always 12 on department floors, `[]` in the lobby), `plan: FloorPlan`, and spots typed with Task 2's `SpotKind` plus `facing`, `sit` and `seat`;
  - `FloorMap` keeps `hiringDesk` and `projectBoard` as `TileRect`. In the lobby these are the covered tiles of `hiring-desk` and `credenza`: `{x:3,y:3,w:3,h:2}` and `{x:18,y:1,w:3,h:1}`.

  Keep `coffee`, `water`, `sofas`, `plants`, `windows`, `work` and `breakCorner` for now, filled from the plan's nearest equivalents (`coffee` = the island's first covered tile, `water` = the cooler's tile, `sofas` = the sofa rects, `plants` = the plant tiles, `windows` = `[]`), so `parts.ts` still compiles. Task 6 removes them.

- [ ] **Step 1: Update the tests:**
  - **Replace:** swap "places desks 3 tiles apart in 3 bands" and "lays out the department furniture and spots" for tests asserting:
    - a department with 3 agents has 12 `stations`, and only stations 1–3 carry those agent ids, in hire order;
    - `desks` has 3 entries, with `seat` and `facing` from stations 1–3;
    - the tile kinds are `'desk'` on all 12 desk rects and `'chair'` on all 12 chair tiles and the sofa and window-seat tiles;
    - every spot's `at` and seat match `DEPARTMENT_PLAN`;
    - a `beside:<id>` spot sits at `(chair.x + 1, chair.y)` for each occupied desk.
  - **Keep:** "keeps every desk chair, spot and the lift reachable" stays, run over all 12 stations and the lobby door. **Review Focus 1:** 13 agents give floor 2 with 12 stations, one owned.
  - **`emptyFloor`:** it drops `desks` and `beside` spots, keeps all 12 stations with `agentId: null`, and leaves desk and chair tiles as they are.
  - **Lobby:** door, lift, `hiringDesk` and `projectBoard` as above; the path from lift to door is clear.
- [ ] **Step 2:** Run `pnpm --filter @agent-office/web test -- layout-building`. Expected: FAIL.
- [ ] **Step 3:** Rewrite `lobbyFloor` and `departmentFloor(base, agentIds)` over `LOBBY_PLAN` and `DEPARTMENT_PLAN`, using `coveredTiles` for each piece's `blocks` kind. `layoutBuilding`'s floor and overflow rules don't change.
- [ ] **Step 4:** Run `pnpm --filter @agent-office/web test` and `pnpm typecheck`. Expected: PASS. Fix any test that pinned old positions (`hit`, `labels`, `wander`, `floor-parts`) only where the position itself changed. Rendering may be wrong until Task 6.
- [ ] **Step 5:** Commit `feat: lay out floors from the redesign plan`.

### Task 4: Sitting spots, desk facing and drawn seats

**Files:** Modify `web/src/office/wander.ts`, `web/src/office/scene/Agents.tsx`, `web/test/wander.test.ts`.

**Interfaces:**
- **Consumes:** `DeskMap.seat/facing` and `Spot.facing/sit/seat` from Task 3.
- **Produces:** `Walker` gains `sitting: boolean`, plus `drawX` and `drawY`: the point the figure is drawn at. `Agents.tsx` uses `drawX` and `drawY` in place of `x + 0.5` and `y + 0.5`.

**Rules:**
- **Seated at a desk:** the walker stays on the chair tile, `drawX/drawY` = `desk.seat`, and `facing` = `desk.facing`.
- **Arriving at a spot:** `facing` = `spot.facing`, `sitting` = `spot.sit`, and `drawX/drawY` = `spot.seat ?? (at + 0.5)`.
- **Walking:** `drawX` = `x + 0.5`.
- **Sit clip:** `Agents` plays it when seated or `sitting`, lifted by `SEAT_HEIGHT`.
- **Unchanged:** the timings, the away ratio and the spot choice. This task takes nothing else from the snapshot's wander changes.

- [ ] **Step 1: Write tests in `wander.test.ts`:**
  - A seated walker at station 1 reports `facing 'down'` and draw position (3, 2.55). At station 3, it reports `'up'` and (3, 5.45).
  - Using `FAST_TIMING` and a fixed `rng` that picks `tv:0`, the walker ends `staying` with `sitting: true`, `facing 'up'` and draw position (17.2, 12.4). On return, it is seated again at its desk seat.
  - **Review Focus 4:** while `staying` at `tv:0`, a `setMap` that removes the agent's floor or the agent makes it leave, or walk back, from tile (17, 12). Its draw position must never be `NaN` or off the grid.
- [ ] **Step 2:** Run `pnpm --filter @agent-office/web test -- wander`. Expected: FAIL.
- [ ] **Step 3:** Implement it in `wander.ts` and `Agents.tsx`.
- [ ] **Step 4:** Run `pnpm --filter @agent-office/web test` and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: agents sit facing their desks and at lounge spots`.

### Task 5: The interior prop kit

**Files:**
- **Create, from the snapshot branch:** `art/blender/interior.py` (`git checkout wip/department-themes-snapshot -- art/blender/interior.py`).
- **Modify:**
  - `art/blender/common.py`: add `mat.use_nodes = True` as in the snapshot;
  - `art/blender/build.sh`: add `interior.py` to the loop;
  - `art/blender/README.md`;
  - `web/src/office/art.ts`;
  - `web/test/office-look-assets.test.ts`.

**Interfaces:**
- **Produces:**
  - the `InteriorName` union: the kept snapshot names plus the new ones below (`low-shelf`, `round-rug`, `island`, `tv-unit`, `arcade-cabinet`, `pinball-table`, `planter-box`, `credenza`, `standing-table`, `side-cabinet`, `team-table`, `window-wide`, `feature-wall`, `project-board`);
  - `INTERIOR: Record<InteriorName, string>`, mapping each name to `/assets/office-look/interior-<name>.glb`;
  - `KIT_SCREEN = { x, y, z, w, h }`: the desk monitor's screen face, in the desk model's own units and axes (app +y is front). Task 6 uses it.

**Kit changes:**
- **Pieces kept from the snapshot kit:** sofa, coffee-table, rug, desk, chair, easel, server, whiteboard, chart-board, bookshelf, stool, plant-large, pendant, art-frame, coffee-counter, water-cooler, floor-lamp, side-table, fruit-bowl, clock, fridge, ottoman, neon-sign, snack-shelf, reception, key-board, chandelier, luggage-cart, suitcase, stanchion, rope, armchair and big-tv.
- **Snapshot pieces dropped:** those no plan piece uses (meeting-table, toolbox, wall-panel, wall-shelf, hanging-plant, desk-mat). Delete their builders.
- **Desk:** `build_desk` loses its `code` bars, and its `screen_face` uses a dark, non-emissive `screen` material. The app draws the lit panel, so unowned desks read as dark.
- **Whiteboard:** it gets sticky notes (small coloured quads) to match the Support board.
- **New builders** (`main` / `accent` / `accent2` / `rug` / `rug_border` materials wherever the spec's colour roles apply):
  - `low-shelf`: 0.45 deep, 3.6 long, 0.9 high;
  - `round-rug`: radius 2.35, a border ring;
  - `island`: 3.0 × 0.9 × 1.0, with an `accent2` body and a coffee machine and fruit bowl on top;
  - `tv-unit`: a 3.0 low cabinet, with the big-tv screen on it;
  - `arcade-cabinet`;
  - `pinball-table`: 0.7 × 1.8;
  - `planter-box`: 1.6 × 0.6, with shrubs;
  - `credenza`: 2.3 × 0.6;
  - `standing-table`: 1.9 × 0.9 × 1.05;
  - `side-cabinet`;
  - `team-table`: 2.6 × 1.2;
  - `window-wide`: 2.8 wide, 1.5 high, with a dusk gradient pane using the `glass` emissive look and a frame;
  - `feature-wall`: 4.8 × 2.0 panel, `rug_border` trim;
  - `project-board`: 2.3 wide, with coloured cards.

  Model each one on how it looks in the boards. Sizes are in tiles.

- [ ] **Step 1: Update `office-look-assets.test.ts`:**
  - every `INTERIOR` file exists;
  - each file is under 120 KB;
  - each standing piece's bounds sit on y = 0;
  - the tinted material names (`main`, `accent`, `accent2`, `rug`, `rug_border`) are present where the builder uses them. Check at least the sofa, chair, desk, island and rug;
  - `interior-desk.glb` has no mesh named `code`.
- [ ] **Step 2:** Run `pnpm --filter @agent-office/web test -- office-look-assets`. Expected: FAIL.
- [ ] **Step 3:** Implement the builders. Then run `pnpm art`, which writes into the worktree's `web/public/assets/office-look`. Commit only `interior-*.glb`, plus any look files `pnpm art` changed byte for byte from rebuilding. If unrelated GLBs change, revert them, unless they come from the `use_nodes` fix, in which case note it in the commit message.
- [ ] **Step 4:** Run the test and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: build the interior prop kit for the redesigned floors`.

### Task 6: Floor parts

**Files:**
- **Modify:** `web/src/office/scene/parts.ts`, `web/src/office/models.tsx`, `web/test/floor-parts.test.ts`.

**Interfaces:**
- **Consumes:** Tasks 1–5.
- **Produces:**

```ts
export interface PlacedPiece {
  name: InteriorName; x: number; y: number; yaw: number; tints: Record<string, string>;
  /** Rugs only: the footprint the model is stretched to (x by w, z by d); null keeps the model's own size. */
  size: { w: number; d: number } | null;
}
export interface PlacedWall { name: InteriorName; side: Side; x: number; y: number; yaw: number; along: number; bottom: number }
export interface FloorParts {
  floors: Array<{ x: number; y: number; w: number; h: number; color: string }>;   // the zone planes
  walls: WallBlock[];                     // unchanged near/far rule, coloured theme.wall
  wallColour: string;
  rugs: PlacedPiece[];
  pieces: PlacedPiece[];                  // every Piece plus each station's desk and chair, mapped to kit models
  wallPieces: PlacedWall[];               // only those on a far wall
  lift: Placed | null; liftLintel: Lintel | null;
  screens: Array<Placed & { agentId: number }>;   // occupied desks only
  lights: Array<Light & { colour: string }>;
  hiringDesk: Placed | null; board: Placed | null;
  theme: FloorTheme;
}
export function tintsFor(kind: PieceKind | 'rug' | WallKind, theme: FloorTheme): Record<string, string>;
export function floorParts(floor: FloorMap, opts: { turn: number }): FloorParts;
```

**Rules:**
- **Kind to model:** low-shelf→`low-shelf`, window-seat→`armchair`, team-table→`team-table`, tv-unit→`tv-unit`, arcade→`arcade-cabinet`, pinball→`pinball-table`, coffee-bar→`coffee-counter`, hiring-desk→`desk`, office-chair→`chair`, and `feature` per `theme.feature`:
  - `server` → two `server`, 0.52 left and right of centre;
  - `easel` → two `easel`, ±0.6;
  - `board` → `chart-board`;
  - `meeting` → `whiteboard`;
  - `shelf` → `bookshelf`.

  plant→`plant-large`. The rest map by name. Rect rugs use `rug` and round rugs `round-rug`, both with `size` = their area.
- **Wall kinds to models:** window→`window-wide`, art→`art-frame`, clock→`clock`, neon→`neon-sign`, feature-wall→`feature-wall`, key-board→`key-board`, project-board→`project-board`.
- **Light models:** pendant→`pendant`, floor-lamp→`floor-lamp`, chandelier→`chandelier`. They are drawn as models as well as light pools.
- **Old fields:** remove `FloorMap.coffee`, `water`, `sofas`, `plants`, `windows`, `work` and `breakCorner` once nothing reads them (grep to confirm).
- **Yaw:** `facingYaw(piece.facing)`.
- **Tints:** `tintsFor` gives every model `{ accent, accent2, rug, rug_border }` from the theme. It sets `main` = `theme.accent` for sofa, stool, armchair, window-seat and ottoman. It sets `main` = `theme.accent2` for desk, chair, office-chair, hiring-desk and island. Otherwise `main` is left untinted.
- **Stations:** the desk goes at the station desk's centre, yaw `facingYaw(facing === 'down' ? 'up' : 'down')`, so the monitor sits on the far side from the chair. The chair goes at `seat` when the station is owned. When unowned, it is tucked 0.3 tiles toward the desk.
- **Screens:** from `KIT_SCREEN`, rotated by the desk's yaw, for owned stations only.
- **Wall pieces:** kept only when their `side` is far (`!nearSides(turn).includes(side)`). This covers windows too. The lift rule is unchanged.
- **Lights:** pendants and lamps use warm `#ffd9a0`.

- [ ] **Step 1: Rewrite `floor-parts.test.ts` and keep its wall tests:** corners, the lintel, door tiles, and near/far walls. Add:
  - zone planes and colours for the Design theme: `floorWork` `#a97a50` on x 1–13;
  - every `DEPARTMENT_PLAN` piece is placed;
  - 12 desks and 12 chairs on a 3-agent floor, with 3 screens;
  - an unowned chair sits 0.3 tiles closer to its desk than an owned one;
  - the feature for each `FeatureProp` maps to the models and offsets above, and `meeting` gives `whiteboard`;
  - `tintsFor('sofa', design)` gives `main: '#e8c39a'`, and `tintsFor('chair', design)` gives `main: '#2f6f6a'`;
  - **Review Focus 3:** at turns 0–3, `wallPieces` hold only far-side pieces. At turn 0 there are three windows. At the turn where north is near, there are no windows and no lift;
  - the lobby has reception, the hiring desk, `board` at the credenza and the chandelier light.
- [ ] **Step 2:** Run `pnpm --filter @agent-office/web test -- floor-parts`. Expected: FAIL.
- [ ] **Step 3:** Implement `parts.ts`. In `models.tsx`:
  - load the `INTERIOR` models alongside the existing ones;
  - add the optional `tints` argument to `prepareModel` and `usePrepared` (see the snapshot's diff: clone a material whose `name` is in `tints` and set its colour);
  - cache prepared models per (model, tints).
- [ ] **Step 4:** Run `pnpm --filter @agent-office/web test` and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: place the redesigned floors' pieces in their theme`.

### Task 7: Drawing the floors

**Files:**
- **Modify:**
  - `web/src/office/scene/Floor.tsx`, `Screens.tsx`;
  - `web/src/office/OfficeMap.tsx` (props only);
  - `web/src/office/hit.ts`, `Labels.tsx`;
  - `web/src/office/art.ts`: drop `FURNITURE` entries no component uses any more, and their test lines in `art.test.ts`;
  - `web/test/hit.test.ts`, `labels.test.ts`.

**Interfaces:**
- **Consumes:** `FloorParts` from Task 6.

**What to draw:**
- **`Floor.tsx`:**
  - zone planes;
  - walls in `wallColour`;
  - rugs, pieces and wall pieces, each through `Single`/`Repeated` with a `usePrepared(model, 1, undefined, tints)` per distinct (name, tints);
  - the lift door as today;
  - the existing `LightPools` fed from `lights`: one warm pool per light, no real-time light per pendant;
  - pendants, lamps and the chandelier as models.
- **`Screens.tsx`:** places panels from `parts.screens` using `KIT_SCREEN`.
- **`hit.ts` and `Labels.tsx`:** read `hiringDesk` and `projectBoard` as before. Only the label anchor heights may need adjusting to the new models.

- [ ] **Step 1: Tests:**
  - in `hit.test.ts` (**Review Focus 5**), a lobby click on tile (4, 4) gives `{ kind: 'hiring' }`, a click on (19, 1) gives `{ kind: 'board' }`, and a click on (11, 8), the runner, gives neither;
  - in `labels.test.ts`, update the expected desk label anchors to `desk.seat`.
- [ ] **Step 2:** Run the tests. Expected: FAIL, then implement until they PASS.
- [ ] **Step 3:** Run `pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 4:** Commit `feat: draw the redesigned lobby and department floors`.

### Task 8: Browser tests and visual parity

**Files:**
- **Modify:** `web/e2e/office.spec.ts` (only where it pins old positions).
- **Create:** `docs/superpowers/specs/2026-12-13-floors-redesign/app-*.png`.

- [ ] **Step 1:** Take the E2E lock and run `pnpm test:e2e`. Fix the tests that pin moved positions (hiring desk, board, spots, desk count). Fix the app for any other failure. Expected: all pass. Release the lock.
- [ ] **Step 2: Parity screenshots.** With `pnpm dev` and the fake engine, from e2e `helpers.ts`, set up each board's scene:
  - Lobby;
  - a "Design" department with six hires;
  - a "Support" department with one hire;
  - the Design floor at turns 0–3.

  Screenshot each at 1520 × 940, matching the board's framing as closely as the camera allows. Save each as `app-<board>.png` next to the board.
- [ ] **Step 3: Compare.** Go through each board against its screenshot, piece by piece (the zone tables in the spec). Every piece on the board must be present, in the same place, in the theme colour. Fix each difference in `floorPlan.ts` or the kit, then re-shoot. Note any difference kept on purpose for the PR, with its reason.
- [ ] **Step 4:** Run `pnpm typecheck && pnpm test`, then take the lock and run `pnpm test:e2e`. Expected: all green.
- [ ] **Step 5:** Commit `test: browser tests and parity shots for the floors redesign`.

### Task 9: Finish

- [ ] **Step 1: Privacy scan.** Run `git diff origin/develop --stat` and grep the branch diff for personal names, emails, `/Users/` and `/Volumes/`. Expected: none.
- [ ] **Step 2:** Update `art/blender/README.md` with the interior kit: what it builds and how the tints work.
- [ ] **Step 3:** Push, then open the PR into `develop` with the parity screenshots and any listed differences. Ask the owner to review. Closing #30 as superseded waits for the owner's yes.
