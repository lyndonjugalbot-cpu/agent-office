# Floors redesign 2, PR A: groundwork, Academic, Design and Engineering — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each department its own floor plan, chosen by division, with four-way desks, the four new themes, and
the first three boards built: Academic, Design and Engineering.

**Architecture:**
- **Plans:** a plan registry (`web/src/office/plans/`) maps a division slug to a `FloorPlan`. `layoutBuilding` asks it
  for each department floor, and divisions without a board keep `DEPARTMENT_PLAN`.
- **Stations:** they gain any facing, a fractional desk area, a desk model and a screen count. `scene/parts.ts` and
  `Screens.tsx` draw from those.
- **Themes:** chosen by division first.
- **Models:** the new ones come from `art/blender/interior.py` like the current kit.

**Tech Stack:** TypeScript, React 19, React Three Fiber/three.js, Zustand, Vitest, Playwright, Blender 5.3.

**Spec:** `docs/superpowers/specs/2026-12-14-floors-redesign-2-design.md`. Its per-floor data files are
`docs/superpowers/specs/2026-12-14-floors-redesign-2/floors/<division>.md` and they are binding. Each floor task
transcribes its file's sections 1 to 8 into data.

## Global Constraints

- **Boards win:** the boards in `2026-12-14-floors-redesign-2/` are the authority. Where a board's drawing and its
  caption disagree, the drawing wins. The spec's "Rulings" section stands.
- **Shell:** floors are 22 × 15, the lift door is at (17, 0) on every floor, and there are twelve stations numbered 1 to
  12 on every floor, owned or not.
- **Facing:** a station faces `'up' | 'down' | 'left' | 'right'`.
- **Desk models:** `desk` (existing), `reading-desk`, `bench-desk`, `trading-desk`, `battle-desk`, `clinic-desk`,
  `lab-bench`, `console-desk`. Screens per desk: 1 or 2.
- **Theme by division:**
  - academic → `academic`;
  - design → `design`;
  - engineering → `engineering`;
  - finance → `finance`;
  - game-development → `gamedev`;
  - healthcare → `healthcare`;
  - marketing → `marketing`;
  - paid-media → `paidmedia`;
  - support → `support`.
  - Other divisions fall back to today's word matching.
- **New themes** (wall, floorWork, floorBreak, corridor, rug, rugBorder, accent, accent2; then art):
  - `academic`: `#2f4a3c #7a5a3a #6e5034 #5f442b #6a2a2a #c9a24a #c9a24a #7a2f2f`; art `#c9a24a #7a2f2f #5b8db8 #e8c39a`
  - `gamedev`: `#2a1f4a #40395e #352f52 #2b2646 #1f1a38 #a855f7 #22d3ee #f0409a`; art `#22d3ee #f0409a #a855f7 #facc15`
  - `healthcare`: `#bfd8d2 #d9dfe0 #c8d4d6 #a9c4c4 #3f8f8a #e6f2ef #2a9d8f #e76f6f`; art `#2a9d8f #e76f6f #e9c46a #a8dadc`
  - `paidmedia`: `#30343f #6b5a48 #5f4f3f #514335 #23262f #f5b63a #f5b63a #e5533d`; art `#f5b63a #e5533d #67e8f9 #a3e635`
- **Spot kinds:** existing kinds stay. New generic kinds are `stand` and `sit`; the spot `id` names the place.
- **New wall kinds:** `blackboard`, `swatch-wall`, `pin-board`, `build-wall`, `sprint-board`, `screen`, `ticker-tape`,
  `vault-door`, `first-aid-sign`, `wall-cabinet`, `backdrop`, `foam-panel`, `on-air-sign`. They hang on the north and
  west walls only.
- **Models:** compressed `.glb`, each ≤ 120 KB. They use the tinted slots (`main`, `accent`, `accent2`, `rug`,
  `rug_border`) only as the floor file says. No untinted `main`.
- **Public repo:** no personal names, emails, local paths or the design file's link in anything committed.
- **Workflow:**
  - branch `feature/floors-redesign-2a` from `develop`, after spec PR #36 has merged;
  - PR into `develop`;
  - merge only on the owner's yes.

## Review Focus

1. **Beside spots for sideways desks:** a colleague visiting a left- or right-facing desk must stand on a walkable tile
   beside the chair, not inside the desk or a wall (Task 1 pins it).
2. **Overflow floors:** "Engineering 2" must use the Engineering plan and theme, and its twelve stations must work
   (Task 2 pins it).
3. **Theme words:** "Game Development" and "Paid Media" must take their own themes, while a division like "Product"
   still takes today's word-matched theme (Task 3 pins it).
