# Isometric Office Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redraw the pixel office as a smooth isometric 3D office: Kenney CC0 models, three.js through React Three Fiber, a fixed orthographic camera. The floor plan, wandering, panels and status rules stay as they are.

**Architecture:**
- New pure modules do the maths and the data, and are unit-tested in Node:
  - `iso.ts`: projection;
  - `camera.ts`: rewritten on top of `iso`;
  - `hit.ts`, `look.ts`;
  - `art.ts`: the model index;
  - `scene/parts.ts`: the layout turned into placed pieces.
- Thin React Three Fiber components draw those pieces: `scene/Building.tsx`, `scene/Agents.tsx` and `scene/Screens.tsx`.
- `OfficeMap.tsx` owns the `<Canvas>`, input, the frame loop and the DOM labels.
- The old 2D modules are first renamed to `*2d.ts`, so every task leaves the app building and tested. They are deleted in Task 6.

**Tech Stack:**
- TypeScript (strict, ESM), React 19 and Zustand;
- three.js `^0.187`, `@react-three/fiber` `^9.8`, `@react-three/drei` `^10.7` and `@types/three` `^0.187`;
- Vitest and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-isometric-office-design.md`. It builds on `docs/superpowers/specs/2026-12-04-pixel-office-design.md`.

## Global Constraints

- **Branch:** `feature/isometric-office`, off `develop`, with one pull request into `develop`. Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Public repo:** no personal names, emails, private paths or keys in any committed file.
- **Never:**
  - run `pnpm spike` or `pnpm test:smoke`, or call the real Claude API;
  - read `~/.claude`;
  - use a real API key.
- **Untouched:** `server/`, `shared/`, `web/src/state/` and `web/src/panels/`.
- **Unchanged modules:** `tiles.ts`, `path.ts`, `colour.ts`, `visual.ts`, `motion.ts` and `wheel.ts`, together with their tests.
- **Art:**
  - only Kenney "Furniture Kit" and "Mini Characters" (CC0), plus simple shapes;
  - files are `.glb` under `web/public/assets/kenney/furniture-kit/` and `web/public/assets/kenney/mini-characters/`;
  - human characters only.
- **World:**
  - tile `(x, y)` is the world square from `(x, 0, y)` to `(x+1, 0, y+1)`, so the grid's y is three.js `z`;
  - `WALL_HIGH = 2.5`, `WALL_LOW = 0.3` and `FIGURE_H = 0.9`.
- **Camera:**
  - view direction from target to camera is `(1, 1, 1)/√3`: pitch 35.264°, yaw 45°, looking from the front-right corner;
  - `ZOOMS = [16, 24, 36, 54, 80]` screen px per world unit;
  - a glide takes 600 ms;
  - a drag under 4 px is a click;
  - the device pixel ratio is capped at 2.
- **Status screen colours:**
  - off `#2b2f36`;
  - working `#dbeafe` (emissive);
  - waiting `#f59e0b`;
  - alert `#ef4444`.
- **Motion:**
  - typing bob 0.03 units every 250 ms;
  - wander rules and speed unchanged (3 tiles/s);
  - under reduced motion, agents stay seated and animations hold their first frame.
- **Copy:**
  - loading: "Setting up the office…" (`office-loading`);
  - failure: "The office couldn't be drawn. Your team is still in the Team list." (`office-unavailable`).
- **Test ids:**
  - kept: `office-map`, `office-fps`, `overview-button`, `lobby-hiring-desk`, `lobby-project-board`, `room-sign-<division>`, `agent-tag-<id>`, `agent-bubble-<id>`, `agent-flag-<id>`, `agent-clock-<id>`, `agent-alert-<id>` and `agent-tick-<id>`;
  - removed: `office-art-missing`;
  - new: `office-loading` and `office-unavailable`.
- **Dev-only hooks** (`import.meta.env.DEV`):
  - `window.__agentOfficeCamera()` returns `{cx, cy, zoom, gliding}`, now in tiles and px per unit;
  - `window.__agentOfficeWalkers()`;
  - new: `window.__agentOfficeScreenPoint(agentId)` returns the viewport `{x, y}` of the figure's middle, or `null`;
  - the `?wander=fast` and `?stats=1` queries.
- **Commands:**
  - unit tests: `pnpm --filter @agent-office/web test`;
  - types: `pnpm typecheck`;
  - browser tests: `pnpm test:e2e`, run in the foreground;
  - everything: `pnpm test`.

