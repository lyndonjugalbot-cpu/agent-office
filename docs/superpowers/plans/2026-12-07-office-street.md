# Office Street Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand the office tower on a street corner, in the building view only: two roads meeting at a timed crossroads, about 12 cars and 16 people moving from the clock, and lamp posts, trees and traffic lights.

**Architecture:**
- **Pure layout and motion.** `street.ts` holds the layout as constants and works out every car's and person's position from a time `t`, with no stored state.
- **Drawing.** `scene/Street.tsx` draws that layout. It reads `t` each frame and fades with the staging value the tower's storeys already use (`others`).
- **Camera.** It learns a map origin, so the building view frames the tower plus the crossroads and pans over the whole ground.
- **Tidy-up first.** The move, turn and panel machine leaves `OfficeMap.tsx` for a hook before any of this.

**Tech Stack:** TypeScript, React 19, Zustand, three ^0.187, @react-three/fiber ^9.8, @react-three/drei ^10.7, Tailwind, Vitest (node env, `web/test/**/*.test.ts`), Playwright, pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-12-07-office-street-design.md`

## Global Constraints

**Dependencies and scope**
- No new npm dependencies.
- The only downloads are the three Kenney packs in Task 2: Car Kit, City Kit (Roads) and Nature Kit, all CC0. The controller gets the owner's yes first, with file names and sizes.
- `server/` and `shared/` are unchanged.

**Repo hygiene**
- Public repo: no personal names, emails, private paths or keys in committed files.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: unit `pnpm --filter @agent-office/web test`; types `pnpm typecheck`; browser `pnpm test:e2e`. Never run `pnpm spike`, `pnpm test:smoke` or the real engine.

**Coordinates**
- Tiles map to the world as: tile x → world x, tile y → world z, height → world y.
- A heading of 0 faces +y (south, towards the camera at turn 0). `heading = atan2(dx, dy)`, which is three's `rotation.y` for a model facing +z.

**Layout** (spec §3), all tile rects `{ x, y, w, h }`

| Name | Rect |
|---|---|
| Ground | `{ x: -24, y: -24, w: 70, h: 70 }` |
| Front road | `{ x: -24, y: 17, w: 70, h: 6 }` |
| Side road | `{ x: 24, y: -24, w: 6, h: 70 }` |
| Crossroads | `{ x: 24, y: 17, w: 6, h: 6 }` |

- Pavements are 2 tiles wide on both sides of each road: y 15–17, y 23–25, x 22–24 and x 30–32. Each is split where it meets the other road.
- The tower is `{ x: 0, y: 0, w: 22, h: 15 }`. The lobby doorway keep-clear area is x 10–13, y 15–17.
- The overview frame is `{ x: 0, y: 0, w: 30, h: 23 }`. The shadow box is 32 × 25 from the origin.

**Lanes**, driving on the right

| Lane | Line | Direction |
|---|---|---|
| Front westbound | y 18.5 | −x |
| Front eastbound | y 21.5 | +x |
| Side southbound | x 25.5 | +y |
| Side northbound | x 28.5 | −y |

**Timings and sizes**

| Value | |
|---|---|
| Car speed | 3 tiles/s |
| Lane loop | 72 tiles: 70 on the ground, 2 hidden |
| Cars per lane | 3, 24 tiles apart |
| Car length | 2 tiles |
| Crossroads cycle | 8 s: the front road's turn is [0, 4), the side road's [4, 8) |
| Lights | Green for the first 3 s of the road's turn, amber for its last 1 s, red otherwise |
| Walking speed | 1 tile/s |
| Hidden gap after a person's route | 10 s |
| Fade at the ends of a lane or route | 2 tiles |
| Reduce Motion | The street freezes at t = 2 s (`FROZEN_T`) |

**Behaviour**
- The street fades with the staging `others` value. When it is fully faded it is not drawn and not updated.
- Clicks and hover pass through the street.
- Performance: 60 fps on the owner's Mac (spec §8).

**Unchanged copy and test ids:** `office-map`, `office-loading`, `office-unavailable`, `office-fps`, `overview-button`, `floor-*`, `agent-tag-<id>`, and so on, plus the loading and failure copy.

**Kenney models** are placed by their bounding box, as `models.tsx` already does: centred on x and z, standing on y = 0.

## Review Focus

1. **Floors still clamp at turns 1–3 after `MapSize` gains an origin.** Panning and zooming inside a floor at turns 1 and 3 must behave exactly as before; only the building view uses the new origin. Pinned in Task 4.
2. **Tall towers.** With 12 storeys, the overview must still contain the whole tower and the crossroads. In a small window it falls back to the smallest zoom, centred on the frame. Pinned in Task 4.
3. **A tab left hidden for hours.** `carsAt(t)` and `peopleAt(t)` at a large t (1e6 s) keep every invariant: lane, spacing, crossroads, never on a road. Pinned in Task 3.
4. **A street model that fails to load.** It must neither show "The office couldn't be drawn" nor keep the loading notice up. The tower, floors and Team list still work. Pinned in Task 5 (per-kind boundary) and Task 7 (browser test).
5. **Reduce Motion switched while the app is open.** The street freezes and unfreezes at once, because it reads `prefersReducedMotion()` each frame. Pinned in Task 7.

---

### Task 1: Move the move, turn and panel machine into a hook

**Files:**
- Create: `web/src/office/useOfficeMoves.ts`
- Modify: `web/src/office/OfficeMap.tsx`

**What moves.** Everything that drives where the camera is and which floor is shown moves into `useOfficeMoves`:
- The shown-floor state: `shownId`, `shownRef`, `stage`, `partsTurn`, `lastShown`, `displayed`, `sceneFloor`.
- The camera refs: `cam`, `glide`, `framed`, `view`.
- The move and turn refs: `move`, `swapTo`, `turnQ`, `pendingAgent`, `stagingRef`, `live`.
- The functions: `busy`, `inFloorNow`, `sizeNow`, `covered`, `buildingCam`, `floorCam`, `framing`, `landGlide`, `glideTo`, `syncPanel`, `startMove`, `enter`, `leave`, `change`, `goToAgent`, `settle`, `startTurn`, `turnLanded`.
- The handlers: `onTurn`, `onBuilding`, `onFloor`, `onSign`.
- The effects for resize, reset, a storey added or removed, the panel, `agentShown` and the floor being gone.
- The glide, move and turn part of the frame, as `advance(ts: number): void`.

**What stays in `OfficeMap.tsx`:** store reads, layout memos, wander, labels, hover, drag, wheel and pointer handlers, the dev hooks and the render.

**Interfaces:**
- Produces: `export function useOfficeMoves(input: OfficeMovesInput): OfficeMoves`. The implementer shapes `OfficeMovesInput` from what the moved code reads: floors, panel state, `unavailable`, `gone`, and the store values it subscribes to. `OfficeMoves` must expose at least these members, by these names, which later tasks use:
  - `cam`, `view`, `glide`, `framed`, `stagingRef` (refs);
  - `shownId`, `stage`, `partsTurn`, `displayed`, `sceneFloor`;
  - `busy()`, `inFloorNow()`, `sizeNow()`, `covered()`, `buildingCam()`, `landGlide()`, `advance(ts)`;
  - `onTurn`, `onBuilding`, `onFloor`, `onSign`.

- [ ] **Step 1: Move the code**

Behaviour must not change: same refs, same order of work within a frame, same handlers' stability (the floor bar's key listener depends on stable callbacks). Keep the code's comments with it. Target: `OfficeMap.tsx` at most 450 lines and `useOfficeMoves.ts` at most 400.

- [ ] **Step 2: Run every check**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck && pnpm test:e2e`
Expected: all pass with no test edited except imports. Run `pnpm test:e2e` twice.