4. **Reachability:** every chair tile and spot tile on every registered plan must be reachable from the lift door
   (Task 2's generic test, run for each floor in Tasks 6 to 8).
5. **Two-screen desks:** both screens light and dim with their owner, and an unowned desk's screens stay dark
   (Task 1 pins it).

---

### Task 1: Four-way stations, desk models and screen counts

**Files:**
- Modify: `web/src/office/floorPlan.ts`, `web/src/office/layout.ts`, `web/src/office/scene/parts.ts`,
  `web/src/office/scene/Screens.tsx`
- Test: `web/test/floor-parts.test.ts`, `web/test/layout.test.ts`

**Interfaces:**
- Produces:
  - `export type DeskModel = 'desk' | 'reading-desk' | 'bench-desk' | 'trading-desk' | 'battle-desk' | 'clinic-desk' | 'lab-bench' | 'console-desk'`
  - `StationPlan` becomes `{ number; deskArea: Area; desk: TileRect; chair: Pt; seat: {x,y}; facing: Facing; model: DeskModel; screens: 1 | 2 }`.
    `desk` is the bounding rect of `coveredTiles(deskArea)`.
  - `export function station(number, deskArea: Area, facing: Facing, chair: Pt, seat: {x,y}, model: DeskModel = 'desk', screens: 1 | 2 = 1): StationPlan`,
    which fills `desk`.
  - `DEPARTMENT_PLAN` stations are rebuilt with `station(...)` and have the same values as today.
  - `FloorParts.screens` entries gain `key: string` (`${agentId}:${k}`), one per screen. Two screens sit ±0.4 along
    the desk's long side.
  - `export function besideTile(f: FloorMap, s: { chair: Pt; facing: Facing }): Pt | null`. It is the first walkable
    of the chair's two neighbours across the facing (for up and down: x+1, then x−1; for left and right: y+1, then
    y−1), else null, in which case there is no beside spot.

- [ ] **Step 1: Write the failing tests.**
  - `floor-parts.test.ts`:
    - a `right`-facing station draws its desk model at its `deskArea` centre with yaw `facingYaw('left')`, and its
      chair at its seat;
    - an unowned `left`-facing station's chair is tucked +x by `TUCK`;
    - a 2-screen owned station gives two screens with keys `7:0` and `7:1`, 0.8 apart;
    - an unowned one gives none.
  - `layout.test.ts`:
    - the shared-plan floor is unchanged (twelve stations, same desks and chairs as before);
    - `besideTile` for a `left` station whose y+1 neighbour is furniture returns the y−1 tile.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/floor-parts.test.ts test/layout.test.ts`. Expected: FAIL
  (`station` not exported).
- [ ] **Step 3: Implement.**
  - **Facing:** in `parts.ts`, `opposite` covers all four facings and the tuck moves along the facing axis.
  - **Desk model:** `stationPieces` draws `s.model` at `centre(s.deskArea)`. The chair stays the existing `chair`
    model; a floor file's `office-chair` tint applies through `tintsFor('chair')`.
  - **Screens:** `screenOf` returns `s.screens` entries.
  - **Beside spots:** `layout.ts` uses `besideTile` for the beside spot.
- [ ] **Step 4: Run** the same tests, then `pnpm --filter web test` and `pnpm typecheck`. Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat: stations face four ways and name their desk model and screens`.

### Task 2: The plan registry

**Files:**
- Create: `web/src/office/plans/index.ts`
- Modify: `web/src/office/layout.ts` (`departmentFloor`)
- Test: `web/test/plans.test.ts` (new)

**Interfaces:**
- Consumes: `StationPlan`, `station()` (Task 1).
- Produces:
  - `export const PLANS: Readonly<Record<string, FloorPlan>>`, empty here, filled by Tasks 6 to 8;
  - `export function planFor(division: string | null): FloorPlan`, which returns `PLANS[division]` or
    `DEPARTMENT_PLAN`;
  - `export function checkPlan(plan: FloorPlan): string[]`, a list of problems (empty when sound). It checks:
    - twelve stations numbered 1 to 12;
    - every chair and spot tile walkable and reachable from (17, 1) through walkable tiles;
    - no two blocking pieces on one tile, and none on a desk or chair tile;
    - nothing outside the inner floor (1 to 20, 1 to 13);
    - no wall piece on `south` or `east`.
  - `departmentFloor` uses `planFor(base.division)`.