## Spec corrections (rulings made while planning)

1. **Tile diamond.**
   - A pitch of 35.264° (true isometric, spec §7) draws a tile as a diamond √3 times as wide as it is tall, not 2:1.
   - The named angle wins. This plan's PR corrects spec §7 and §10 to say √3:1.
2. **Room plant.**
   - The back-left inner corner, `(inner.x, inner.y + ROOM_BACK)`, is where the left window spot stands.
   - The plant takes that tile, and the left window spot moves one tile toward the front, to `(inner.x, inner.y + ROOM_BACK + 1)`.
3. **The back band.**
   - In the grid, the 2 `backWall` rows plus the room's top wall row stand for the back wall.
   - In 3D they are one solid block `WALL_HIGH` tall. Window-wall models sit on its south face at each `windows` x.
4. **Which walls are low.**
   - A `wall` tile is low (`WALL_LOW`) when its north, west or north-west neighbour is floor-like (`floor`, `door`, `desk`, `chair`, `furniture`). Otherwise it is `WALL_HIGH`.
   - This gives full back and left walls and low front and right walls, as in spec §4.
   - Where two rooms share a wall, low wins, so every room can be seen into.
   - Doors are gaps, so the doorway model isn't used.
5. **Plain walls** are instanced boxes in one wall colour, `#ece8e1`, so the kit's wall panel is used only for windows.
6. **Computer screens.** The status colour is a separate emissive plane on the screen's front face, sized by `SCREEN_FACE` in `art.ts`. That way it doesn't depend on the model's material names.
7. **New pure modules** not listed in spec §8, so the rules can be unit-tested:
   - `art.ts`: model paths and clip names;
   - `scene/parts.ts`: the layout turned into placed pieces;
   - `icons.ts`: the four status icon grids moved out of `sprites.ts`, with `gridCanvas` moved out of `render.ts`.
8. **Compact name tags** show when `zoom < 36`, which is the two smallest levels.

## Review Focus

1. **A model file or its texture is missing or blocked.**
   - **Expected:** `office-unavailable` shows, and the Team list, hiring and the agent panel still work.
   - Pinned in Task 1 (`art.test.ts`: every referenced file exists) and Task 7 (e2e `office shows a message when it can't be drawn`).
2. **WebGL is not available.**
   - **Expected:** the same message, and no crash.
   - Pinned in Task 7: e2e `no WebGL shows the message`, which stubs `getContext` to return `null` for webgl.
3. **Agents overlap on screen, or one stands in front of a tall wall.**
   - **Expected:** the agent nearer the camera, the one with the larger `x + y`, wins. An agent always wins over the floor behind it.
   - Pinned in Task 3: `hit` tests.
4. **The view is narrower than the agent panel**, or the office is far taller than the view.
   - **Expected:** framing uses the whole view. Overview falls back to zoom 16 on the lobby.
   - Pinned in Task 2: camera tests.
5. **A hire or fire changes the instance counts after the scene is built.**
   - **Expected:** new desks and rooms appear, and fired agents' desks go.
   - Pinned in Task 4 (`parts` counts follow the layout) and the controller's visual check after Task 5.

---

## File map

| File | Job | Task |
|---|---|---|
| `web/public/assets/kenney/furniture-kit/*`, `web/public/assets/kenney/mini-characters/*` | The models used, their textures and the licences. | 1 |
| `web/src/office/art.ts` | Model paths, the character list, clip names, the clothes material, `FURNITURE_SCALE` and `SCREEN_FACE`. | 1 |
| `web/src/office/iso.ts` | Projection, outlines and facing yaw. | 2 |
| `web/src/office/camera.ts` | Rewritten. The old file becomes `camera2d.ts`. | 2 |
| `web/src/office/hit.ts`, `look.ts` | Rewritten. The old files become `hit2d.ts` and `look2d.ts`. | 3 |
| `web/src/office/layout.ts`, `wander.ts` | Room plant; four-way facing. | 3 |
| `web/src/office/scene/parts.ts` | Pure: `OfficeMap` turned into placed pieces. | 4 |
| `web/src/office/models.ts` | Loading, cloning, tinting and the simple-shape pieces. | 4 |
| `web/src/office/scene/{Building,Agents,Screens}.tsx` | Drawing. | 4 |
| `web/src/office/OfficeMap.tsx`, `Labels.tsx` | Canvas, loop, input, labels and hooks. | 5 |
| `web/src/office/icons.ts` | Status icon grids and `gridCanvas`. | 6 |
| `web/e2e/office.spec.ts` | Browser tests. | 7 |