- [ ] **Step 3: Commit**

```bash
git add web/src/office
git commit -m "refactor(web): move the office's move, turn and panel machine into a hook"
```

---

### Task 2: Street art

**Files:**
- Create: `web/public/assets/kenney/car-kit/`, `web/public/assets/kenney/city-kit-roads/`, `web/public/assets/kenney/nature-kit/` (the models used, their shared textures, and each `License.txt`)
- Modify: `web/src/office/art.ts`, `README.md` (credits)
- Test: `web/test/art.test.ts` (extend, or create if missing)

**Interfaces:**
- Produces (in `art.ts`):

```ts
/** Car models, at least 6 different (saloon, taxi, van, small truck, …). */
export const CAR_MODELS: readonly string[];
export type StreetPropName = 'lamp' | 'trafficLight' | 'treeA' | 'treeB' | 'treeC';
export const STREET_PROPS: Record<StreetPropName, string | null>;
/** Yaw (radians) that turns a car model to face +z, if the kit's cars face another way. */
export const CAR_FORWARD_YAW: number;
```

`null` in `STREET_PROPS` means "built from simple shapes" (see Step 3).

- [ ] **Step 1: The controller asks the owner**

Before this task is dispatched, the controller lists the three pack URLs (kenney.nl/assets/car-kit, /city-kit-roads, /nature-kit), the zip file names and their sizes, and waits for the owner's yes. Without a yes the task stops.

