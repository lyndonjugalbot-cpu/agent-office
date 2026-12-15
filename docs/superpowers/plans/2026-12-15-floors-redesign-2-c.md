# Floors redesign 2, PR C: Marketing, Paid Media and Support — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Marketing campaign studio, the Paid Media broadcast control room and the Support call-centre help desk from their boards, completing all nine redesigned department floors.

**Architecture:**
- **Already there from PRs A and B:** the plan registry (`web/src/office/plans/`), four-way stations with desk models and screen counts, `stand`/`sit` spots, theme by division (including `marketing`, `paidmedia` and `support`), hex and accent tints (`inColour`, `inAccent`, `inAccent2`), neon shapes (`neon-heart`, etc.), `desk-lamp`, and the shared models `glass-wall`, `beanbag` and `wall-screen`.
- **This PR adds:**
  - the 23 new models these three floors need, built in `art/blender/interior.py`;
  - the new piece kinds, wall kinds, `'arrow'` neon shape, `STRETCHED` support for `cubicle-panel`, `MAIN_IS_ACCENT` support for `pouf`, and wiring `DESK_MODEL['console-desk']` to `'console-desk'`;
  - one plan file per floor, transcribed from its floor file (`marketing.ts`, `paid-media.ts`, `support.ts`).

**Tech Stack:** TypeScript, React 19, React Three Fiber/three.js, Vitest, Playwright, Blender.

**Spec:** `docs/superpowers/specs/2026-12-14-floors-redesign-2-design.md`.
- Its floor files are binding: `docs/superpowers/specs/2026-12-14-floors-redesign-2/floors/marketing.md`, `paid-media.md` and `support.md`.
- Their boards are `07-marketing.png`, `08-paid-media.png` and `09-support.png`.
- PR A (`docs/superpowers/plans/2026-12-14-floors-redesign-2-a.md`) and PR B (`docs/superpowers/plans/2026-12-14-floors-redesign-2-b.md`) establish the patterns this plan follows.

## Global Constraints

- **Boards win:** the boards are the authority. Where a board's drawing and its caption disagree, the drawing wins. The spec's "Rulings on the boards' open points" stand.
- **Shell:** floors are 22 × 15, the lift door is at (17, 0), and there are twelve stations numbered 1 to 12.
- **Slugs and names:**
  - `marketing` → `MARKETING_PLAN` in `web/src/office/plans/marketing.ts`;
  - `paid-media` → `PAID_MEDIA_PLAN` in `web/src/office/plans/paid-media.ts`;
  - `support` → `SUPPORT_PLAN` in `web/src/office/plans/support.ts`.
- **New models** (23 compressed `.glb` files, each ≤ 120 KB):
  - **Marketing (10):** `stage`, `mic-stand`, `photo-sweep`, `softbox`, `camera-tripod`, `prop-stand`, `brainstorm-board`, `pouf`, `wall-backdrop`, `neon-arrow`.
  - **Paid Media (8):** `console-desk` (1.92 × 0.92, chair side +y), `console-end`, `broadcast-desk`, `vending-fridge`, `light-box`, `supervisor-rail`, `wall-foam-panel`, `wall-on-air-sign`.
  - **Support (5):** `cubicle-panel` (1.0 × 0.05 × 1.30, stretched by the app), `status-light`, `quiet-booth`, `gong`, `help-bar`.
- **Material slots:**
  - `pouf` carries its colour on `main` (in `MAIN_IS_ACCENT`); every other new model uses only `accent`, `accent2`, `rug`, `rug_border` or fixed materials (no untinted `main`).
  - `console-desk` draws its two monitors dark (`screen_off`) so the app lights owned desks' screens.
- **Fixed colours** (approx; parity check may adjust):
  - Marketing cyan pouf: `#38c4e8`;
  - Support pink beanbag: `#e07a9a`.
- **Public repo:** nothing committed may contain personal names, emails, local paths or claude.ai links.
- **Workflow:** branch `feature/floors-redesign-2c` from `develop`, PR into `develop`, merge only on the owner's yes.