---

### Task 1: Kenney models and the art index

**Controller, before dispatching:**
1. In the built-in browser, find the download zip URL and size for both packs on kenney.nl.
2. Ask the owner, naming each file and its size.
3. Dispatch only after a clear yes.
4. Put the URLs in the dispatch.

**Files:**
- Create: `web/public/assets/kenney/furniture-kit/` and `web/public/assets/kenney/mini-characters/`, each holding the chosen `.glb` files, any texture files they reference (at the same relative paths), and the pack's `License.txt`
- Create: `web/src/office/art.ts`, `web/test/art.test.ts`

**Interfaces:**
- Produces (`art.ts`, with no three.js imports):
  ```ts
  export type FurnitureName = 'floor' | 'desk' | 'screen' | 'keyboard' | 'chair' | 'sofa' | 'plantA' | 'plantB'
    | 'coffee' | 'hiringDesk' | 'windowWall';
  export const FURNITURE: Record<FurnitureName, string>; // URL paths, e.g. '/assets/kenney/furniture-kit/desk.glb'
  export const CHARACTERS: readonly string[];            // URL paths, human characters only
  export const CLIPS: { walk: string; idle: string; sit: string | null };
  export const CLOTHES_MATERIAL: string | null;          // null → the agent stands on a colour ring
  export const FURNITURE_SCALE: number;                  // world units per model unit (a floor tile is 1×1)
  export const SCREEN_FACE: { w: number; h: number; y: number; z: number }; // emissive plane on the screen model, world units
  ```

- [ ] **Step 1: Download each zip into its own new, empty directory in the scratchpad (not the repo), and unzip it there.**
- [ ] **Step 2: Inspect.**
  - Run `pnpm dlx @gltf-transform/cli@4 inspect <file>` on the candidate models.
  - Note each file's materials, animation names, bounds and external `uri`s.
  - If a needed model has no `.glb`/`.gltf`, stop and report BLOCKED with what the pack does have.
- [ ] **Step 3: Choose and copy.**
  - Pick the furniture pieces for each `FurnitureName`.
  - Pick every human Mini Character: no robots, zombies, skeletons, aliens or other non-humans.
  - Copy only those files, their referenced textures and the two `License.txt` files into the folders above.
- [ ] **Step 4: Write the failing test `web/test/art.test.ts`.** Read each `.glb`'s JSON chunk with `node:fs`: bytes 12–20 are the chunk header, then comes the JSON.
  ```ts
  it('every model path exists under web/public')                  // FURNITURE values and CHARACTERS
  it('every external uri a model references exists')            // images[].uri and buffers[].uri, relative to the .glb
  it('has at least 10 human characters', () => {
    expect(CHARACTERS.length).toBeGreaterThanOrEqual(10);
    for (const c of CHARACTERS) expect(c).not.toMatch(/robot|zombie|skeleton|alien|ghost|orc|monster/i);
  });
  it('every character has the walk and idle clips, and sit when CLIPS.sit is set')
  it('every character has CLOTHES_MATERIAL when it is set')
  ```
- [ ] **Step 5: Run `pnpm --filter @agent-office/web test -- art`.** Expected: FAIL, because `art.ts` is missing.
- [ ] **Step 6: Write `art.ts` from what Step 2 found.**
  - Measure `FURNITURE_SCALE` from the floor model's bounds.
  - Measure `SCREEN_FACE` from the screen model's bounds.
  - Add a header comment recording:
    - whether the clothes are a separate material (clothes tint or colour ring);
    - whether a sit clip exists (sitting, or standing behind the desk).
- [ ] **Step 7: Run the test again.** Expected: PASS.
- [ ] **Step 8: Commit.** `git commit -m "feat(web): Kenney furniture and character models with an art index"`. Report the two fallback decisions in the report's first lines.

---

### Task 2: Isometric maths and the camera

**Files:**
- Modify: `web/package.json` and the lockfile. Run `pnpm --filter @agent-office/web add three@^0.187 @react-three/fiber@^9.8 @react-three/drei@^10.7` and `pnpm --filter @agent-office/web add -D @types/three@^0.187`.
- Rename: `git mv web/src/office/camera.ts web/src/office/camera2d.ts` and `git mv web/test/camera.test.ts web/test/camera2d.test.ts`. Update the imports in `render.ts`, `hit.ts`, `Labels.tsx`, `OfficeMap.tsx` and the moved test. No other change.
- Create: `web/src/office/iso.ts`, `web/src/office/camera.ts`, `web/test/iso.test.ts`, `web/test/camera.test.ts`