- [ ] **Step 2: Download into the scratchpad and inspect**

Unzip each pack into its own empty folder in the session scratchpad, never the repo. List its glTF (`.glb`) models. If a pack has none, convert only the needed models once with a script in the scratchpad; only the converted files are committed. For each candidate model, record its bounding box, which way it faces and whether it has its own texture.

- [ ] **Step 3: Choose and commit the models**

- **Cars:** at least 6 different cars.
- **Lamp and traffic light:** City Kit (Roads)'s street lamp and traffic light. If the pack has no traffic light, set `trafficLight: null`; Task 5 builds it from a post and three lamp boxes.
- **Trees:** three Nature Kit trees.

Copy only these models, their shared textures and each pack's `License.txt` into the folders above. Add the README credit: "Car Kit, City Kit (Roads), Nature Kit" join the existing Kenney credit line.

- [ ] **Step 4: Test the art index**

```ts
test('every street model path exists under web/public', /* each CAR_MODELS path and each non-null STREET_PROPS path resolves to a file */);
test('there are at least 6 different car models', /* new Set(CAR_MODELS).size >= 6 */);
```

Run: `pnpm --filter @agent-office/web test -- art`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/public/assets/kenney web/src/office/art.ts web/test/art.test.ts README.md
git commit -m "feat(web): street models from Kenney's Car Kit, City Kit (Roads) and Nature Kit"
```

---

### Task 3: The street layout and its traffic, pure

**Files:**
- Create: `web/src/office/street.ts`
- Test: `web/test/street.test.ts`

**Interfaces:**
- Consumes: `TileRect` from `tiles.ts`.
- Produces (in `street.ts`, no three.js imports):

```ts
export const GROUND: TileRect, FRONT_ROAD: TileRect, SIDE_ROAD: TileRect, CROSSROADS: TileRect;
export const PAVEMENTS: readonly TileRect[];          // 8 rects (§ Global Constraints)
export const STREET_FRAME: TileRect;                   // { x: 0, y: 0, w: 30, h: 23 }
export const SHADOW_BOX: { w: number; d: number };     // { w: 32, d: 25 }
export const CAR_SPEED = 3, CYCLE_S = 8, LANE_LOOP = 72, CAR_GAP = 24, CAR_LEN = 2,
  WALK_SPEED = 1, PERSON_GAP_S = 10, FADE_TILES = 2, FROZEN_T = 2;
