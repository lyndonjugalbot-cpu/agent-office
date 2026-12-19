# Garden stack building Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the outside of the building as the owner's E2 Garden stack board: graphite storeys under cream
slabs with hanging plants, staggered storeys, names set into the east face, a glass lobby on pillars and a helipad roof.

**Architecture:**
- **Geometry:** the numbers (stagger, wall inset, name panel, east bays) live in `web/src/office/tower.ts` and
  `art/blender/dimensions.json`.
- **Models:** `art/blender/tower.py` rebuilds `storey.glb`, `lobby.glb` and `roof.glb`.
- **Placement:** `scene/Tower.tsx` places each storey at its offset, lightens `trim` on hover and drops the band.
- **Names:** the floor signs in `Labels.tsx` become cream names skewed onto the east face, with a state marker.

**Tech Stack:** TypeScript, React 19, React Three Fiber/three.js, Vitest, Playwright, Blender 5.3 (Python, `pnpm art`).

**Spec:** `docs/superpowers/specs/2026-12-14-garden-stack-design.md`, with the board in
`docs/superpowers/specs/2026-12-14-garden-stack/`.

## Global Constraints

- Only the building changes. The street, ground, trees, cars and floor interiors stay as they are.
- **Stagger:** odd storeys `{ x: +0.6, y: -0.65 }`, even storeys ≥ 2 `{ x: -0.6, y: +0.65 }`, lobby (0) `{ x: 0, y: 0 }`.
  The roof takes the top storey's offset.
- **Storey shell:**
  - walls are inset 0.6 tile from the 22 × 15 outline;
  - the slab is 0.35 tall at the full outline, top `#494b64`, edge (`trim`) `#eadfc8`;
  - walls are `#2b2c45`.