**Interfaces:**
- Produces (`iso.ts`):
  ```ts
  export const WALL_HIGH = 2.5, WALL_LOW = 0.3, FIGURE_H = 0.9;
  export const CAMERA_DIR: readonly [number, number, number]; // (1,1,1)/√3, target → camera
  export interface WorldPt { x: number; h: number; y: number } // tiles, height, tiles
  export interface ScreenPt { x: number; y: number }
  export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }
  export type Facing = 'up' | 'down' | 'left' | 'right'; // -y, +y, -x, +x
  /** Zoom-1 screen offset from the world origin, y down: x = (p.x - p.y)/√2, y = (p.x + p.y)/√6 - p.h·√(2/3). */
  export function project(p: WorldPt): ScreenPt;
  /** The inverse of project at h = 0. */
  export function floorAt(s: ScreenPt): { x: number; y: number };
  /** Zoom-1 screen bounds of the box over `rect` from height 0 to `height`. */
  export function outline(rect: TileRect, height: number): Bounds;
  /** Yaw (radians, about +y) turning a model that faces +z toward `f`: down 0, right π/2, up π, left -π/2. */
  export function facingYaw(f: Facing): number;
  ```
- Produces (`camera.ts`): the same exports and names as `camera2d.ts`, with these changes:
  - `Cam { cx; cy; zoom }`: `cx` and `cy` are the floor point at the view centre, in tiles; `zoom` is screen px per world unit;
  - `MapSize { w; h }` is in tiles;
  - `ZOOMS = [16, 24, 36, 54, 80]`;
  - `toScreen(cam, view, p: WorldPt): ScreenPt`;
  - `toFloor(cam, view, s: ScreenPt): Pt`, which replaces `toMap`;
  - `frameRect(rect: TileRect, view, size)`;
  - `snapCam` is dropped.
  - `GLIDE_MS`, `AGENT_PANEL_PX`, `coveredWidth`, `clampCam`, `overview`, `zoomAt`, `panBy`, `glideAt`, `shiftForPanel` and `framedBeside` keep their signatures.
- **Rules:**
  - **Clamp:** the centre's zoom-1 screen point is clamped into `outline({0,0,w,h}, WALL_HIGH)`, with the right edge widened by `covered / 2 / zoom`.
  - **Fit:** a box fits at a zoom when its outline times that zoom fits the view.
  - **Overview:** the office box with `WALL_HIGH`, centred on the outline's centre. If no level fits, zoom 16 on the lobby centre.
  - **`frameRect`:** the rect grown by 1 tile each side, with `WALL_HIGH`.
  - **Screen shifts** (`panBy`, `zoomAt`, `shiftForPanel`, `framedBeside`) go through `project`/`floorAt`.

- [ ] **Step 1: Rename the 2D camera, update its imports, run `pnpm typecheck && pnpm --filter @agent-office/web test`.** Expected: PASS. Commit: `refactor(web): keep the 2D camera as camera2d while the isometric one is built`.
- [ ] **Step 2: Write `iso.test.ts`.**
  ```ts
  it('a tile is a diamond √3 times as wide as tall', ...)
  // project corners (0,0),(1,0),(1,1),(0,1) at h 0: top (0,0), right (√2/2, 1/√6), bottom (0, 2/√6), left (-√2/2, 1/√6)
  it('floorAt inverts project at h 0', ...)                        // 20 points, toBeCloseTo 9
  it('outline contains every corner of its box', ...)
  it('height moves a point straight up the screen by h·√(2/3)', ...)
  it('facingYaw: down 0, right π/2, up π, left -π/2', ...)
  ```