export type Road = 'front' | 'side';
export type LightState = 'green' | 'amber' | 'red';
export function lightAt(road: Road, t: number): LightState;
export interface StreetProp { kind: 'lamp' | 'tree' | 'trafficLight'; x: number; y: number; yaw: number; variant: number }
export function streetProps(): readonly StreetProp[];
/** One car or person. `model` indexes CAR_MODELS (cars) or CHARACTERS (people). Hidden: opacity 0. */
export interface Mover { slot: number; model: number; x: number; y: number; heading: number; opacity: number }
export function carsAt(t: number): Mover[];    // always 12, slot order fixed
export function peopleAt(t: number): Mover[];  // always 16, slot order fixed
/** The street's clock for a frame: FROZEN_T under reduced motion, else nowMs / 1000. */
export function streetTime(nowMs: number, reduced: boolean): number;
```

**Cars.**
- A car's distance along its lane is `s = (CAR_SPEED·t + laneOffset + CAR_GAP·k) mod LANE_LOOP`, for k = 0, 1, 2.
- `s` in [0, 70] is on the ground; [70, 72) is hidden.
- Opacity is `clamp(min(s, 70 − s) / FADE_TILES, 0, 1)`, and 0 when hidden.
- **Lane offsets:** choose each lane's offset so that every car's whole time in the crossroads lies inside its road's turn. A car is in the crossroads while any part of it overlaps the crossroads rect, about 8/3 s. Aim to centre that time in the turn: the front lanes are in the crossroads from 0.67 s into each cycle, the side lanes from 4.67 s.
- **Models:** car models go by slot, so neighbouring slots in a lane differ.

**People.**
- The four L-shaped routes follow spec §5.1, on the pavement middles: y 16, y 24, x 23 and x 31.
- Each route has 4 people, two walking each way. Each keeps 0.4 tiles to the right of the route's middle line, in their own walking direction.
- A person's distance is `(WALK_SPEED·t + offset) mod (L + PERSON_GAP_S·WALK_SPEED)`, where L is the route length. They are hidden past L.
- Their start offsets are fixed and uneven.
- Characters are fixed per slot, and no two people on the same route share a character.

**Props.**
- Lamps and trees alternate along each pavement's kerb, 0.3 tiles in from the road, every 6 tiles.
- None goes within 2 tiles of the crossroads or in the lobby doorway.
- Four traffic lights stand at (23.5, 16.5), (30.5, 16.5), (23.5, 23.5) and (30.5, 23.5), each facing the road it controls.
- Tree clusters go on the grass at fixed spots: at least 2 tiles from every road and pavement, and outside the tower.
- `variant` picks treeA/B/C.

- [ ] **Step 1: Write the failing tests**

All sampling runs every 50 ms over t ∈ [0, 72], and again over [1e6, 1e6 + 72]:

```ts
test('cars from the two roads are never in the crossroads together');
test('a car is in the crossroads only during its road\'s turn');
test('every shown car is on its lane line, moving its lane\'s way at 3 tiles/s'); // position deltas between samples
test('cars in a lane stay 24 tiles apart');
test('no car ever stops'); // every sample advances s by CAR_SPEED·0.05 mod LANE_LOOP
test('cars and people are fully opaque more than 2 tiles inside the ground, fading only at the ends');
test('no person ever stands on a road');
test('people walking opposite ways on a route are on opposite sides of its middle');
test('no two people on a route share a character, and each slot keeps its model');
test('lights: front green [0,3) amber [3,4) red [4,8); side green [4,7) amber [7,8) red [0,4)');
test('no prop stands on a road, in the lobby doorway, or within 2 tiles of the crossroads (traffic lights excepted)');
test('tree clusters stay 2 tiles clear of roads and pavements and outside the tower');
test('there are 12 cars and 16 people at every t');
test('streetTime is frozen at FROZEN_T under reduced motion and follows the clock otherwise');
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm --filter @agent-office/web test -- street`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `street.ts`**

- [ ] **Step 4: Run them to make sure they pass**

Run: `pnpm --filter @agent-office/web test -- street`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/street.ts web/test/street.test.ts
git commit -m "feat(web): the street's layout, traffic and people as pure functions of time"
```

---

### Task 4: A camera that frames the street

**Files:**
- Modify: `web/src/office/camera.ts`
- Test: `web/test/camera.test.ts`

**Interfaces:**
- Produces:
  - `MapSize` becomes `{ x?: number; y?: number; w: number; h: number; top: number }`, where `x` and `y` are the map's origin (default 0). `clampCam` and the outline use the origin.
  - `overview(size: MapSize, view: View, frame?: TileRect): Cam` frames `frame` (default: the whole map) up to `size.top`, then clamps to the map.
  - Every existing caller compiles unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
test('a map with an origin clamps the centre inside its own rect'); // GROUND: centre can reach (-24, -24) and (46, 46), not beyond
test('overview with a frame contains the whole frame and the tower height', /* for storeys 1..12, view 1440x900:
  toScreen of every corner of STREET_FRAME at h 0 and at towerHeight(n) is inside the view */);
test('overview in a small view falls back to the smallest zoom, centred on the frame'); // view 400x300, 12 storeys
test('floors without an origin clamp exactly as before at turns 0-3'); // existing frameRect/clampCam cases, turns 1 and 3
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `pnpm --filter @agent-office/web test -- camera`
Expected: FAIL on the new tests only.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @agent-office/web test -- camera`
Expected: PASS, including every existing camera test.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/camera.ts web/test/camera.test.ts
git commit -m "feat(web): camera maps with an origin and a framed overview"
```

---

### Task 5: Drawing the street

**Files:**
- Create: `web/src/office/scene/Street.tsx`
- Modify: `web/src/office/scene/Tower.tsx` (remove the plot: `PLOT`, `PLOT_COLOUR`, its mesh, ref and fade)
- Test: none of its own (it is WebGL drawing; `streetTime` is tested in Task 3). Task 6's manual check and Task 7's browser tests cover it.