## Rulings made in this plan

These settle the floor files' open points (their section 9) that the spec doesn't. The PR description repeats them.

1. **Supervisors' rail is its own model (`supervisor-rail`):** Paid Media's 6.0 × 0.70 dark counter with a cyan monitor is built as `supervisor-rail` instead of stretching the Lobby's wooden `standing-table`.
2. **Marketing neon signs:** the north-wall gold trend-arrow uses a new `arrow` neon shape (`neon-arrow`); the west-wall pink heart reuses PR B's `neon-heart`.
3. **Marketing pinwheel chair tiles:** the desks sit on a 0.44 offset, so `floor(seat)` overlaps the desk's edge tile on `down` and `right` desks. Following the spec ("where the plan's chair straddles a tile edge, the tile outside the desk"), each chair tile is the integer walkable tile just outside the desk on the chair's side, while `seat` keeps the floor file's exact point.
4. **Paid Media wall of screens:** the north wall's "ten live dashboards" are placed as 5 columns × 2 stacked `screen` wall pieces (bottom row `0.45–1.28`, top row `1.35–2.18`), plus the two wide `screen` pieces on the west wall.
5. **Paid Media on-air booth glass & reachability:** the west glass wall (`18.00, 1.00, 0.14, 3.10`) is added beside the plan's front glass (`18.16, 4.23, 1.28, 0.14`), leaving the front-right door open. The `broadcast-desk` is `18.55, 2.30, 1.90, 0.70` (0.10 narrower than 2.00) so tile `(20, 2)` stays walkable and both `on-air` and `on-air-guest` are reachable through the door.
6. **Support cubicle panels, status lights and desk lamps:**
   - `cubicle-panel` (stretched along its run) and `status-light` (mounted on top of each west panel) use `blocks: null` so they don't collide on the 1-tile grid with the desks they hug or block the 1-tile cubicle aisles; the desks themselves block walking through cubicles.
   - Each cubicle's chair tile is the walkable aisle tile east of its desk (for columns 2–4 where `floor(seat.x)` lands on the desk's tile, one tile east), keeping the floor file's exact `seat` point.
   - One amber `desk-lamp` (`blocks: null`, reusing PR B's model whose `accent` shade is amber on Support) sits on each of the 12 cubicle desks.
7. **Wander spot kinds:** floor-file new kinds (`stage`, `board`, `photo`, `screens`, `rail`, `booth`, `lightbox`, `help-bar`, `gong`) map to `stand`, or `sit` when the row has a seat; existing kinds (`water`, `coffee`, `lounge`, `tv`, `window`) stay as they are.
8. **Softbox and on-air-sign glows:** both carry emissive materials (`glow_warm`, `glow_red`) in their models without extra `Light` entries (same pattern as Game Development's neon signs).

## Review Focus

1. **All eight `DeskModel`s map to their own model:** `console-desk` now maps to `'console-desk'` in `DESK_MODEL`, leaving zero fallback-to-`'desk'` entries (Task 2 pins it).
2. **No untinted `main` on any PR C model:** every PR C model except `pouf` has no `main` material, and `pouf` is in `MAIN_IS_ACCENT` (Tasks 1 & 2 pin it).
3. **Console desk monitors match `SCREEN_GAP`:** `console-desk` has two `screen_off` monitors at `x = -0.7` and `0.1`, and Paid Media stations have `screens: 2` so owned desks light both screens (Tasks 1 & 4 pin it).
4. **Stretched `cubicle-panel` keeps its proportions and doesn't block aisles:** `cubicle-panel` is 1.0 × 0.05 along x, in `STRETCHED`, and placed with `blocks: null` so all 12 Support chairs are reachable from the lift (Tasks 1, 2 & 5 pin it).
5. **Paid Media on-air booth reachability:** both `on-air` (at `(19, 1)`) and `on-air-guest` (at `(20, 3)`) are reachable from the lift around the booth glass and broadcast desk (Task 4's `checkPlan` pins it).

---

### Task 1: The 23 PR C models

**Files:**
- Modify:
  - `art/blender/interior.py`
  - `art/blender/README.md` (update its `interior.py` row)
  - `web/src/office/art.ts` (`INTERIOR_NAMES`)
- Regenerate: `web/public/assets/office-look/interior-<name>.glb` for the 23 new names only, using `INTERIOR_ONLY=`.
- Test: `web/test/office-look-assets.test.ts`

**Interfaces:**
- Produces: `INTERIOR_NAMES` gains all 23 PR C names listed in Global Constraints "New models", and each has a compressed `interior-<name>.glb` ≤ 120 KB.
- **Origins:** floor pieces centred on their footprint, front at +y, bottom at z = 0 (`status-light` stands at z = 0 with its post rising to 1.40, or rests at z = 0). Wall pieces (`wall-backdrop`, `wall-foam-panel`, `wall-on-air-sign`, `neon-arrow`) have bottom centre on the wall face (added to `HUNG` in the asset test).
- **Sizes & materials:**
  - `stage`: 6.0 × 2.0 × 0.30, `rug` top + dark purple sides.
  - `mic-stand`: 0.28 × 0.28 × 1.5, fixed `dark` + `steel`.
  - `photo-sweep`: 2.7 × 2.3 × 0.02, `accent2`.
  - `softbox`: 0.70 × 0.30 × 1.8, `dark` stand & hood, `glow_warm` front face (+y).
  - `camera-tripod`: 0.28 × 0.34 × 1.3, `dark` + `steel`.
  - `prop-stand`: 0.40 × 0.40 × 0.6, `dark` base + `steel_grey` post.
  - `brainstorm-board`: 3.2 × 0.18 × 1.7, `white` board, `steel` frame/legs, sticky notes in `accent`, `accent2`, `book(...)`.
  - `pouf`: 0.84 × 0.84 × 0.6, stacked rounded cushion on `main`.
  - `wall-backdrop`: 2.7 × 0.1 × 2.2, `steel` roller bar at top, `accent2` hanging sheet to z = 0.
  - `neon-arrow`: ~0.9 × 0.6 gold (`#facc15`) emissive trend-arrow outline.
  - `console-desk`: 1.92 × 0.92 × 0.80, `black_matte` body, `accent` strip along +y front edge, two `desk_monitor`s at `x = -0.7` and `0.1` (`screen_off`), keyboard.
  - `console-end`: 0.40 × 0.92 × 0.80, `black_matte` end panel with `accent` front strip.
  - `broadcast-desk`: 2.00 × 0.70 × 0.95, `black_matte` counter, small mic + warm desk lamp on top.
  - `vending-fridge`: 0.84 × 0.77 × 1.7, `wood_dark` cabinet, `glow_amber` backlit glass door, bottles inside, `accent` trim.
  - `light-box`: 1.20 × 0.23 × 1.9, `dark` frame, `accent` faces on both +y and -y with `accent2` / `glow_cyan` / `glow_green` colour blocks.
  - `supervisor-rail`: 6.0 × 0.70 × 1.05, `black_matte` long counter & legs, one `screen` cyan monitor + papers on top.
  - `wall-foam-panel`: 2.2 × 0.1 × 1.45, grid of acoustic foam tiles in two dark greys.
  - `wall-on-air-sign`: 0.9 × 0.1 × 0.3, `dark` housing with `glow_red` emissive bar and `accent2` rim.
  - `cubicle-panel`: 1.0 × 0.05 × 1.30, `rug` felt body with `panel_grey` top cap.
  - `status-light`: 0.12 × 0.12 × 1.40, `dark` slim post with `glow_green` orb at top.
  - `quiet-booth`: 1.02 × 1.10 × 1.9, `rug` felt walls (back & sides, open +y), `dark` flat roof, `glow_warm` ceiling strip, `accent2` seat inside.
  - `gong`: 1.12 × 0.08 × 1.4, `wood_dark` frame (two posts + top bar) with `accent` brass disc hung in the middle.
  - `help-bar`: 4.40 × 0.87 × 1.05, `laminate` top, `accent2` front panel, `accent` front sign, dark monitor, small plant and `accent` bell on top.

- [ ] **Step 1: Write the failing tests** in `web/test/office-look-assets.test.ts`:
  - Add `wall-backdrop`, `wall-foam-panel`, `wall-on-air-sign`, `neon-arrow` to `HUNG`.
  - Add `PR_C` list of all 23 names and assert `NAMES` contains `PR_C`.
  - Assert `console-desk` fills 1.92 × 0.92 (tol 0.08), has `screen_off` and `accent`, and has no `main`.
  - Assert `cubicle-panel` is 1.0 × 0.05 (tol 0.05) and `stage` is 6.0 × 2.0 (tol 0.08), `supervisor-rail` is 6.0 × 0.70 (tol 0.08), `help-bar` is 4.40 × 0.87 (tol 0.08).
  - Assert PR C tint slots (`pouf` → `['main']`, `stage` → `['rug']`, `photo-sweep` → `['accent2']`, `wall-backdrop` → `['accent2']`, `console-desk` → `['accent']`, `console-end` → `['accent']`, `light-box` → `['accent', 'accent2']`, `cubicle-panel` → `['rug']`, `quiet-booth` → `['rug', 'accent2']`, `gong` → `['accent']`, `help-bar` → `['accent', 'accent2']`, `wall-on-air-sign` → `['accent2']`).
  - Assert every PR C model except `pouf` has no `main` material.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web vitest run test/office-look-assets.test.ts`. Expected: FAIL (names/files missing).
- [ ] **Step 3: Add the 23 names to `web/src/office/art.ts`, build the 23 models in `art/blender/interior.py`, update `art/blender/README.md`, and run `INTERIOR_ONLY=<23 names> pnpm art`.**
- [ ] **Step 4: Run** `pnpm --filter @agent-office/web vitest run test/office-look-assets.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: interior models for Marketing, Paid Media and Support`.

---

### Task 2: PR C piece kinds, wall kinds, neon arrow, stretched cubicle panel and console desk wiring

**Files:**
- Modify:
  - `web/src/office/floorPlan.ts` (`PieceKind`, `WallKind`, `NeonShape`)
  - `web/src/office/scene/parts.ts` (`WALL_MODEL`, `STRETCHED`, `MAIN_IS_ACCENT`, `DESK_MODEL`)
- Test: `web/test/floor-parts.test.ts`

**Interfaces:**
- Consumes: the 23 model names from Task 1.
- Produces:
  - `PieceKind` gains:
    - `'stage' | 'mic-stand' | 'photo-sweep' | 'softbox' | 'camera-tripod' | 'prop-stand' | 'brainstorm-board' | 'pouf'`
    - `'console-end' | 'broadcast-desk' | 'vending-fridge' | 'light-box' | 'supervisor-rail'`
    - `'cubicle-panel' | 'status-light' | 'quiet-booth' | 'gong' | 'help-bar'`
  - `WallKind` gains `'backdrop' | 'foam-panel' | 'on-air-sign'`, mapped in `WALL_MODEL` to `'wall-backdrop'`, `'wall-foam-panel'`, `'wall-on-air-sign'`.
  - `NeonShape` gains `'arrow'`.
  - `STRETCHED` gains `'cubicle-panel'`.
  - `MAIN_IS_ACCENT` gains `'pouf'`.
  - `DESK_MODEL['console-desk']` changes from `'desk'` to `'console-desk'`.

- [ ] **Step 1: Write the failing tests** in `web/test/floor-parts.test.ts` (`describe('PR C: ...')`):
  - `console-desk` station draws `'console-desk'` (not `'desk'`), with `'chair'` in `theme.accent2` and 2 screens when owned.
  - `pouf` defaults to `theme.accent`, `inAccent2` draws `theme.accent2`, `inColour(..., '#38c4e8')` draws `'#38c4e8'`.
  - `cubicle-panel` stretches along its run (`area(2.05, 2.6, 1.45, 0.05)` → `{ w: 1.45, d: 0.05 }`, `area(2.0, 2.6, 0.05, 2.0)` → `{ w: 2.0, d: 0.05 }`).
  - `wall('neon', 'north', 5.2, 6.1, 1.3, 1.9, 'arrow')` hangs `'neon-arrow'`.
  - `backdrop`, `foam-panel` and `on-air-sign` wall pieces hang `'wall-backdrop'`, `'wall-foam-panel'` and `'wall-on-air-sign'`.
  - Spot-check PR C piece kinds (`stage`, `brainstorm-board`, `softbox`, `broadcast-desk`, `light-box`, `supervisor-rail`, `quiet-booth`, `gong`, `help-bar`) place their own models.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web vitest run test/floor-parts.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the additions in `floorPlan.ts` and `parts.ts`.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/web test` and `pnpm typecheck`. Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat: PR C piece and wall kinds, neon arrow, stretched cubicle panel and console desk`.

---

### Task 3: The Marketing floor

**Files:**
- Create: `web/src/office/plans/marketing.ts`
- Modify: `web/src/office/plans/index.ts` (register `marketing: MARKETING_PLAN`)
- Test: `web/test/plans.test.ts`

**Interfaces:**
- Consumes: `station()`, `piece()`, `inAccent2()`, `inColour()`, `spot()`, `wall()` and Task 2's kinds.
- Produces: `MARKETING_PLAN`, registered under `'marketing'`.

**Floor-specific transcription rules (from `floors/marketing.md`):**
- Twelve `desk` stations in three clockwise pinwheels of four (1 screen each); chair tiles follow Ruling 3 (outside the desk on the chair's side), `seat` keeps section 1's exact coordinates.
- Stage (`area(7.2, 1.0, 6.0, 2.0)`, `blocks: null`), mic-stand (`blocks: null`), photo-sweep (`area(18.3, 1.0, 2.7, 2.3)`, `blocks: null`).
- Three poufs: pink (`inAccent2`), mustard (default `accent`), cyan (`inColour(..., '#38c4e8')`), `blocks: 'chair'`.
- Coffee island (`coffee-bar`, `inAccent2`), lounge `armchair` (`inAccent2`), `ottoman` (`inAccent2`), `sofa` (default `accent`, `blocks: 'chair'`).
- Wall: north `window`, `neon` (`arrow`), `screen` (pitch screen), `art`, `backdrop`; west 4 `art` + `neon` (`heart`).
- Lights: 6 (3 pinwheel pendants, 2 island pendants, 1 lounge floor lamp).
- Spots: section 6's 12 spots, with `stage`, `board`, `photo` mapped to `stand` (Ruling 7).

- [ ] **Step 1: Write the failing tests** in `web/test/plans.test.ts` (`describe('the Marketing floor (floors/marketing.md)')`):
  - Desk areas, facings, seats, models and screen counts match section 1; all 12 stations numbered 1–12.
  - Spot ids equal section 6's 12 ids in order; light count is 6.
  - Stage and photo-sweep have `blocks: null`; three poufs are tinted `['accent2', undefined, '#38c4e8']`.
  - Neon wall pieces carry shapes `['arrow', 'heart']`; `backdrop` hangs on north wall.
  - `checkPlan(plan)` is `[]` and `planFor('marketing')` is `plan`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web vitest run test/plans.test.ts`. Expected: FAIL.
- [ ] **Step 3: Create `web/src/office/plans/marketing.ts` and register it in `web/src/office/plans/index.ts`.** Nudge any colliding spot tile by at most 1 tile and record as a ruling if needed.
- [ ] **Step 4: Run** `pnpm --filter @agent-office/web test`. Expected: PASS (update any legacy test fixture expecting `marketing` to use the shared plan to use `'ops'`).
- [ ] **Step 5: Commit** `feat: the Marketing floor`.

---

### Task 4: The Paid Media floor

**Files:**
- Create: `web/src/office/plans/paid-media.ts`
- Modify: `web/src/office/plans/index.ts` (register `'paid-media': PAID_MEDIA_PLAN`)
- Test: `web/test/plans.test.ts`

**Interfaces:**
- Consumes: `station()`, `piece()`, `inAccent2()`, `spot()`, `wall()` and Task 2's kinds.
- Produces: `PAID_MEDIA_PLAN`, registered under `'paid-media'`.

**Floor-specific transcription rules (from `floors/paid-media.md`):**
- Twelve `console-desk` stations in three rows of four, all facing `'up'`, 2 screens each.
- Six `console-end` caps closing both ends of the three rows.
- Supervisors' rail: `supervisor-rail` at `area(3.6, 12.1, 6.0, 0.7)` (Ruling 1) with three stools on its south side.
- On-air booth: west `glass-wall` (`area(18.0, 1.0, 0.14, 3.1)`, `'right'`) + front `glass-wall` (`area(18.16, 4.23, 1.28, 0.14)`, `'down'`), `broadcast-desk` at `area(18.55, 2.3, 1.9, 0.7)` (Ruling 5), presenter `stool` (`blocks: 'chair'`).
- Two `light-box`es at `area(14.03, 4.4, 0.23, 1.2)` and `area(14.03, 6.2, 0.23, 1.2)` facing `'right'`.
- Pacing table (`team-table`) with 4 `office-chair`s (`blocks: 'chair'`; `office-chair` is in `MAIN_IS_ACCENT2`, red on Paid Media).
- Review lounge (`tv-unit`, `armchair` `inAccent2`, `coffee-table`, `ottoman` `inAccent2`, `sofa` default `accent` `blocks: 'chair'`).
- Wall: 10 north `screen`s (5 columns × 2 rows, Ruling 4), north `foam-panel` and `on-air-sign`, west 2 `screen`s + `clock`.
- Lights: 2 (pacing table pendant + lounge floor lamp).
- Spots: section 6's 13 spots, with `screens`, `rail`, `booth`, `lightbox` mapped to `stand` or `sit` (Ruling 7).

- [ ] **Step 1: Write the failing tests** in `web/test/plans.test.ts` (`describe('the Paid Media floor (floors/paid-media.md)')`):
  - Desk areas, facings, chair tiles, seats, models (`console-desk`) and screen counts (`2`) match section 1.
  - Spot ids equal section 6's 13 ids in order; light count is 2.
  - Six `console-end` pieces, two `light-box` pieces, one `supervisor-rail`, two `glass-wall` pieces.
  - North wall has 10 `screen`s plus `foam-panel` and `on-air-sign`.
  - `checkPlan(plan)` is `[]` and `planFor('paid-media')` is `plan`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web vitest run test/plans.test.ts`. Expected: FAIL.
- [ ] **Step 3: Create `web/src/office/plans/paid-media.ts` and register it in `web/src/office/plans/index.ts`.**
- [ ] **Step 4: Run** `pnpm --filter @agent-office/web test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the Paid Media floor`.

---

### Task 5: The Support floor

**Files:**
- Create: `web/src/office/plans/support.ts`
- Modify: `web/src/office/plans/index.ts` (register `support: SUPPORT_PLAN`)
- Test: `web/test/plans.test.ts`

**Interfaces:**
- Consumes: `station()`, `piece()`, `inAccent()`, `inAccent2()`, `inColour()`, `spot()`, `wall()` and Task 2's kinds.
- Produces: `SUPPORT_PLAN`, registered under `'support'`.

**Floor-specific transcription rules (from `floors/support.md`):**
- Twelve `desk` stations in four columns of three, all facing `'left'`, 1 screen each; chair tiles follow Ruling 6 (east of desk on walkable aisle tile), `seat` keeps section 1's exact coordinates.
- Per cubicle (helper generating 36 `cubicle-panel`s, 12 `status-light`s, 12 `desk-lamp`s, all `blocks: null` per Ruling 6):
  - west panel `(ox + 0.03, oy, 0.05, 2.00)`, north `(ox + 0.08, oy, 1.45, 0.05)`, south `(ox + 0.08, oy + 1.95, 1.45, 0.05)`;
  - `status-light` at `(ox, oy + 0.06, 0.12, 0.12)`;
  - `desk-lamp` at `(dx + 0.10, dy + 0.84, 0.25, 0.25)`.
- Walk-up `help-bar` (`area(14.6, 3.5, 4.4, 0.87)`) + 3 stools; two `quiet-booth`s facing `'right'`; `gong` (`area(8.64, 10.16, 1.12, 0.08)`); huddle `team-table` + 4 stools.
- Recharge corner beanbags (`blocks: 'chair'`): teal (default `accent2`), pink (`inColour(..., '#e07a9a')`), mustard (`inAccent`).
- Lounge: `tv-unit`, `armchair` (`inAccent2`), `coffee-table`, `ottoman` (`inAccent2`), `sofa` (default `accent`, `blocks: 'chair'`).
- Wall: north 2 `window`s + 2 `screen`s (queue boards); west 2 `art` + `clock`.
- Lights: 8 (4 cubicle pendants, 2 help-bar pendants, 2 floor lamps).
- Spots: section 6's 15 spots, with `help-bar`, `booth`, `gong` mapped to `stand` (Ruling 7).

- [ ] **Step 1: Write the failing tests** in `web/test/plans.test.ts` (`describe('the Support floor (floors/support.md)')`):
  - Desk areas, facings, seats, models (`desk`) and screen counts (`1`) match section 1.
  - Spot ids equal section 6's 15 ids in order; light count is 8.
  - 36 `cubicle-panel`s, 12 `status-light`s, 12 `desk-lamp`s (all `blocks: null`), 2 `quiet-booth`s, 1 `gong`, 1 `help-bar`.
  - Three recharge beanbags tinted `[undefined, '#e07a9a', 'accent']`.
  - `checkPlan(plan)` is `[]` and `planFor('support')` is `plan`.
- [ ] **Step 2: Run** `pnpm --filter @agent-office/web vitest run test/plans.test.ts`. Expected: FAIL.
- [ ] **Step 3: Create `web/src/office/plans/support.ts` and register it in `web/src/office/plans/index.ts`.**
- [ ] **Step 4: Run** `pnpm --filter @agent-office/web test`. Expected: PASS (update any legacy test fixture expecting `support` to use the shared plan to use `'ops'`).
- [ ] **Step 5: Commit** `feat: the Support floor`.

---

### Task 6: Parity, quarter turns, frame rate and the full suite

**Files:**
- Modify: whichever of Tasks 1 to 5's files the parity pass corrects.
- Local only, not committed: point `web/e2e-parity/` at `marketing`, `paid-media` and `support`.

- [ ] **Step 1:** Run `pnpm typecheck`, `pnpm test` and the full browser suite (`playwright.chrome.config.ts`, holding `.superpowers/e2e.lock`). Expected: all pass.
- [ ] **Step 2: Parity.**
  - Screenshot each of the three floors with twelve test hires on the e2e server at the board's view, turn 0 and theme.
  - Compare piece by piece against `07-marketing.png`, `08-paid-media.png` and `09-support.png`.
  - Fix each difference, or list it as kept with why.
- [ ] **Step 3: Quarter turns.** Screenshot Paid Media (most wall pieces: 14) at all four turns against `10-quarter-turns.png`.
- [ ] **Step 4: Frame rate.** Support (36 cubicle panels, 12 status lights, 12 desk lamps, 12 working agents) holds 60 fps in headed Chrome, measured with the parity script's fps windows.
- [ ] **Step 5: Finish.**
  - Commit any parity fixes as `fix: floors redesign 2 parity (C)`.
  - Re-run `pnpm typecheck`, `pnpm test` and the browser suite.
  - Push `feature/floors-redesign-2c`, open a PR into `develop` with `gh pr create --base develop` listing the rulings, kept differences, and test results, and stop for the owner's review.