- [ ] **Step 1: Write the failing tests** in `plans.test.ts`:
  - `planFor('product')` and `planFor(null)` are `DEPARTMENT_PLAN`;
  - `checkPlan(DEPARTMENT_PLAN)` is `[]`;
  - a copy with one chair moved onto a shelf's tile gives one problem naming station number;
  - a building with an `engineering` department of 13 agents has floors `engineering` and `engineering:2`, both
    using `planFor('engineering')`;
  - a parametrised test runs `checkPlan` over every entry of `PLANS` (no cases yet, so it passes once Tasks 6 to 8
    add plans).
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/plans.test.ts`. Expected: FAIL (`plans/index` missing).
- [ ] **Step 3: Implement** `plans/index.ts` and wire `departmentFloor`. Put the reachability BFS in `checkPlan`,
  reusing `walkable` from `tiles.ts` if it exists, otherwise a local one over the plan's own blocking tiles.
- [ ] **Step 4: Run** the test, then `pnpm --filter web test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: each department floor takes its division's plan`.

### Task 3: Themes by division, and the four new themes

**Files:**
- Modify: `web/src/office/theme.ts`
- Test: `web/test/theme.test.ts`

**Interfaces:**
- Produces:
  - `export const DIVISION_THEME: Readonly<Record<string, string>>` (slug → theme name, from Global Constraints);
  - `THEMES` gains `academic`, `gamedev`, `healthcare` and `paidmedia`;
  - `themeFor` tries `DIVISION_THEME[floor.division]` before the word match.
  - `FeatureProp` and `feature` are unchanged; the new floors draw their pieces explicitly.

- [ ] **Step 1: Write the failing tests:**
  - `themeFor({kind:'department', division:'game-development', label:'Game Development', color:'#000'}).name` is
    `gamedev`;
  - `paid-media` → `paidmedia`, `academic` → `academic`, `healthcare` → `healthcare`;
  - `{division:'product', label:'Product'}` still gets `product`;
  - each new theme's eight swatches equal the Global Constraints values in order.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/theme.test.ts`. Expected: FAIL on `gamedev`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat: themes chosen by division, with Academic, Game Dev, Healthcare and Paid Media`.

### Task 4: The shared models and PR A's models

**Files:**
- Modify: `art/blender/interior.py`, `art/blender/README.md` (its `interior.py` row), `web/src/office/art.ts`
  (`INTERIOR_NAMES`)
- Regenerate: `web/public/assets/office-look/interior-*.glb` for the new names only (use `INTERIOR_ONLY=`)
- Test: `web/test/office-look-assets.test.ts`

**Interfaces:**
- Consumes: the desk model names (Task 1).
- Produces: `INTERIOR_NAMES` gains the names below; one `interior-<name>.glb` per new name. Each origin is the centre of its footprint on the floor, with the
  front at +y. Wall pieces have their origin at bottom centre on the wall face. Sizes come from each floor file's
  pieces table.

