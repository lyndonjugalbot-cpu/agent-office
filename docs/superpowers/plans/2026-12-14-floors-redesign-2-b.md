# Floors redesign 2, PR B: Finance, Game Development and Healthcare — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Finance trading floor, the Game Development game room and the Healthcare clinic from their boards,
on the groundwork PR A merged.

**Architecture:**
- **Already there from PR A:** the plan registry (`web/src/office/plans/`), four-way stations with desk models and
  screen counts, `stand`/`sit` spots, theme by division (including `gamedev` and `healthcare`), and the shared models
  `glass-wall`, `beanbag` and `wall-screen`.
- **This PR adds:**
  - the models these three floors need, built in `art/blender/interior.py`;
  - four small drawing additions: fixed-colour tints, a chair model per desk model, neon shapes, and battle desks
    that alternate their colours;
  - one plan file per floor, transcribed from its floor file.

**Tech Stack:** TypeScript, React 19, React Three Fiber/three.js, Vitest, Playwright, Blender 5.3.

**Spec:** `docs/superpowers/specs/2026-12-14-floors-redesign-2-design.md`.
- Its floor files are binding: `docs/superpowers/specs/2026-12-14-floors-redesign-2/floors/finance.md`,
  `game-development.md` and `healthcare.md`.
- Their boards are `04-finance.png`, `05-game-development.png` and `06-healthcare.png`.
- PR A's plan, `docs/superpowers/plans/2026-12-14-floors-redesign-2-a.md`, shows the patterns this plan follows.

## Global Constraints

- **Boards win:** the boards are the authority. Where a board's drawing and its caption disagree, the drawing wins.
  The spec's "Rulings on the boards' open points" stand. Most relevant here:
  - Finance traders sit inside the ring, facing out, with two screens each;
  - the Game Development water and the Healthcare staff room stay where they're drawn;
  - curtains and glass block walking, while VR pads and rugs don't.
- **Shell:** floors are 22 × 15, the lift door is at (17, 0), and there are twelve stations numbered 1 to 12.
- **Slugs and names:**
  - `finance` → `FINANCE_PLAN` in `plans/finance.ts`;
  - `game-development` → `GAME_DEVELOPMENT_PLAN` in `plans/game-development.ts`;
  - `healthcare` → `HEALTHCARE_PLAN` in `plans/healthcare.ts`.
- **New models** (each a compressed `.glb` ≤ 120 KB):
  - **Desks:** `trading-desk`, `battle-desk`, `clinic-desk` and `lab-bench`. All are built 1.92 wide × 0.92 deep with
    the chair side at +y; the app turns them for sideways desks.
  - **Chair:** `gaming-chair`.
  - **Finance:** `desk-corner` (one unit long, stretched along its run), `brass-bull`, `wall-ticker-tape` and
    `wall-vault-door`.
  - **Game Development:** `foosball-table` and `vr-pad`, plus five neon signs: `neon-gamepad`, `neon-star`,
    `neon-heart`, `neon-play` and `neon-bolt`.
  - **Healthcare:**
    - pieces: `partition-panel`, `exam-bed`, `curtain`, `iv-stand`, `sink-counter`, `pharmacy-shelf`,
      `filing-cabinet`, `nurses-counter`, `counter-ledge`, `waiting-bench` and `desk-lamp`;
    - wall: `wall-first-aid-sign` and `wall-cabinet`.
- **Material slots:** each model uses only the slots its floor file's section 7 names (`main`, `accent`, `accent2`),
  with fixed materials for wood, steel, glass and screen glow.
  - A model whose colour switches between accents per piece carries that colour on `main`: `vr-pad`,
    `waiting-bench`, `beanbag`.
  - Every model with a `main` slot is in `MAIN_IS_ACCENT` or `MAIN_IS_ACCENT2`, so no `main` shows untinted.
- **Fixed colours** (approx; the parity check may adjust them):
  - leather `#5a3a26`;
  - Game Development beanbags: yellow `#f2c230` and green `#4fbf6a`.
- **Public repo:** nothing committed may contain personal names, emails, local paths or the design file's link.
- **Workflow:**
  - branch `feature/floors-redesign-2b` from `develop`, after this plan's PR merges;
  - PR into `develop`;
  - merge only on the owner's yes.