- [ ] **Step 3: Write `camera.test.ts`.** Port every case in `camera2d.test.ts` to tile units and the new zooms, then add:
  ```ts
  it('toScreen matches three.js', ...)
  // OrthographicCamera(-w/2, w/2, h/2, -h/2, 0.1, 1000), zoom = cam.zoom, position = (cx,0,cy) + CAMERA_DIR·200,
  // lookAt (cx,0,cy); Vector3(x,h,y).project(c) → ((v.x+1)/2·w, (1-v.y)/2·h) equals toScreen to 1e-6, for 10 points
  it('overview fits the whole office outline at the largest level', ...)
  it('overview falls back to 16 on the lobby when nothing fits', ...)
  it('frameRect includes the full-height walls of the room', ...)  // outline(grown rect, 2.5)·zoom fits; next level does not
  it('zoomAt keeps the floor point under the pointer still', ...)
  it('framedBeside centres the room in the uncovered part', ...)
  it('coveredWidth is 0 when the view is narrower than the panel allows', ...)
  ```
- [ ] **Step 4: Run both tests.** Expected: FAIL, because the modules are missing.
- [ ] **Step 5: Implement `iso.ts` and `camera.ts`.**
- [ ] **Step 6: Run `pnpm --filter @agent-office/web test && pnpm typecheck`.** Expected: PASS.
- [ ] **Step 7: Commit.** `feat(web): isometric projection and camera`.

---

### Task 3: Hit testing, looks, the room plant and four-way facing

**Files:**
- Rename: `hit.ts` → `hit2d.ts` and `look.ts` → `look2d.ts`, with their tests (`hit2d.test.ts`, `look2d.test.ts`). Update the imports in `render.ts` and `OfficeMap.tsx`.
- Create: `web/src/office/hit.ts`, `web/src/office/look.ts`, `web/test/hit.test.ts`, `web/test/look.test.ts`
- Modify: `web/src/office/layout.ts`, `web/src/office/wander.ts`, `web/test/layout.test.ts`, `web/test/wander.test.ts`
- Modify: `web/src/office/render.ts`, minimally: flip when `facing === 'left'`, and draw walk frame 0. It is deleted in Task 6.

**Interfaces:**
- Consumes: `iso.ts` and `camera.ts` from Task 2, and `CHARACTERS` from Task 1.
- Produces:
  ```ts
  // wander.ts
  export interface Walker { agentId: number; x: number; y: number; facing: Facing; mode: WalkMode; spotId: string | null } // `frame` removed
  // hit.ts
  export type MapHit = /* unchanged */;
  export function hitTest(map: OfficeMap, walkers: readonly Walker[], cam: Cam, view: View, s: ScreenPt): MapHit;
  // look.ts
  export function hashId(agentId: number): number;            // unchanged FNV-1a
  export function lookFor(agentId: number, characters?: readonly string[]): string; // characters[hashId % length], default CHARACTERS
  export type ScreenState = 'off' | 'on' | 'waiting' | 'alert';
  export function screenState(v: AgentVisual): ScreenState;   // alert if v.alert; waiting_for_you → waiting; working → on; else off
  export const SCREEN_COLOURS: Record<ScreenState, string>;   // off #2b2f36, on #dbeafe, waiting #f59e0b, alert #ef4444
  export function typingBob(now: number, reduced: boolean): number; // reduced ? 0 : (floor(now / 250) % 2) * 0.03
  ```
- **Hit rules:**
  - **Agent rectangle:** the agent's figure runs from the foot `(x+0.5, 0, y+0.5)` to the head (`h = FIGURE_H`). On screen it spans `±0.3·zoom` px across the foot's x and from the head's y to the foot's y, grown by 4 px.
  - **Overlaps:** agents are tested from the largest `x + y` down, and the first hit wins.
  - **Floor:** otherwise, `toFloor` gives the tile, then hiring desk, board, room or null, as before.
- **Facing:**
  - while walking, a nonzero `dx` gives `right` or `left`; otherwise `dy < 0` gives `up` and `dy > 0` gives `down`;
  - seated agents face `up`, toward the desk.

- [ ] **Step 1: Do the renames and update the imports, then run typecheck and the tests.** Expected: PASS. Commit: `refactor(web): keep the 2D hit and look modules aside`.
- [ ] **Step 2: Write the failing tests.**
  ```ts
  // hit.test.ts (camera from Task 2, cam centred on the map at zoom 36)
  it('clicks an agent at the middle of its figure')
  it('the 4px margin counts: 3px outside hits, 6px outside does not')
  it('overlapping agents: the one with larger x + y wins')
  it('an agent in front of a tall back wall still wins over the floor')
  it('hiring desk, board, room and nothing, through the floor projection')
  // look.test.ts
  it('the same id always gives the same character')
  it('only listed (human) characters are chosen')               // ids 1..500 all in CHARACTERS
  it('spreads ids over at least half the characters')           // ids 1..200
  it('screenState: alert beats waiting beats working; idle, queued and done are off')
  it('typingBob alternates 0 and 0.03 every 250 ms, and is 0 under reduced motion')
  // layout.test.ts (add)
  it('every room has a plant at its back-left floor corner, on a furniture tile')
  it('no spot sits on a plant, and every spot is reachable from its room door')  // findPath
  // wander.test.ts (add, and drop `frame` from existing expectations)
  it('facing follows the path in all four directions')
  it('a seated walker faces up')
  ```