**Interfaces:**
- Consumes:
  - `street.ts` (Task 3) and `art.ts` (Task 2);
  - `cloneCharacter`, `useOfficeModels` and `boxOf` from `models.tsx`;
  - `setOpacity` from `scene/Floor.tsx`;
  - `Staging` from `transition.ts`;
  - `prefersReducedMotion` from `motion.ts`, and `streetTime` from `street.ts`.
- Produces:

```ts
/** What the street drew last frame, for the dev hook. */
export interface StreetState { opacity: number; cars: number; people: number; frozen: boolean; t: number }
export function Street({ stagingRef, stateRef }: {
  stagingRef: { current: Staging };
  stateRef: { current: StreetState };
}): JSX.Element;
```

**What Street draws**
- **Ground:** grass over `GROUND`.
- **Roads:** asphalt over both road rects.
- **Pavements:** a light grey pavement over each pavement rect, raised 0.05.
- **Road markings:** a dashed centre line on each road outside the crossroads, with dashes 1 tile long and gaps 1 tile.
- These flat parts are a few meshes, sharing geometry.
- **Props:** one `InstancedMesh` per prop model, from `streetProps()`. If `STREET_PROPS.trafficLight` is `null`, build the traffic light from simple shapes: a post and a head with three lamp boxes.
- **Lights:** traffic light lamps show `lightAt(road, t)`. The lit lamp is bright and the others are dark.
- **Cars:** a pool of 12 car meshes, one per slot, with each slot's model fixed.
- **People:** a pool of 16 character rigs from `cloneCharacter`, with the ring hidden, playing the walk clip.

**Every frame**
- `t = streetTime(performance.now(), prefersReducedMotion())`.
- The street's opacity is `stagingRef.current.others`. At 0 the street group is hidden and nothing else is done.
- Otherwise, position, turn and fade every mover from `carsAt(t)` / `peopleAt(t)`, multiplying each mover's opacity by the street's.
- Advance the people's mixers only when not frozen.
- Update the traffic lights.
- Write `stateRef.current`: `cars` and `people` count the movers with opacity above 0 while the street shows, and are 0 when it's hidden.

**Shadows and loading**
- **Shadows:** cars, people and props cast shadows, and the ground, roads and pavements receive them.
- **Loading and failures:** each kind (cars, lamps, trees, traffic lights, people) sits in its own error boundary and its own `<Suspense fallback={null}>`. A failure there logs one warning and drops only that kind. These boundaries never call the scene's `onError`. The street's flat parts need no models.

- [ ] **Step 1: Implement `Street.tsx` and remove the plot from `Tower.tsx`**

Dispose of whatever Street creates on unmount: rigs, cloned materials and geometries.

- [ ] **Step 2: Run the unit tests and typecheck**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS. Street is not mounted yet. The building view shows the tower on the page background until Task 6, which is fine.

- [ ] **Step 3: Commit**

```bash
git add web/src/office/scene/Street.tsx web/src/office/scene/Tower.tsx
git commit -m "feat(web): draw the street: ground, roads, props, cars and people"
```

---

### Task 6: Wire the street into the office view

**Files:**
- Modify: `web/src/office/OfficeMap.tsx`, `web/src/office/useOfficeMoves.ts`, `web/src/office/scene/Lights.tsx` (only if its props need to change)

**Interfaces:**
- Consumes:
  - `Street` and `StreetState` (Task 5);
  - `GROUND`, `STREET_FRAME` and `SHADOW_BOX` (Task 3);
  - `overview(size, view, frame)` and `MapSize` with an origin (Task 4);
  - `useOfficeMoves` (Task 1).
- Produces: the dev hook `window.__agentOfficeStreet = () => StreetState`, a copy of `stateRef.current`, added and removed with the other dev hooks.

**Changes**
- The building view's map size is `{ ...GROUND, top: towerHeight(floors.length) }`. `buildingCam()` uses `overview(size, view, STREET_FRAME)`, still placed beside an open agent panel as today. The floor size is unchanged.
- Mount `<Street stagingRef={stagingRef} stateRef={streetState} />` inside the Canvas, next to `Tower`.
- Put Street outside the Suspense that holds `<Ready>`, so the loading notice never waits for the street.
- Put Street inside the outer `SceneBoundary` only.
- While the tower shows, the lights' shadow box is `SHADOW_BOX.w × SHADOW_BOX.d × towerHeight`. Inside a floor it stays `FLOOR_W × FLOOR_D × WALL_HIGH`.