## Rulings made in this plan

These settle the floor files' open points (their section 9) that the spec doesn't. The PR description repeats them.

1. **Fixed-colour pieces:** `Piece.tint` also takes a hex colour, for the board's yellow and green beanbags and
   Finance's brown leather armchairs and boardroom chairs.
2. **Station chairs follow the desk:**
   - a battle desk gets the `gaming-chair`;
   - trading desks get the chair in leather;
   - clinic desks and lab benches get it in the theme's `accent` (teal);
   - other desks are unchanged.
3. **The nurses' counter is split in two:**
   - the 8.80 × 0.54 front run south of desks 5 to 8 (`nurses-counter`);
   - the raised ledge at its west end (`counter-ledge`, 0.44 × 1.06).

   The floor file's single 8.80 × 1.60 area would cover the desks it wraps, and plan checks forbid that.
4. **Finance ring corners** (clusters 5, 6, 32, 33) are a new `desk-corner` model, a walnut corner top with one
   monitor and no seat, stretched to each corner's area.
5. **Finance chart screens** use PR A's `screen` wall kind.
6. **Wander spot kinds:**
   - the floor files' new place kinds (vault, bull, boardroom, VR, foosball, pharmacy, recovery, nurses' station)
     become `stand`, or `sit` when the row has a seat;
   - the spot `id` names the place;
   - rows written "coffee (sit)", "tv (sit)", "lounge (sit)" and "water (sink)" keep their kind (`coffee`, `tv`,
     `lounge`, `water`), with a seat where given.
7. **Approximate extras are included** at the floor files' approx positions:
   - the Finance brass lamp by desk 1;
   - the Game Development VR pads;
   - four small `desk-lamp`s in Healthcare: on desk 1, desk 10, and the counter by desks 5 and 7.

   The parity check moves them.
8. **Battle desks alternate colours:**
   - odd-numbered stations take the cyan edge strip and floor glow (`accent`), even-numbered ones pink (`accent2`);
   - the glow disc under the chair is part of the `battle-desk` model.
9. **Left out, and listed as kept differences:**
   - the Healthcare floor's way-finding stripe (no footprint; the floor file skips it);
   - the Finance bull's spotlight pool (decor);
   - the stepped heights of the three Finance lockers (all three use `side-cabinet`).
10. **Only the boardroom spot in the table:** Finance gets just the boardroom spot its table gives. The note's
    optional extra seats aren't added, because their numbers disagree with the chair positions.

## Review Focus

1. **Battle-desk colours:**
   - stations 1, 3, 5… draw the `accent` strip and stations 2, 4, 6… the `accent2` one;
   - an unowned desk keeps its colour (Task 2 pins it).
2. **Curtains stay see-through after tinting:** the `curtain` model's tinted material keeps its transparency when
   `accent` is applied. Task 1's asset test checks the material is transparent, and Task 6's parity screenshot shows
   it.