The models, each from its floor file's section 7 and its board:
- **Shared:** `glass-wall` (a 1-tile panel, scaled along its run by the app's `size`), `beanbag`, `wall-screen`.
- **Academic:** `reading-desk`, `banker-lamp`, `lectern`, `lecture-bench`, `globe`, `library-ladder`,
  `wall-blackboard`.
- **Design:** `plotter`, `paper-roll-rack`, `easel`, `cutting-table`, `desk-divider`, `wall-swatch-wall`,
  `wall-pin-board`.
- **Engineering:** `bench-desk` (two screens), `server-rack`, `ping-pong-table`, `whiteboard`, `maker-bench`,
  `drinks-cooler`, `wall-build-wall`, `wall-sprint-board`.

- [ ] **Step 1: Write the failing test:** the asset test already checks every `INTERIOR_NAMES` file exists, is
  ≤ 120 KB, and has no untinted `main`. Add: each desk model's footprint matches its floor file's desk area within
  0.08, and `glass-wall` is 1 tile long.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/office-look-assets.test.ts`. Expected: FAIL (files missing).
- [ ] **Step 3: Build** the models in `interior.py`. Run
  `INTERIOR_ONLY=<the names above, comma-separated> pnpm art`.
- [ ] **Step 4: Run** the asset test. Expected: PASS.
- [ ] **Step 5: Commit** `feat: interior models for Academic, Design, Engineering and the shared kit`.

### Task 5: Generic wander spots and new piece and wall kinds

**Files:**
- Modify: `web/src/office/floorPlan.ts` (`SpotKind`, `PieceKind`, `WallKind`), `web/src/office/scene/parts.ts`
  (`MODEL`, `WALL_MODEL`, the tint sets)
- Test: `web/test/floor-parts.test.ts`, `web/test/wander.test.ts`

**Interfaces:**
- Produces:
  - **`SpotKind`** gains `'stand' | 'sit'`. Wander picks them like any other spot.
  - **`PieceKind`** gains every new piece kind listed for Academic, Design and Engineering in the spec's "New models".
    Each maps to the `InteriorName` of the same name. Later PRs add their own.
  - **`WallKind`** gains the six PR A uses: `blackboard`, `swatch-wall`, `pin-board`, `build-wall`, `sprint-board`
    and `screen`. `WALL_MODEL` maps each to `wall-<kind>`. PRs B and C add the other seven with their models.
  - Consumes the model names Task 4 added to `INTERIOR_NAMES`.
  - **Tint sets:** `MAIN_IS_ACCENT` gains `beanbag`, `lecture-bench` and `pouf`. `MAIN_IS_ACCENT2` gains every desk
    model.

- [ ] **Step 1: Write the failing tests:**
  - `wander.test.ts`: a walker on a floor whose only free spot is `{kind:'stand', id:'gong'}` goes there;
  - `floor-parts.test.ts`: a `{kind:'blackboard', side:'north'}` wall piece places `wall-blackboard`, and a
    `lectern` piece places `lectern`.
- [ ] **Step 2: Run** them. Expected: FAIL on the types and the unknown kinds.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test` and `pnpm typecheck`. Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat: generic wander spots and the new piece and wall kinds`.

### Tasks 6, 7, 8: The Academic, Design and Engineering floors

The three tasks have the same shape. Each owns one file:
- Task 6: `web/src/office/plans/academic.ts` from `floors/academic.md`.
- Task 7: `plans/design.ts` from `floors/design.md`.
- Task 8: `plans/engineering.ts` from `floors/engineering.md`.

**Files:**
- Create: `web/src/office/plans/<division>.ts`
- Modify: `web/src/office/plans/index.ts` (register it)
- Test: `web/test/plans.test.ts`

**Interfaces:**
- Consumes: `station()`, `FloorPlan`, the new kinds (Tasks 1 and 5), the models (Task 4).
- Produces: `export const ACADEMIC_PLAN: FloorPlan` (or `DESIGN_PLAN`, `ENGINEERING_PLAN`), registered under its
  slug.

- [ ] **Step 1: Write the failing tests:**
  - **Desks:** the floor's twelve `deskArea`s, facings, chair tiles, seats, models and screen counts equal the floor
    file's section 1 table, row by row.
  - **Spots:** its spot ids equal section 6's.
  - **Lights:** its light count equals section 4's.
  - **Checks:** `checkPlan` gives `[]`.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/plans.test.ts`. Expected: FAIL (plan missing).
- [ ] **Step 3: Transcribe** sections 1 to 6 into the plan.
  - **Pieces:** every piece row becomes a `piece(...)`, keeping its area, facing, blocks and tint. A row marked
    "approx" uses its given value.
  - **Wall:** wall pieces only on `north` and `west`.
  - **Data only:** no logic in these files beyond the helpers from `floorPlan.ts`.
  - **Section 9 doubts:** each floor file's doubts were ruled on in the spec ("Rulings"). Follow those rulings. Where
    a doubt has no ruling, take the floor file's own choice, and ledger it as a ruling for the PR description.
- [ ] **Step 4: Run** the test, then `pnpm --filter web test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the Academic floor` (or `the Design floor`, `the Engineering floor`).

### Task 9: Parity, quarter turns, budgets and the full suite

**Files:**
- Modify: whichever of Tasks 5 to 8's files the parity pass corrects
- Test: the full suites

- [ ] **Step 1:** Run `pnpm typecheck`, `pnpm test` and the full browser suite with the local Chrome config, holding
  the e2e lock. Expected: all pass.
- [ ] **Step 2: Parity.**
  - For Academic, Design and Engineering, screenshot the floor with twelve agents (hire up to twelve in a test
    office, never the owner's real data) at the board's view, turn and theme.
  - Set each beside `01-academic.png`, `02-design.png` and `03-engineering.png`.
  - Compare piece by piece. Fix each difference, or list it as kept with why.
- [ ] **Step 3: Quarter turns.** Screenshot Engineering at all four turns against `10-quarter-turns.png`'s rule:
  pieces hung on the near walls drop.
- [ ] **Step 4: Frame rate.** The busiest of the three floors holds 60 fps with twelve agents working, measured as in
  redesign 1.
- [ ] **Step 5: Commit** fixes as `fix: floors redesign 2 parity (A)`. Then run the final review of the whole branch
  with a fresh reviewer and open the PR into `develop`. The PR lists the kept differences and rulings, says the six
  other departments now have their board themes on the shared plan until PRs B and C, and asks the owner to review.