- [ ] **Step 1: Wire it**

- [ ] **Step 2: Check by hand on a throwaway stack**

Use the throwaway stack:
- a temp `AGENT_OFFICE_HOME`;
- the fixture roster copied into a temp git repo, passed as `AGENT_OFFICE_ROSTER_URL=file://…`;
- `AGENT_OFFICE_ENGINE=fake` and `AGENT_OFFICE_FAKE_SCRIPT=$PWD/web/e2e/fake-script.json`;
- `pnpm dev`.

Hire a few agents. Then check and screenshot:
- the building view shows the tower on the corner, with both roads in view;
- cars pass the crossroads without meeting;
- people walk the pavements;
- lamps, trees and lights stand at the kerbs, and the lights change;
- entering a floor fades the street with the tower, and leaving brings it back;
- panning stops at the edge of the ground;
- with Reduce Motion emulated, the street is frozen.

Stop your servers and delete the temp folders.

- [ ] **Step 3: Run every check**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck && pnpm test:e2e`
Expected: all pass. A browser test that pinned the old building framing is updated to the new framing, and the report says which tests changed and why.

- [ ] **Step 4: Commit**

```bash
git add web/src/office
git commit -m "feat(web): the tower stands on the street in the building view"
```

---

### Task 7: Browser tests for the street

**Files:**
- Modify: `web/e2e/office.spec.ts`, `web/e2e/helpers.ts`

**Interfaces:**
- Consumes: `__agentOfficeStreet()` (Task 6); the existing helpers `enterFloorOf`, `enterFloor`, `waitUntilStill`, `floorOf`.
- Produces in `helpers.ts`: `export async function street(page: Page): Promise<{ opacity: number; cars: number; people: number; frozen: boolean; t: number }>`, which polls until the hook exists. The type is written out because e2e code does not import from `web/src`.

- [ ] **Step 1: Write the tests**

```ts
test('the building view shows the street', /* opacity 1, cars >= 1, people >= 1 */);
test('entering a floor hides the street and leaving shows it again', /* after enter: opacity 0, cars 0, people 0; after Building: opacity 1 */);
test('with reduced motion the street stands still', /* two readings 1 s apart: frozen true, same t */);
test('a street model that fails to load leaves the office working', /* route-abort car-kit, city-kit-roads, nature-kit only;
  office-unavailable absent, office-loading gone, a floor can be entered and left, a team-row click lands on the floor */);

test.describe('the street, with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('the street moves', /* two readings 1 s apart: frozen false, t advanced by about 1 */);
  test('the street fades during an enter', /* read in one page.evaluate right after the sign click: moving true and 0 < opacity < 1 on a later frame */);
  test('switching reduced motion on freezes the street at once', /* page.emulateMedia({ reducedMotion: 'reduce' }) → next reading frozen true */);
});
```

- [ ] **Step 2: Run the browser tests**

Run: `pnpm test:e2e`
Expected: all pass. Run it three times; fix any flake at its cause, not with retries or fixed sleeps.

- [ ] **Step 3: Commit**

```bash
git add web/e2e
git commit -m "test(web): browser tests for the street"
```

---

### Task 8: Performance check and README

**Files:**
- Modify: `README.md`
- Use (not committed): a probe script in the session scratchpad.

- [ ] **Step 1: Measure**

Set up the throwaway stack with 40 agents across 5 departments, 3 of them working. Measure in headless Chromium (`--use-angle=metal`) at 1440 × 900 @2×, with `reducedMotion: 'no-preference'`. Record the average fps and the worst frame with `requestAnimationFrame`, cross-checked with `?stats=1` (`office-fps`):
- in the building view with the street, for 10 s;
- inside the busiest floor, for 10 s;
- through 5 enter/leave cycles (report the worst frame).

Expected: 60 fps in both views. If the building view misses:
1. limit shadow casting to the tower and measure again;
2. then halve the people and measure again.

Report every result. Commit a fallback only if it was needed.

- [ ] **Step 2: Update the README's first paragraph**

It should say the building stands on a street corner, with cars and people passing.

- [ ] **Step 3: Run the full checks**

Run: `pnpm test && pnpm typecheck && pnpm test:e2e`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: describe the street"
```

Put the measured numbers in the pull request body.