3. **Nurses' station reachable:** chairs at (5,6), (7,6), (9,6) and (11,6) are reachable from the lift past the
   counter, the bays and the partitions (Task 5's `checkPlan`).
4. **Desk models draw their own model:** every `DeskModel` except `console-desk` (PR C) maps to the model of its own
   name, not the plain desk. That's the mistake PR A's review caught (Task 2 pins it).
5. **Hex tints:** a piece with a hex `tint` draws in that colour on every theme. Pieces with different tints never
   share one instanced group (Task 2 pins it).

---

### Task 1: The models

**Files:**
- Modify:
  - `art/blender/interior.py`;
  - `art/blender/README.md` (its `interior.py` row);
  - `web/src/office/art.ts` (`INTERIOR_NAMES`).
- Regenerate: `web/public/assets/office-look/interior-<name>.glb` for the new names only, with `INTERIOR_ONLY=`.
- Test: `web/test/office-look-assets.test.ts`

**Interfaces:**
- Produces: `INTERIOR_NAMES` gains every name in Global Constraints "New models", and each gets one
  `interior-<name>.glb`.
- **Origins:** floor pieces have their origin at the centre of their footprint, with the front at +y. Wall pieces
  have it at bottom centre on the wall face.
- **Sizes:** from each floor file's section 7 table, except:
  - `nurses-counter` is 8.80 × 0.54 × 1.0, the front run only, with a pale top cap and the teal front on `accent`;
  - `counter-ledge` is 0.44 × 1.06 × 1.15;
  - `desk-corner` is 1.0 × 1.0 × 0.75 (stretched by the app);
  - `desk-lamp` is a small teal dome on a stem, 0.25 × 0.25 × 0.45, on `accent`;
  - neon signs are about 1.0 × 1.0 tube outlines with fixed glow: gamepad cyan, star yellow, heart pink, play green,
    bolt pink ring with a cyan bolt.
- **Battle desk:** it includes a flat glow disc of radius 0.8 under the chair side, on `accent`. Its edge strip is
  also on `accent`; Task 2 swaps that slot for even stations.
- **Curtain:** its `accent` material is transparent, with alpha 0.5.

- [ ] **Step 1: Write the failing tests** in the asset test. They are added to the checks it already makes (file
  exists, ≤ 120 KB, no untinted `main`):
  - each new desk model's footprint is 1.92 × 0.92 within 0.08;
  - `vr-pad` is 2.2 across within 0.1;
  - `desk-corner` is 1.0 × 1.0 within 0.05;
  - `nurses-counter` is 8.80 × 0.54 within 0.08;
  - the `curtain` model's `accent` material has `transparent: true` and an opacity below 1.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/office-look-assets.test.ts`. Expected: FAIL (files missing).
- [ ] **Step 3: Build** the models in `interior.py`, then run `INTERIOR_ONLY=<the new names, comma-separated> pnpm art`.
- [ ] **Step 4: Run** the asset test. Expected: PASS.
- [ ] **Step 5: Commit** `feat: interior models for Finance, Game Development and Healthcare`.

### Task 2: New kinds and the drawing additions

**Files:**
- Modify:
  - `web/src/office/floorPlan.ts` (`PieceKind`, `WallKind`, `WallPiece`, `Piece.tint`, a new `inColour` helper);
  - `web/src/office/scene/parts.ts` (`MODEL`, `WALL_MODEL`, `STRETCHED`, `DESK_MODEL`, the tint sets,
    `stationPieces`, `piecesOf`, the wall-piece builder).
- Test: `web/test/floor-parts.test.ts`

**Interfaces:**
- Consumes: the model names from Task 1.
- Produces:
  - **`PieceKind`** gains:
    - `'desk-corner' | 'brass-bull'`;
    - `'foosball-table' | 'vr-pad'`;
    - `'partition-panel' | 'exam-bed' | 'curtain' | 'iv-stand' | 'sink-counter' | 'pharmacy-shelf' | 'filing-cabinet'`;
    - `'nurses-counter' | 'counter-ledge' | 'waiting-bench' | 'desk-lamp'`.

    Each draws the model of the same name.
  - **`WallKind`** gains `'ticker-tape' | 'vault-door' | 'first-aid-sign' | 'wall-cabinet'`.
    - `WALL_MODEL` maps them to `wall-ticker-tape`, `wall-vault-door`, `wall-first-aid-sign` and `wall-cabinet`.
  - **Neon shapes:**
    - `export type NeonShape = 'gamepad' | 'star' | 'heart' | 'play' | 'bolt'`;
    - `WallPiece` gains `shape?: NeonShape`;
    - a `neon` wall piece with a shape hangs `neon-<shape>`, and one without keeps `neon-sign`;
    - `export const wall` keeps its signature and gains an optional trailing `shape`.
  - **Tints:**
    - `Piece.tint` becomes `'accent' | 'accent2' | \`#${string}\``;
    - `export const inColour = (p: Piece, hex: \`#${string}\`): Piece => ({ ...p, tint: hex })`;
    - `piecesOf` sets `tints.main` to the theme colour for `accent`/`accent2`, or to the hex itself.
  - **`STRETCHED`** gains `desk-corner`.
  - **Tint sets:** `MAIN_IS_ACCENT` gains `vr-pad` and `waiting-bench`.
  - **`DESK_MODEL`** maps `trading-desk`, `battle-desk`, `clinic-desk` and `lab-bench` to their own models.
    `console-desk` stays on `desk` until PR C.
  - **Station chairs:**
    - `const DESK_CHAIR: Record<DeskModel, { name: InteriorName; main?: 'accent' | 'accent2' | \`#${string}\` }>`;
    - `battle-desk` → `{ name: 'gaming-chair' }`;
    - `trading-desk` → `{ name: 'chair', main: '#5a3a26' }`;
    - `clinic-desk` and `lab-bench` → `{ name: 'chair', main: 'accent' }`;
    - all others → `{ name: 'chair' }`, today's tints.
  - **Battle desk colours:** in `stationPieces`, a `battle-desk` at an even station number draws with
    `tints.accent = theme.accent2`.

- [ ] **Step 1: Write the failing tests** in `floor-parts.test.ts`:
  - **Desk models:** for each of `trading-desk`, `battle-desk`, `clinic-desk` and `lab-bench`, a station of that
    model places that model (`it.each`).
  - **Chairs:**
    - a `battle-desk` station's chair is `gaming-chair`, and it is tucked by `TUCK` when unowned;
    - a `trading-desk` station's chair has `tints.main === '#5a3a26'`;
    - a `clinic-desk` station's chair has `tints.main === theme.accent`.
  - **Battle colours:**
    - station 3 (`battle-desk`, unowned) has `tints.accent === theme.accent`;
    - station 4 has `tints.accent === theme.accent2`.
  - **Hex tint:** `inColour(piece('beanbag', …), '#f2c230')` places `beanbag` with `tints.main === '#f2c230'` on two
    different themes.
  - **Stretching:** a `desk-corner` piece of area 1.0 × 1.5 places with `size` `{ w: 1.5, d: 1.0 }`.
  - **Neon:** a `neon` wall piece with shape `heart` hangs `neon-heart`, and one without a shape hangs `neon-sign`.
  - **Wall kinds:** `ticker-tape`, `vault-door`, `first-aid-sign` and `wall-cabinet` wall pieces hang their models.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/floor-parts.test.ts`. Expected: FAIL on the new kinds and
  helpers.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web test` and `pnpm typecheck`. Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat: new piece and wall kinds, fixed tints, chairs per desk and neon shapes`.

### Tasks 3, 4, 5: The Finance, Game Development and Healthcare floors

These three tasks share one shape. Each owns one file:
- **Task 3:** `web/src/office/plans/finance.ts`, from `floors/finance.md`.
- **Task 4:** `plans/game-development.ts`, from `floors/game-development.md`.
- **Task 5:** `plans/healthcare.ts`, from `floors/healthcare.md`.

**Files:**
- Create: `web/src/office/plans/<slug>.ts`
- Modify: `web/src/office/plans/index.ts` (register it)
- Test: `web/test/plans.test.ts`

**Interfaces:**
- Consumes: `station()`, `piece()`, `inAccent2()`, `inColour()`, `spot()`, `wall()` and the new kinds (Task 2).
- Produces: `FINANCE_PLAN`, `GAME_DEVELOPMENT_PLAN` and `HEALTHCARE_PLAN`, each registered under its slug.

**Floor-specific transcription rules** (all else as PR A's Tasks 6 to 8):

- **Finance:**
  - Desks 1 to 12 are `trading-desk`, with 2 screens each.
  - The four ring corners are `desk-corner` at their areas (Ruling 4).
  - The club armchairs and boardroom office-chairs are `inColour(…, '#5a3a26')`.
  - The boardroom glass is three `glass-wall` pieces.
  - The chart screens are `screen` wall pieces.
  - The four world clocks are four `clock` wall pieces at y centres 3.3, 4.6, 6.0 and 7.4, each 0.5 wide.
  - The approx brass lamp is a `floor-lamp` light at (3.60, 4.55).
- **Game Development:**
  - Desks 1 to 12 are `battle-desk`, with 1 screen each.
  - The pit beanbags:
    - cyan is the default;
    - pink is `inAccent2`;
    - yellow and green are `inColour` with the Global Constraints colours.
  - The sofa is `inAccent2`.
  - The VR pads are `vr-pad` pieces with `blocks: null`, at the approx centres; the pink one is `inAccent2`.
  - The neon wall pieces carry their shapes in the floor file's order: gamepad, star, heart (north), then play and
    bolt (west).
- **Healthcare:**
  - Desks 1 to 8 are `clinic-desk` and 9 to 12 are `lab-bench`, with 1 screen each.
  - The nurses' counter is two pieces (Ruling 3): `nurses-counter` at `area(4.20, 7.96, 8.80, 0.54)` and
    `counter-ledge` at `area(4.20, 6.90, 0.44, 1.06)`.
  - The waiting benches: coral is `inAccent2` and teal is the default.
  - The coral armchair is `inAccent2`.
  - The curtains block, as `furniture`.
  - The four `desk-lamp`s have `blocks: null` (Ruling 7).

- [ ] **Step 1: Write the failing tests** in `plans.test.ts`, in a describe per floor:
  - **Desks:** the twelve `deskArea`s, facings, chair tiles, seats, models and screen counts equal section 1's table,
    row by row.
  - **Spots:** the spot ids equal section 6's ids, in order.
  - **Lights:** the light count equals section 4's lights that are light objects:
    - Finance 3: pendant, floor lamp and the approx brass lamp;
    - Game Development 1;
    - Healthcare 1.
  - **Checks:** `checkPlan(plan)` is `[]`.
  - **Registry:** `planFor('<slug>')` is the plan.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/plans.test.ts`. Expected: FAIL (plan missing).
- [ ] **Step 3: Transcribe** sections 1 to 6 into the plan, data only, using the helpers.
  - If `checkPlan` reports a problem, make the smallest move that keeps the board's look: nudge a piece's area by at
    most 0.1, or pick the next free approach tile for a spot. Ledger each move as a ruling for the PR description.
- [ ] **Step 4: Run** the test, then `pnpm --filter web test`. Expected: PASS.
  - Shared-plan fixtures elsewhere that build `finance`, `game-development` or `healthcare` floors expecting the
    shared plan move to a division without a board (`ops`), as PR A did.
- [ ] **Step 5: Commit** `feat: the Finance floor` (or `the Game Development floor`, `the Healthcare floor`).

### Task 6: Parity, quarter turns, frame rate and the full suite

**Files:**
- Modify: whichever of Tasks 1 to 5's files the parity pass corrects.
- Local only, not committed: copy `web/e2e-parity/`, `web/playwright.parity.config.ts` and
  `web/playwright.chrome.config.ts` from the main checkout into the worktree. They are git-excluded. Point the parity
  script's divisions at `finance`, `game-development` and `healthcare`.

- [ ] **Step 1:** Run `pnpm typecheck`, `pnpm test` and the full browser suite with the local Chrome config, holding
  the e2e lock. Expected: all pass.
- [ ] **Step 2: Parity.**
  - Screenshot each of the three floors with twelve test hires on the e2e server, never the owner's real data, at
    the board's view, turn 0 and theme.
  - Set each beside `04-finance.png`, `05-game-development.png` and `06-healthcare.png`, and compare piece by piece.
  - Fix each difference, or list it as kept with why. Approx positions (Ruling 7, wall pieces, lamps) move to match
    the board.
- [ ] **Step 3: Quarter turns.** Screenshot Healthcare (it has the most wall pieces) at all four turns against
  `10-quarter-turns.png`'s rule: pieces hung on the near walls drop.
- [ ] **Step 4: Frame rate.** Game Development, the busiest of the three (neon, glow discs, two arcades, a pinball),
  holds 60 fps with twelve agents working. Measure it with the parity script's fps windows, headed Chrome.
- [ ] **Step 5: Finish.**
  - Commit any fixes as `fix: floors redesign 2 parity (B)`.
  - Run the final review of the whole branch with a fresh reviewer, fix what it finds, and open the PR into
    `develop`. The PR lists:
    - the rulings above;
    - any new ones;
    - the kept differences;
    - that Marketing, Paid Media and Support keep the shared plan until PR C.
  - Ask the owner to review.