- [ ] **Step 3: Run them.** Expected: FAIL.
- [ ] **Step 4: Implement `hit.ts`, `look.ts`, the `layoutOffice` plant (with the window spot moved, ruling 2) and the `Wander` facing change.**
- [ ] **Step 5: Run `pnpm --filter @agent-office/web test && pnpm typecheck`.** Expected: PASS.
- [ ] **Step 6: Commit** in two commits:
  - `feat(web): isometric hit testing and character looks`;
  - `feat(web): room plants and four-way facing`.

---

### Task 4: Models and the scene

**Files:**
- Create: `web/src/office/scene/parts.ts`, `web/test/parts.test.ts`, `web/src/office/models.ts`, `web/src/office/scene/Building.tsx`, `web/src/office/scene/Agents.tsx`, `web/src/office/scene/Screens.tsx`

**Interfaces:**
- Consumes: `art.ts`, `iso.ts`, `look.ts`, `layout.ts` and `wander.ts` (`Walker`).
- Produces:
  ```ts
  // scene/parts.ts (pure)
  export interface Placed { x: number; y: number; yaw: number }      // world x, world z (tile units), yaw
  export interface Block { rect: TileRect; h: number }
  export interface BuildingParts {
    floors: Array<{ x: number; y: number; color: string }>;           // every non-void, non-wall tile
    walls: Block[];                                                   // ruling 3 bands + ruling 4 tiles
    windows: Placed[];                                                // south face of each back band, at windows[].x + 0.5
    desks: Array<Placed & { agentId: number }>;                       // centred on the 2×1 desk rect
    screens: Array<Placed & { agentId: number }>;                     // over the chair's column, facing +y (yaw 0)
    keyboards: Placed[]; chairs: Array<Placed & { agentId: number }>;
    plants: Placed[]; sofas: Placed[];
    coffee: Placed; water: Placed; hiringDesk: Placed; board: Placed;
  }
  export function buildingParts(map: OfficeMap, opts: { sitting: boolean }): BuildingParts;
  // Floor colours: lobby and corridor #d4d8de; a room's tiles are a 25 % mix of its colour into #d4d8de.
  // When !sitting, each chair sits half a tile further +y (pushed back).
  // models.ts
  export function useOfficeModels(): OfficeModels; // useGLTF on every FURNITURE and CHARACTERS path; suspends while loading
  export function cloneCharacter(models: OfficeModels, path: string, colour: string): CharacterRig;
  // CharacterRig: { root: Object3D; mixer: AnimationMixer; actions: { walk; idle; sit: AnimationAction | null }; ring: Mesh | null }
  // Scaled so its height is FIGURE_H; clothes tinted when CLOTHES_MATERIAL is set (material cloned per agent), else a ring.
  export function WaterCooler(props: Placed): JSX.Element;  // pale blue bottle (#bfe3f5) on a white box
  export function ProjectBoard(props: Placed): JSX.Element; // whiteboard on two legs, three notes (#fde68a, #a7f3d0, #bfdbfe)
  // scene/Building.tsx
  export function Building({ parts }: { parts: BuildingParts }): JSX.Element;
  // scene/Agents.tsx
  export function Agents({ walkersRef, looks, colours, visuals, reducedRef }: AgentsProps): JSX.Element;
  // scene/Screens.tsx
  export function Screens({ screens, visuals }: { screens: BuildingParts['screens']; visuals: ReadonlyMap<number, AgentVisual> }): JSX.Element;
  ```