- **Ribbon windows:**
  - 0.55 to 2.55 up;
  - bays: south and north 7, west 5, east 3 (today's east bays 0, 1 and 2, at along 2.1, 4.8 and 7.5);
  - the east name panel runs from y 8 to y 15.
- **Sign:**
  - anchor: east wall face, y 11.5, 1.5 up from the storey floor, plus the storey offset;
  - cream `#eadfc8` bold letters, with a department-colour marker;
  - the marker turns amber `#f59e0b` or red `#ef4444` and pulses while waiting or alerting.
- **Lobby:** glass set back 1.5 on the south and east faces, cream pillars `#cfc5b7`.
- **Plants:** greens `#2b4832`, `#365c3e`, `#437545`. Static.
- **Budgets:**
  - each storey model ≤ 20,000 triangles, each `.glb` ≤ 400 KB;
  - the building view stays within the existing e2e budget (≤ 600 draw calls, ≤ 2.5 M triangles).
- **Public repo:** no personal names, emails, local paths, or the design file's link in anything committed.
- **Workflow:**
  - branch `feature/garden-stack` from `develop`;
  - PR into `develop`;
  - merge only on the owner's yes.
  - If PR #35 has merged before this starts, its sign styling is replaced here. If not, #35 is closed once this lands.

## Review Focus

1. **The floor move:** entering and leaving a floor while its storey is offset. The floor plan must not jump. The
   storey's offset eases to zero as it fades (Task 3 pins it).
2. **Hit tests on staggered storeys:** clicking the overhang of an odd storey must pick that storey, not its
   neighbour (Task 2 pins it).
3. **Fallback:** with the tower modules blocked, the plain tower draws the same stagger, so signs and clicks still
   line up (Task 3 pins it).
4. **Reduce Motion:** the sign marker holds steady (no pulse) under Reduce Motion (Task 5 pins it).
5. **Overflow floors:** "Design 2" and a building of more than ten storeys keep alternating and stay inside the
   framing (Task 2 pins it).

---

### Task 1: Garden stack geometry

**Files:**
- Modify: `web/src/office/tower.ts`
- Modify: `art/blender/dimensions.json`
- Test: `web/test/tower.test.ts`

**Interfaces:**
- Produces:
  - `export const WALL_INSET = 0.6`, `SLAB_H = 0.35`, `NAME_PANEL = { from: 8, to: 15 }`.
  - `export function storeyOffset(i: number): { x: number; y: number }`
  - `export function signAnchor(i: number): WorldPt`: the east wall face, y 11.5, 1.5 up, plus the offset.
  - `export function signSkew(): number`: radians, the screen angle of the world −y direction at turn 0.
  - `towerBays()`: east now 3 bays, along 2.1, 4.8 and 7.5.
  - `towerWindows()`: east windows only outside the name panel.
  - `export const STAGGER_SPAN = { x: 0.6, y: 0.65 }`, the most any storey moves, for framing.

- [ ] **Step 1: Write the failing tests** in `web/test/tower.test.ts`:
  - `storeyOffset(0)` is `{0,0}`; `storeyOffset(1)` is `{x:0.6,y:-0.65}`; `storeyOffset(2)` is `{x:-0.6,y:0.65}`;
    `storeyOffset(11)` equals `storeyOffset(1)`.
  - `signAnchor(1)` is `{ x: 22 - 0.6 + 0.6, h: 3 + 1.5, y: 11.5 - 0.65 }` (close to).
  - `signAnchor(0)` is `{ x: 21.4, h: 1.5, y: 11.5 }`.
  - `towerBays().filter(b => b.face === 'east').map(b => b.along)` is `[2.1, 4.8, 7.5]` (close to). No east bay
    reaches past `NAME_PANEL.from`.
  - `signSkew()` is negative (the baseline rises to the right) and equals
    `Math.atan2(project({x:0,h:0,y:0}).y - project({x:0,h:0,y:1}).y, project({x:0,h:0,y:0}).x - project({x:0,h:0,y:1}).x)`.
  - Replace the old `signAnchor` expectation.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/tower.test.ts`. Expected: FAIL, because `storeyOffset` is not
  exported.
- [ ] **Step 3: Implement** them in `tower.ts`. In `dimensions.json`:
  - add `"garden": { "wallInset": 0.6, "slabH": 0.35, "namePanel": { "from": 8, "to": 15 }, "lobbySetback": 1.5, "ribbon": { "sill": 0.55, "top": 2.55 } }`;
  - set `bay.eastWest` stays for west; add `"east": { "count": 3, "pitch": 2.7, "first": 2.1 }`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `pnpm typecheck`. Expected: clean, or only errors in
  files Tasks 2 to 5 change. Note them for those tasks.
- [ ] **Step 5: Commit** `feat: Garden stack storey geometry`.

### Task 2: Hit tests and framing follow the stagger

**Files:**
- Modify: `web/src/office/hit.ts`
- Modify: `web/src/office/useOfficeMoves.ts:16`
- Test: `web/test/hit.test.ts`

**Interfaces:**
- Consumes: `storeyOffset`, `STAGGER_SPAN` (Task 1).
- Produces:
  - `hitStorey(count, cam, view, s)` tests each storey's box at `TOWER_RECT` moved by `storeyOffset(i)`;
  - the roof part of the top storey's box moves with it;
  - `towerSize(count).tower` is `TOWER_RECT` grown by `STAGGER_SPAN` on every side.

- [ ] **Step 1: Write the failing tests** in `web/test/hit.test.ts`:
  - **East overhang:** at the building camera, a point projected from `{ x: 22 + 0.3, h: storeyBase(1) + 1.5, y: 5 }`
    (inside storey 1's moved box, outside the unmoved one) hits storey 1.
  - **West edge:** a point from `{ x: -0.3, h: storeyBase(2) + 1.5, y: 7 }` hits storey 2.
  - **Overflow:** with 12 storeys, `hitStorey` still finds storey 11 at its offset.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/hit.test.ts`. Expected: FAIL on the overhang cases.
- [ ] **Step 3: Implement** the moved rect in `hitStorey` and the grown rect in `towerSize`.
- [ ] **Step 4: Run** the hit tests, then `pnpm --filter web test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: storey hit boxes and framing follow the stagger`.

### Task 3: The tower places storeys at their offsets

**Files:**
- Modify: `web/src/office/scene/Tower.tsx`
- Modify: `web/src/office/lookState.ts`
- Test: `web/test/tower-staging.test.ts` (new)

**Interfaces:**
- Consumes: `storeyOffset`, `WALL_INSET`, the new east bays (Task 1).
- Produces:
  - `export function storeyPlace(index: number, target: number | null, s: Staging): { x: number; z: number }`.
    It returns `storeyOffset(index)` scaled by `s.target` when `index === target`, and the full offset otherwise.
    The roof uses the top storey's.
  - `LookState.bands` is renamed `trims`: each storey's trim emissive, 1 at rest, `HOVER_TRIM = 1.5` while hovered.
  - There is no `band` material and no `bandGlow`/`bandColour` use in the tower.

- [ ] **Step 1: Write the failing tests** in `tower-staging.test.ts`, for `storeyPlace`:
  - at rest (`stagingAt(null, false, 0)`) storey 1 is at `{0.6, -0.65}`;
  - mid-enter of storey 1 (`stagingAt({kind:'enter',storey:1,start:0}, false, 300)`), storey 1's x is between 0 and
    0.6 and storey 2's is the full −0.6;
  - when the enter is done, storey 1's x is 0.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/tower-staging.test.ts`. Expected: FAIL, because
  `storeyPlace` is not exported.
- [ ] **Step 3: Implement.**
  - **Storey groups:** `stageStorey` sets `g.position.x/z` from `storeyPlace`, and `stageTower` does the same for the
    roof.
  - **Trim:**
    - `ownModule` keeps a fresh `trim` material (in place of `band`);
    - `LookStorey` sets its emissive to `#eadfc8`;
    - `emissiveIntensity` is `HOVER_TRIM` while hovered, else 0.15;
    - it writes `lookRef.current.trims[index]`.
  - **Pictures:** `baySpots` hangs pictures `WALL_INSET + BAY.setback` in from the outline.
  - **PlainTower:**
    - storeys are graphite blocks inset by `WALL_INSET` under a cream 0.35 slab, at the same offsets;
    - there is no coloured band;
    - it hovers by lightening the slab.
  - Rename `bands` → `trims` in `lookState.ts` and `web/e2e/helpers.ts`.
- [ ] **Step 4: Run** the new test, then `pnpm --filter web test` and `pnpm typecheck`. Expected: PASS and clean.
- [ ] **Step 5: Commit** `feat: storeys stand at their stagger, lit trim on hover`.

### Task 4: The Garden stack models

**Files:**
- Modify: `art/blender/tower.py`, `art/blender/README.md` (its `tower.py` row)
- Regenerate: `web/public/assets/office-look/storey.glb`, `lobby.glb`, `roof.glb`
- Test: `web/test/office-look-assets.test.ts` (its "the tower modules" block)

**Interfaces:**
- Consumes: `dimensions.json` `garden` and the bays (Task 1).
- Produces:
  - **Materials** the app reads: `trim` (slab edge, recoloured on hover), `glass`, `recess` (behind the south and
    east bays, where pictures hang) and `glow_warm` (helipad lights, bolt sign, lobby glow).
  - **No `band` material.**
  - **Plants:** merged into at most two meshes (`plants`, `plants_dark`).

- [ ] **Step 1: Write the failing tests** in the tower block of `office-look-assets.test.ts`:
  - `storey.glb` bounds are x 0 to 22, y 0 to 3, z 0 to 15, within 0.06. Plants may hang below 0 down to −1.2, so
    test only `max` and x/z `min`.
  - Its materials include `trim`, `glass` and `recess`, and not `band`.
  - `triangles(storey) ≤ 20000`.
  - Each of the three files is ≤ 400 KB.
  - `roof.glb` has `glow_warm`, and its top is ≤ `roofModuleH` + 1.5 (the bolt sign's posts).
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/office-look-assets.test.ts`. Expected: FAIL on `band` present
  and the missing `trim`.
- [ ] **Step 3: Rewrite `tower.py`** from the spec's sections 1 to 3 and the board.
  - **Storey:**
    - graphite walls (`#2b2c45`) inset 0.6;
    - a 0.35 slab: top `#494b64`, edge `trim` `#eadfc8`;
    - the ribbon glass with graphite mullions at the bay edges;
    - recesses behind the south and east bays;
    - the solid east name panel (y 8 to 15);
    - a 0.3 trough round the slab's top edge;
    - hanging plant clumps 0.4 to 1.2 long, with a fixed random seed, in two merged meshes.
  - **Lobby:**
    - glass set back 1.5 on the south and east;
    - cream pillars at the slab corners and every second bay;
    - today's doors in bay 3 and planters;
    - a bench west of the doors.
  - **Roof:**
    - a helipad disc of 5 tiles, dark with a cream ring and 8 `glow_warm` lights, centred at (16, 10);
    - a helicopter, low-poly, cream body, dark rotor;
    - the bolt sign: a ring and bolt in `glow_warm` on two posts at (6, 4);
    - a lawn about 6 × 3 at x 8 to 14, y 0.8 to 3.8, with two small trees;
    - a planter of three shrubs at x 2 to 5, y 7;
    - two AC units at (19, 3) and (20.5, 4.5).

  Run `pnpm art` (or only `tower.py` with the Blender command in the README). Update the README row.
- [ ] **Step 4: Run** the asset tests. Expected: PASS. Check the triangle count printed by the test.
- [ ] **Step 5: Commit** the script, README and the three regenerated `.glb` files:
  `feat: Garden stack storey, lobby and roof models`.

### Task 5: Names set into the east face

**Files:**
- Modify: `web/src/office/Labels.tsx` (`SignLabel`)
- Modify: `web/src/index.css` (or the app's stylesheet, wherever `bg-sign` is defined)
- Test: `web/test/labels.test.ts`, `web/e2e/office.spec.ts` (the band tests)

**Interfaces:**
- Consumes: `signAnchor`, `signSkew` (Task 1); the window state per storey (unchanged).
- Produces: each `floor-sign-<id>` button:
  - holds a `[data-marker]` span coloured from `bandColour(state, departmentColour)`;
  - keeps `data-windows`;
  - is transformed by `skewY(signSkew())`, with no border, plate or glow;
  - has the class `sign-pulse` on its marker while waiting or alerting, with the animation off under
    `prefers-reduced-motion`.

- [ ] **Step 1: Write the failing tests.**
  - In `labels.test.ts`: `floorSigns` gives each sign `at: signAnchor(i)`, and a `marker` colour equal to the
    department colour when idle, amber when waiting, red when alerting.
  - In `office.spec.ts`, rewrite the band tests (`bandOf`) to read the sign. A waiting floor's marker has computed
    background `rgb(245, 158, 11)` and animation name `sign-pulse`. Under `reducedMotion: 'reduce'` the animation name
    is `none`. After approving, the marker returns to the department colour.
- [ ] **Step 2: Run** `pnpm --filter web vitest run test/labels.test.ts`. Expected: FAIL, because there is no `marker`.
- [ ] **Step 3: Implement** the sign.
  - **The button:** a transparent button with `font-bold text-[13px] text-[#eadfc8]` and a text shadow for contrast.
    Its inner wrapper uses `style={{ transform: \`skewY(${signSkew()}rad)\` }}`.
  - **The marker:** `w-1.5 h-4 rounded-sm` in the marker colour.
  - **The pulse:** `@keyframes sign-pulse`, 2 s, opacity 0.55 to 1, inside `@media (prefers-reduced-motion: no-preference)`.
  - **Hover:** keeps the brighter look on hover and `data-hover`.
- [ ] **Step 4: Run** the unit tests, then the e2e band tests with the local Chrome config
  (`npx playwright test -c playwright.chrome.config.ts -g "office look"` from `web/`, holding the e2e lock).
  Expected: PASS.
- [ ] **Step 5: Commit** `feat: floor names set into the east face with a state marker`.

### Task 6: Parity, budgets and the full suite

**Files:**
- Modify: whichever of Tasks 3 to 5's files the parity pass corrects
- Test: the full suites

- [ ] **Step 1:** Run `pnpm typecheck`, `pnpm test` (shared, web and server), and the full browser suite with the
  local Chrome config. Expected: all pass, and the draw-budget test (`the trees and cars load, within the draw
  budget`) stays within 600 calls and 2.5 M triangles.
- [ ] **Step 2: Parity.**
  - Hire or keep one agent per department so the building has the board's ten floors.
  - Screenshot the building view and set it beside `e2-garden-stack.png`.
  - Compare piece by piece: the slab and trim, plants, ribbon windows, name panel and sign, the stagger direction,
    the lobby pillars and glass, and each roof piece.
  - Fix each difference, or list it in the PR as kept, with why.
- [ ] **Step 3: Floor moves.** Enter and leave an odd and an even floor and watch for a jump. Change floors with the
  floor bar.
- [ ] **Step 4: Commit** any parity fixes as `fix: Garden stack parity`.
- [ ] **Step 5: Final review** of the whole branch with a fresh reviewer. Open the PR into `develop`. It describes the
  kept differences and asks the owner to review. It notes that PR #35 is replaced.