- **Drawing rules:**
  - **`Building`:**
    - floors and walls are `InstancedMesh`es with per-instance colour; walls use `#ece8e1`;
    - each Kenney model used more than once goes through drei `<Merged>`, so there is one draw call per mesh;
    - each instanced mesh is keyed on its count, so a hire or fire rebuilds it;
    - one directional light casts shadows, with its shadow camera covering the office;
    - there is also an ambient light.
  - **`Agents`:**
    - one rig per agent;
    - `useFrame` sets the position `(x+0.5, bob, y+0.5)` and the yaw from `facingYaw`;
    - it plays walk while walking, idle while staying, and sit (or idle) while seated, cross-fading over 0.15 s;
    - it advances the mixers only when not under reduced motion;
    - rigs are disposed when an agent goes.
  - **`Screens`:**
    - one plane per screen, `SCREEN_FACE` in front of the model, on `MeshStandardMaterial` with colour and emissive from `SCREEN_COLOURS`;
    - `emissiveIntensity` is 1 for `on` and 0.4 for the others.

- [ ] **Step 1: Write `parts.test.ts`.** Use the two-department layout from `layout.test.ts`.
  ```ts
  it('back bands and left walls are 2.5 high; front and right walls are 0.3')  // check named tiles of a left and a right room
  it('the lobby wall shared with a room is low')
  it('one desk, screen, keyboard and chair per agent, and one window per room window')
  it('room floors are tinted, lobby and corridor are #d4d8de')
  it('counts follow the layout: firing an agent removes its desk pieces')
  it('without sitting, chairs are pushed half a tile back')
  ```
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement `parts.ts`, then run the test.** Expected: PASS.
- [ ] **Step 4: Implement `models.ts` and the three scene components.** They are not mounted yet. `pnpm typecheck` must pass.
- [ ] **Step 5: Run `pnpm --filter @agent-office/web test && pnpm typecheck`.** Expected: PASS.
- [ ] **Step 6: Commit** in two commits:
  - `feat(web): office building parts from the floor plan`;
  - `feat(web): isometric scene components`.

---

### Task 5: The office view

**Files:**
- Rewrite: `web/src/office/OfficeMap.tsx`
- Modify: `web/src/office/Labels.tsx`, `web/test/labels.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–4.
- **Labels:**
  - an anchor's `at` becomes a `WorldPt`;
  - `positionLabels(registry, cam, view, walkers)` uses `camera.toScreen`;
  - an agent tag follows its walker at `(x+0.5, FIGURE_H + 0.2, y+0.5)`;
  - a room sign sits at `(inner.x + inner.w/2, WALL_HIGH, inner.y + ROOM_BACK)`;
  - the lobby buttons sit at the piece's centre, at `h = 1.2`;
  - the anchor's `zIndex` is `round((x + y) · 100)`;
  - `COMPACT_BELOW = 36`;
  - status icons still come from `sprites`/`render` until Task 6.
- **`OfficeView`:**
  - keeps its export, its store reads, `targetCam`, `framed`, the panel logic, the resize observer (keep centre and zoom, then clamp), wheel and drag handling and `useTickClock`, all moved to tile units;
  - a working agent gets `typingBob` added to its height in `Agents`;
  - **structure:**
    - a `<Canvas orthographic dpr={[1, 2]} shadows frameloop={visible ? 'always' : 'never'}>`;
    - inside it, a `Driver` component, outside any `Suspense`, whose `useFrame`:
      - steps `wander` (dt capped at 100 ms);
      - applies the glide;
      - sets the three.js camera: frustum ±view/2 px, `zoom = cam.zoom`, position = target + `CAMERA_DIR`·200, looking at `(cx, 0, cy)`;
      - calls `positionLabels`;
      - updates `office-fps`;
    - `<Suspense fallback={null}>` around `Building`, `Agents` and `Screens`, inside an error boundary;
  - **loading and failure:**
    - `office-loading` shows until the models report ready;
    - `office-unavailable` shows when `webglAvailable()` is false or the boundary catches an error;
    - when unavailable, the Canvas isn't mounted;
  - pointer events attach to the wrapper `div`, with `hitTest` from Task 3.
  - **Hooks:**
    - `__agentOfficeCamera` and `__agentOfficeWalkers` keep their shapes;
    - `__agentOfficeScreenPoint(id)` returns the canvas rect origin plus `toScreen` of `(x+0.5, FIGURE_H/2, y+0.5)`.
  - `office-art-missing` is removed.

- [ ] **Step 1: Update `labels.test.ts`.**
  - Compact below 36: compact at 16 and 24, full at 36, 54 and 80.
  - An agent anchor is placed at `toScreen` of its head point.
  - Run it. Expected: FAIL.
- [ ] **Step 2: Update `Labels.tsx`, then run the test.** Expected: PASS.
- [ ] **Step 3: Rewrite `OfficeMap.tsx`.**
- [ ] **Step 4: Run `pnpm --filter @agent-office/web test && pnpm typecheck && pnpm --filter @agent-office/web build`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(web): isometric office view`.

**Controller, after Task 5:**
1. Open `http://localhost:7421/?wander=fast` in the built-in browser (dev server in terminal tab c4), hire through the e2e-free dev data, and check:
   - walls: low at the front and right, full at the back and left;
   - agents at desks and walking;
   - screen colours;
   - labels following agents;
   - clicking an agent, a room and the lobby buttons;
   - wheel zoom and drag;
   - a new hire's desk appearing.
2. Fix rounds go through the Task 5 implementer.

---

### Task 6: Remove the 2D drawing and the roguelike art

**Files:**
- Create: `web/src/office/icons.ts`. Move into it `PixelGrid`, the `iconClock`, `iconFlag`, `iconAlert` and `iconTick` grids, and `gridCanvas`, unchanged. `Labels.tsx` imports from it.
- Delete:
  - `render.ts`, `sprites.ts`, `camera2d.ts`, `hit2d.ts` and `look2d.ts`;
  - their tests (`render`, `sprites`, `camera2d`, `hit2d` and `look2d`);
  - `web/public/assets/kenney/roguelike-indoors/` and `web/public/assets/kenney/roguelike-characters/`.
- Modify: `README.md`:
  - the office description becomes an isometric 3D office;
  - add three.js to the stack;
  - the credit becomes "3D models by Kenney (kenney.nl), CC0", replacing the roguelike credit.

- [ ] **Step 1: Make the moves and deletions, then run `rtk bypass grep -rn "sprites\|render'\|2d'" web/src web/test`.** Expected: no matches.
- [ ] **Step 2: Run `pnpm test && pnpm typecheck`.** Expected: PASS.
- [ ] **Step 3: Commit.** `refactor(web): remove the pixel renderer and roguelike art`.

---

### Task 7: Browser tests

**Files:**
- Modify: `web/e2e/office.spec.ts`. Use helpers if they share code.

**Changes:**
- **Clicking an agent:** `__agentOfficeScreenPoint(id)` replaces the `TILE` maths in "clicking an agent on the map opens its panel". Assert that `elementFromPoint` is the `CANVAS`, then click.
- **Zoom values:**
  - `ZOOMS` is `[16, 24, 36, 54, 80]`;
  - "name tags show the emoji alone at the two smallest zoom levels": zoom to 24 (compact), 36 (full), then 24 again.
- **Unchanged:** every other scenario keeps its steps; camera asserts compare `cx`, `cy` and `zoom` as before.
- **Before clicking on the canvas:** tests wait for `office-loading` to be hidden.
- **Replace "the office draws without art" with "office shows a message when it can't be drawn":**
  1. route `**/assets/kenney/**` to abort;
  2. check that `office-unavailable` is visible with the exact copy;
  3. hire, and check that the agent appears in `team-list`;
  4. click it there, and check that `agent-panel` opens.
- **New: "no WebGL shows the message":**
  1. `page.addInitScript` makes `HTMLCanvasElement.prototype.getContext` return `null` for `webgl` and `webgl2`;
  2. check that `office-unavailable` is visible and `team-list` is visible.

- [ ] **Step 1: Update the spec.**
- [ ] **Step 2: Run `pnpm test:e2e` in the foreground, twice in a row.** Expected: both runs pass.
- [ ] **Step 3: Run `pnpm test && pnpm typecheck`.** Expected: PASS.
- [ ] **Step 4: Commit.** `test(web): browser tests for the isometric office`.

---

### Controller: performance check and pull request

- **Performance:**
  - Set up 40 hired agents in 5 rooms, 3 working and the rest idle, with `?wander=fast&stats=1`.
  - Measure in headless Chromium (`--use-angle=metal`, 1440×900 at 2×) for 8 seconds:
    - at Overview;
    - with a room framed.
  - **Target:** about 60 fps.
  - **If it's missed:** turn shadows off (drop `shadows` and `castShadow`), measure again, and say so in the PR.
  - Record the numbers in the ledger.
- **Review:** dispatch the whole-branch review, do the fix round, push `feature/isometric-office`, and open the pull request into `develop`. **Stop for the owner's review.**
