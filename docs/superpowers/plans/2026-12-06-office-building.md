# Office Building Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the isometric office into a tower with one fixed-size floor per department above a lobby, a building view with status windows, click-to-enter floors and quarter-turn rotation inside a floor.

**Architecture:** `layoutBuilding` turns departments and agents into an ordered list of same-sized floor plans. One three.js world draws either the tower (building view) or the floor you are in, at height 0. A pure `transition` module stages the enter, leave and change-floor moves; the isometric projection gains a rotation (`turn`) that the drawing, labels and click tests share. The store holds where you are.

**Tech Stack:** TypeScript, React 19, Zustand, three ^0.187, @react-three/fiber ^9.8, @react-three/drei ^10.7, Tailwind, Vitest, Playwright, pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-12-06-office-building-design.md`

## Global Constraints

- No new dependencies and no downloads. The lift door is built from simple shapes; the break corner reuses today's models.
- `server/` and `shared/` are unchanged.
- Public repo: no personal names, emails, private paths or keys in committed files.
- Timings: enter, leave and change floor 600 ms (`MOVE_MS`); a quarter turn 400 ms (`TURN_MS`); window colour fades 300 ms. All use the existing ease-in-out cubic.
- Reduced motion (`prefersReducedMotion()`): every glide, turn, move and window fade is instant; agents stay at their desks; joiners appear at their desk; leavers vanish at once.
- Floor footprint: 22 × 15 tiles (`FLOOR_W`, `FLOOR_D`), inner 20 × 13. Storey height 3 units (`STOREY_H`).
- Copy, exactly: signs "Engineering", "Engineering 2", "Lobby"; floor bar "3 · Engineering", lobby "G · Lobby"; loading "Setting up the office…" and failure "The office couldn't be drawn. Your team is still in the Team list." unchanged.
- Test ids: `floor-sign-<floor id>`, `floor-bar`, `floor-building`, `floor-rotate-left`, `floor-rotate-right`, `floor-up`, `floor-down`; existing ids kept (`office-map`, `office-loading`, `office-unavailable`, `office-fps`, `overview-button`, `agent-tag-<id>`, `lobby-hiring-desk`, `lobby-project-board`, …).
- Commands: unit `pnpm --filter @agent-office/web test`; types `pnpm typecheck`; browser `pnpm test:e2e`. Never run `pnpm spike`, `pnpm test:smoke` or the real engine.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tasks 1–7 add new code beside the old so typecheck and tests stay green; Task 8 switches over and deletes the old room-based code.

## Review Focus

1. **Keys typed into a text field.** Typing "q", "e" or Escape in the agent panel's task box must not turn the view or leave the floor. Pinned in Task 7 (`keyAction` unit test) and Task 9 (browser test).
2. **Input during a move.** A second sign click, Escape or Q during an enter glide is ignored; the move lands on the floor that was clicked. Pinned in Task 9.
3. **A Team list click during a move.** It is kept and acted on when the move lands (the latest one wins), ending on that agent's floor with their panel open. Pinned in Task 8 (behaviour) and Task 9 (browser test).
4. **The 12/13 boundary both ways.** Exactly 12 agents make one floor; the 13th adds "Engineering 2"; firing back to 12 removes it. Pinned in Task 1.
5. **Resizing while turned.** Pan limits and floor framing stay correct at turns 1 and 3, not only 0. Pinned in Task 3.

---

### Task 1: Building floor plans

**Files:**
- Modify: `web/src/office/tiles.ts`, `web/src/office/layout.ts`, `web/src/office/path.ts`
- Test: `web/test/layout-building.test.ts`

**Interfaces:**
- Produces (in `tiles.ts`): `export const FLOOR_W = 22, FLOOR_D = 15;`
- Produces (in `layout.ts`, beside the existing `layoutOffice`, which stays until Task 8):

```ts
export interface Grid { width: number; height: number; tiles: TileKind[] }
export type FloorKind = 'lobby' | 'department';
export interface FloorMap extends Grid {
  id: string;               // 'lobby' | division | `${division}:${n}`
  kind: FloorKind;
  division: string | null;  // null for the lobby
  number: number;           // 0 = lobby (shown as G), then 1, 2, 3…
  label: string;            // 'Lobby' | dept label | `${label} ${n}`
  color: string;            // dept colour; LOBBY_COLOUR for the lobby
  inner: TileRect;          // { x: 1, y: 1, w: 20, h: 13 }
  work: TileRect | null;    // department floors only
  breakCorner: TileRect | null;
  desks: DeskMap[];         // deskIndex is 0–11 on this floor
  windows: Pt[];            // wall tiles on the back wall
  plants: Pt[];
  lift: Pt;                 // a 'door' tile in the back wall
  entrance: Pt | null;      // lobby only, a 'door' tile in the front wall
  coffee: Pt; water: Pt; sofas: TileRect[];
  hiringDesk: TileRect | null; projectBoard: TileRect | null;
  spots: Spot[];
}
export const LOBBY_COLOUR = '#9ca3af';
export const DESKS_PER_FLOOR = 12;
export function layoutBuilding(departments: Department[], agents: HiredAgent[]): FloorMap[];
/** The floor with its desks gone (desk and chair tiles back to floor, beside spots dropped): what a removed floor's leavers walk through. */
export function emptyFloor(floor: FloorMap): FloorMap;
```

- `tileAt`, `walkable` and `findPath` take a `Grid` instead of `OfficeMap` (an `OfficeMap` still satisfies it).

**Tile plan (all floors):** a 1-tile `'wall'` ring (x 0 and 21, y 0 and 14) round `'floor'` inner tiles; `lift` = `{ x: 17, y: 0 }` as `'door'`; `windows` = `[{ x: 1, y: 0 }, { x: 13, y: 0 }]` (they stay `'wall'`).

**Department floor:**
- `work` `{ x: 1, y: 1, w: 13, h: 13 }`; aisle column x 14; `breakCorner` `{ x: 15, y: 1, w: 6, h: 13 }`.
- Desk k (0–11): `band = ⌊k/4⌋`, `slot = k % 4`; desk `{ x: 2 + 3·slot, y: 3 + 3·band, w: 2, h: 1 }` (`'desk'`); chair `{ x: desk.x, y: desk.y + 1 }` (`'chair'`).
- Furniture tiles: plants `(1, 1)` and `(20, 13)`; coffee `(20, 2)`; water `(20, 5)`; sofa `{ x: 16, y: 13, w: 2, h: 1 }`.
- Spots (all with `division` = the floor's division): `coffee` at `(19, 2)`, `water` at `(19, 5)`, `sofa:0` at `(16, 12)`, `window:0` at `(1, 2)`, `window:1` at `(13, 1)`, and `beside:<agentId>` at `(chair.x + 1, chair.y)` with `besideAgentId`.

**Lobby:** `entrance` `(11, 14)` as `'door'`; hiring desk `{ x: 3, y: 4, w: 3, h: 1 }`; project board `{ x: 16, y: 4, w: 3, h: 1 }`; coffee `(1, 8)`; water `(20, 8)`; sofas `{ x: 5, y: 13, w: 2, h: 1 }` and `{ x: 15, y: 13, w: 2, h: 1 }`; plants `(1, 1)` and `(20, 1)`; all `'furniture'`. No desks, no spots, `work` and `breakCorner` null.

**Order:** lobby first; then departments by `order`, counting only present agents (`firedAt === null`) in `agentIds` order; a department with n present agents gets `⌈n/12⌉` floors in a row, desks 1–12 on the first, 13–24 on the second. Departments with no present agents get no floor. `number` is the index in the list.

- [ ] **Step 1: Write the failing tests** in `web/test/layout-building.test.ts`, using small `Department`/`HiredAgent` builders like those in `web/test/layout.test.ts`:

```ts
it('puts the lobby first with no agents', () => {
  const floors = layoutBuilding([], []);
  expect(floors.map((f) => f.id)).toEqual(['lobby']);
  expect(floors[0]).toMatchObject({ kind: 'lobby', number: 0, label: 'Lobby', color: LOBBY_COLOUR, width: 22, height: 15 });
});
it('gives every floor the same footprint', () => { /* 3 depts, 13 agents in one → every f.width 22, f.height 15, tiles.length 330 */ });
it('keeps department order and skips empty departments', () => { /* orders 2,0,1 with dept order 1 empty → ['lobby', <order 0>, <order 2>] */ });
it('fits 12 agents on one floor', () => { /* 12 → ids ['lobby','engineering'], desks.length 12 */ });
it('adds an overflow floor for the 13th agent, directly above', () => {
  // engineering (order 0) 13 agents, design (order 1) 1 agent
  expect(floors.map((f) => f.id)).toEqual(['lobby', 'engineering', 'engineering:2', 'design']);
  expect(floors[2]).toMatchObject({ label: 'Engineering 2', number: 2 });
  expect(floors[2].desks.map((d) => d.agentId)).toEqual([ids[12]]);
  expect(floors[2].desks[0].deskIndex).toBe(0);
});
it('removes the overflow floor when back to 12', () => { /* fire one of 13 (firedAt set) → no 'engineering:2'; design.number 2 */ });
it('places desks 3 tiles apart in 3 bands', () => {
  expect(f.desks[0].desk).toEqual({ x: 2, y: 3, w: 2, h: 1 });
  expect(f.desks[5].desk).toEqual({ x: 5, y: 6, w: 2, h: 1 });
  expect(f.desks[11].chair).toEqual({ x: 11, y: 10 });
});
it('keeps every desk chair, spot and the lift reachable', () => {
  // for a full floor and the lobby: findPath(floor, floor.lift, p) !== null for every chair and spot
});
it('emptyFloor drops desks and beside spots and frees their tiles', () => { /* desks [], no 'beside:' spots, chair tile walkable */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @agent-office/web test layout-building`
Expected: FAIL (`layoutBuilding` is not exported).

- [ ] **Step 3: Implement** `FLOOR_W`/`FLOOR_D`, the `Grid` change in `tileAt`/`walkable`/`findPath`, `layoutBuilding` and `emptyFloor` with the values above. Department colours arrive already normalised (OfficeMap does it).

- [ ] **Step 4: Run the unit tests and typecheck**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: all pass, including the old `layout`, `path` and `wander` tests.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/tiles.ts web/src/office/layout.ts web/src/office/path.ts web/test/layout-building.test.ts
git commit -m "feat(web): building floor plans with overflow floors"
```

---

### Task 2: Tower geometry and status windows

**Files:**
- Create: `web/src/office/tower.ts`
- Test: `web/test/tower.test.ts`

**Interfaces:**
- Consumes: `FLOOR_W`, `FLOOR_D` (Task 1); `agentVisual` (`visual.ts`); `WorldPt` (`iso.ts`).
- Produces:

```ts
export const STOREY_H = 3, ROOF_H = 0.4, BAND_H = 0.4;
export const TOWER_RECT: TileRect;                       // { x: 0, y: 0, w: FLOOR_W, h: FLOOR_D }
export const storeyBase = (i: number): number => i * STOREY_H;
export const towerHeight = (count: number): number;      // count * STOREY_H + ROOF_H
/** Where a storey's sign hangs: the middle of its front (south) face, 2.4 up. */
export function signAnchor(i: number): WorldPt;          // { x: FLOOR_W / 2, h: storeyBase(i) + 2.4, y: FLOOR_D }
export type WindowFace = 'south' | 'east';
export interface TowerWindow { storey: number; face: WindowFace; along: number }   // along = centre, in tiles along the face
/** One window per 3-tile segment of the south face (7) and east face (5), centred in each segment, per storey. */
export function towerWindows(count: number): TowerWindow[];
export const WINDOW_W = 1.2, WINDOW_H = 1.4, WINDOW_SILL = 0.9;   // window bottom above the storey base
export type WindowState = 'alert' | 'waiting' | 'working' | 'idle';
export const WINDOW_COLOURS: Record<WindowState, string> =
  { alert: '#ef4444', waiting: '#f59e0b', working: '#fff4d6', idle: '#3b4252' };
/** `null` is the lobby: always 'working' (lit warm white). */
export function floorWindows(agentIds: readonly number[] | null, tasks: Task[], seen: SeenAlerts, now: number): WindowState;
```

- [ ] **Step 1: Write the failing tests**

```ts
it('stacks storeys 3 units apart under a roof', () => {
  expect(storeyBase(2)).toBe(6);
  expect(towerHeight(6)).toBeCloseTo(18.4);
});
it('hangs the sign on the front face', () => { expect(signAnchor(1)).toEqual({ x: 11, h: 5.4, y: 15 }); });
it('puts 12 windows on each storey', () => {
  const w = towerWindows(2);
  expect(w.filter((x) => x.storey === 1 && x.face === 'south').map((x) => x.along)).toEqual([1.5, 4.5, 7.5, 10.5, 13.5, 16.5, 19.5]);
  expect(w.filter((x) => x.storey === 1 && x.face === 'east').map((x) => x.along)).toEqual([1.5, 4.5, 7.5, 10.5, 13.5]);
});
it('lights the lobby', () => { expect(floorWindows(null, [], {}, 0)).toBe('working'); });
it('is idle with no tasks', () => { expect(floorWindows([1, 2], [], {}, 0)).toBe('idle'); });
it('ranks alert over waiting over working', () => {
  // tasks: agent 1 working, agent 2 waiting_for_you, agent 3 failed (unseen)
  expect(floorWindows([1], tasks, {}, now)).toBe('working');
  expect(floorWindows([1, 2], tasks, {}, now)).toBe('waiting');
  expect(floorWindows([1, 2, 3], tasks, {}, now)).toBe('alert');
  expect(floorWindows([1, 2, 3], tasks, { [failedId]: failedAt }, now)).toBe('waiting'); // seen → no alert
});
it('counts queued as working', () => { /* queued task → 'working' */ });
```

Build tasks with the same helpers `web/test/visual.test.ts` uses.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @agent-office/web test tower`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `tower.ts`.** `floorWindows` uses `agentVisual(id, tasks, seen, now)` per agent: `alert` → 'alert'; status `waiting_for_you` → 'waiting'; `working` or `queued` → 'working'; highest wins.

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/tower.ts web/test/tower.test.ts
git commit -m "feat(web): tower geometry and floor window states"
```

---

### Task 3: Rotation in the projection, camera and clicks

**Files:**
- Modify: `web/src/office/iso.ts`, `web/src/office/camera.ts`, `web/src/office/hit.ts`, `web/src/office/scene/Driver.tsx`, `web/src/office/OfficeMap.tsx` (only to pass the new fields), `web/src/office/Labels.tsx` (z-order only)
- Test: `web/test/iso.test.ts`, `web/test/camera.test.ts`, `web/test/hit.test.ts` (extend), `web/test/driver-camera.test.ts` (new)

**Interfaces:**
- Consumes: `FloorMap`, `TOWER_RECT`, `storeyBase`, `STOREY_H`, `towerHeight` (Tasks 1–2).
- Produces in `iso.ts` (`turn` is quarter turns, fractional while a turn animates; default 0 keeps old callers working):

```ts
export function project(p: WorldPt, turn?: number): ScreenPt;   // rotates (x, y) by turn·90° about the origin, then today's formula
export function floorAt(s: ScreenPt, turn?: number): Pt;
export function outline(rect: TileRect, height: number, turn?: number): Bounds;
/** Larger is nearer the camera. */
export function depth(x: number, y: number, turn?: number): number;   // rotated x + rotated y
/** Unit vector from the target to the three.js camera that draws what project(p, turn) says. turn 0 = CAMERA_DIR. */
export function cameraDir(turn: number): [number, number, number];
export type Side = 'north' | 'south' | 'west' | 'east';
/** The two walls nearest the camera at Math.round(turn) mod 4: 0 → south, east; 1 → east, north; 2 → north, west; 3 → west, south. */
export function nearSides(turn: number): [Side, Side];
```

Rotation by angle a = turn·π/2 maps (x, y) to (x·cos a − y·sin a, x·sin a + y·cos a), so turn 1 maps (1, 0) to (0, 1): the floor appears turned clockwise on screen.

- Produces in `camera.ts`:

```ts
export interface Cam { cx: number; cy: number; zoom: number; turn: number }
export interface MapSize { w: number; h: number; top: number }   // top = height of the outline: WALL_HIGH for a floor, towerHeight(n) for the building
export const TURN_MS = 400;
export const ease: (t: number) => number;                        // today's easeInOutCubic, exported
export interface Glide { from: Cam; to: Cam; start: number; ms: number }
export function overview(size: MapSize, view: View): Cam;        // largest fitting zoom, else ZOOMS[0]; centred on the outline; turn 0
export function frameRect(rect: TileRect, view: View, size: MapSize, turn?: number): Cam;
export const normaliseTurn: (turn: number) => 0 | 1 | 2 | 3;     // ((Math.round(t) % 4) + 4) % 4
```

All other camera functions keep their signatures and work in `cam.turn`. `glideAt` interpolates `turn` too and uses `g.ms`.

- Produces in `hit.ts` (beside the old `hitTest`, which Task 8 deletes):

```ts
export type FloorHit = { kind: 'agent'; agentId: number } | { kind: 'hiring' } | { kind: 'board' } | null;
export function hitFloor(floor: FloorMap, walkers: readonly Walker[], cam: Cam, view: View, s: ScreenPt): FloorHit;
/** The storey whose block (TOWER_RECT from storeyBase(i) to + STOREY_H; the top one up to towerHeight) contains s, highest first; null if none. */
export function hitStorey(count: number, cam: Cam, view: View, s: ScreenPt): number | null;
```

`hitFloor` keeps today's agent rectangle rule, with the winner the larger `depth(w.x, w.y, cam.turn)`.

- `Driver.tsx` places the camera at `target + cameraDir(cam.turn) · CAMERA_DISTANCE`. `positionLabels` uses `depth(p.x, p.y, cam.turn)` for z-order. OfficeMap passes `turn: 0` and `top: WALL_HIGH` for now.

- [ ] **Step 1: Write the failing tests**

```ts
// iso.test.ts
it('turn 1 turns the floor clockwise on screen', () => {
  const p = project({ x: 1, y: 0, h: 0 }, 1);
  expect(p.x).toBeCloseTo(-1 / Math.SQRT2); expect(p.y).toBeCloseTo(1 / Math.sqrt(6));
});
it.each([0, 1, 2, 3, 0.5])('round-trips screen → floor → screen at turn %s', (t) => {
  const s = project({ x: 7.3, y: 4.1, h: 0 }, t);
  const f = floorAt(s, t);
  expect(f.x).toBeCloseTo(7.3); expect(f.y).toBeCloseTo(4.1);
});
it('names the near walls for each turn', () => {
  expect(nearSides(0)).toEqual(['south', 'east']); expect(nearSides(1)).toEqual(['east', 'north']);
  expect(nearSides(2)).toEqual(['north', 'west']); expect(nearSides(3)).toEqual(['west', 'south']);
  expect(nearSides(3.6)).toEqual(['south', 'east']);
});

// driver-camera.test.ts: three.js agrees with iso at every turn
it.each([0, 1, 2, 3])('a three.js camera along cameraDir(%s) draws where project says', (t) => {
  const cam = new OrthographicCamera(-400, 400, 300, -300, 1, 1000);
  const target = new Vector3(10, 0, 7);
  cam.position.copy(target).addScaledVector(new Vector3(...cameraDir(t)), 200);
  cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  for (const p of [{ x: 3, h: 0, y: 2 }, { x: 15, h: 2.5, y: 9 }]) {
    const ndc = new Vector3(p.x, p.h, p.y).project(cam);
    const want = project(p, t), c = project({ x: 10, h: 0, y: 7 }, t);
    expect(ndc.x * 400).toBeCloseTo(want.x - c.x, 4);
    expect(-ndc.y * 300).toBeCloseTo(want.y - c.y, 4);
  }
});

// camera.test.ts
it('the building overview fits the whole tower', () => { /* size {w:22,h:15,top:towerHeight(8)}, view 1440×900 → outline × zoom within view */ });
it.each([0, 1, 2, 3])('frames a floor at turn %s with its full-height walls in view', (t) => { /* toScreen of the 8 corners of {0,0,22,15}×[0,2.5] inside view */ });
it.each([1, 3])('keeps the pan limit at turn %s', (t) => { /* panBy far right then clampCam: centre inside outline(…, t) */ });
it('a turn glide ends on its target and keeps the centre', () => { /* glideAt({from:{…,turn:0}, to:{…,turn:1}, ms: TURN_MS}) */ });

// hit.test.ts
it('hits the storey under the pointer, the higher one where blocks overlap on screen', () => { /* point on storey 2's front face → 2; point in storey 1's top-face area (covered by storey 2) → 2; below the tower → null */ });
it.each([0, 1, 2, 3])('hits an agent at turn %s', (t) => { /* walker at (5,4): toScreen at h FIGURE_H/2 → agent; 40px away → null */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @agent-office/web test iso camera hit driver-camera`
Expected: FAIL.

- [ ] **Step 3: Implement** the `iso`, `camera`, `hit` and `Driver` changes. A hint for `cameraDir`: with a = turn·π/2 it is `((cos a + sin a)/√3, 1/√3, (cos a − sin a)/√3)`; the three.js test decides. Update existing camera tests for the new `Cam.turn` and `MapSize.top` fields and the `overview(size, view)` signature (centred on the outline; the old lobby-centre fallback goes).

- [ ] **Step 4: Run all unit tests and typecheck**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/iso.ts web/src/office/camera.ts web/src/office/hit.ts web/src/office/scene/Driver.tsx web/src/office/OfficeMap.tsx web/src/office/Labels.tsx web/test
git commit -m "feat(web): quarter-turn rotation in the projection, camera and clicks"
```

---

### Task 4: Move staging and the turn queue

**Files:**
- Create: `web/src/office/transition.ts`
- Test: `web/test/transition.test.ts`

**Interfaces:**
- Consumes: `ease` (Task 3), `storeyBase`, `STOREY_H` (Task 2), `WALL_HIGH`, `WALL_LOW`.
- Produces:

```ts
export const MOVE_MS = 600, CHANGE_SHIFT = 1.5;
export type Move =
  | { kind: 'enter'; storey: number; start: number }
  | { kind: 'leave'; storey: number; start: number }
  | { kind: 'change'; dir: 1 | -1; start: number };
export interface Staging {
  drop: number;      // tower group y offset (≤ 0); the target storey's floor ends at height 0
  lift: number;      // extra rise of the storeys above the target
  others: number;    // opacity of every storey block except the target
  target: number;    // opacity of the target storey's closed block
  contents: number;  // opacity of the floor's furniture and agents
  nearWall: number;  // height of the floor's two near walls
  shift: number;     // y offset of the floor interior (change floor)
  swapped: boolean;  // change: past the midpoint, so the new floor shows
  tower: boolean;    // draw the tower
  floor: boolean;    // draw the floor interior
  done: boolean;
}
export function stagingAt(move: Move | null, inFloor: boolean, now: number): Staging;
export interface TurnQueue { running: boolean; queued: 1 | -1 | null }
export function pressTurn(q: TurnQueue, dir: 1 | -1): { q: TurnQueue; start: 1 | -1 | null };
export function landTurn(q: TurnQueue): { q: TurnQueue; start: 1 | -1 | null };
```

**Values:** t = (now − start)/MOVE_MS clamped to [0, 1], e = ease(t).
- `enter`: drop = −storeyBase(storey)·e; lift = 2·STOREY_H·e; others = target = 1 − e; contents = e; nearWall = WALL_HIGH + (WALL_LOW − WALL_HIGH)·e; shift 0; tower and floor true; done = t ≥ 1.
- `leave`: the same with e replaced by 1 − e.
- `change`: h1 = ease(min(1, 2t)), h2 = ease(max(0, 2t − 1)); contents = t < 0.5 ? 1 − h1 : h2; shift = t < 0.5 ? −dir·CHANGE_SHIFT·h1 : dir·CHANGE_SHIFT·(1 − h2); swapped = t ≥ 0.5; tower false, floor true, nearWall WALL_LOW.
- No move, in a floor: tower false, floor true, contents 1, nearWall WALL_LOW, the rest 0/false, done true.
- No move, building: tower true, floor false, others 1, target 1, drop 0, lift 0, done true.
- `pressTurn`: idle → `{ running: true, queued: null }`, start dir; running with nothing queued → queue dir, start null; running with one queued → unchanged, start null.
- `landTurn`: queued → start it, keep running, clear the queue; else `{ running: false, queued: null }`, start null.

- [ ] **Step 1: Write the failing tests**

```ts
it('enter starts outside and ends inside', () => {
  const m: Move = { kind: 'enter', storey: 3, start: 1000 };
  expect(stagingAt(m, false, 1000)).toMatchObject({ drop: -0, contents: 0, nearWall: WALL_HIGH, others: 1, done: false });
  expect(stagingAt(m, false, 1600)).toMatchObject({ drop: -9, lift: 6, contents: 1, nearWall: WALL_LOW, others: 0, target: 0, done: true });
});
it('leave mirrors enter', () => { /* at start contents 1, drop -9; at end contents 0, drop 0, done */ });
it('change swaps at the midpoint and slides the right way going up', () => {
  const m: Move = { kind: 'change', dir: 1, start: 0 };
  expect(stagingAt(m, true, 299).swapped).toBe(false);
  expect(stagingAt(m, true, 299).shift).toBeLessThan(0);
  expect(stagingAt(m, true, 301).swapped).toBe(true);
  expect(stagingAt(m, true, 301).shift).toBeGreaterThan(0);
  expect(stagingAt(m, true, 600)).toMatchObject({ contents: 1, shift: 0, done: true });
});
it('rests in the building and in a floor', () => { /* stagingAt(null,false,0).tower true floor false; stagingAt(null,true,0) the reverse */ });
it('queues one turn at most', () => {
  let r = pressTurn({ running: false, queued: null }, 1); expect(r.start).toBe(1);
  r = pressTurn(r.q, 1); expect(r).toEqual({ q: { running: true, queued: 1 }, start: null });
  r = pressTurn(r.q, -1); expect(r.q.queued).toBe(1);
  r = landTurn(r.q); expect(r.start).toBe(1);
  r = landTurn(r.q); expect(r).toEqual({ q: { running: false, queued: null }, start: null });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @agent-office/web test transition`
Expected: FAIL.

- [ ] **Step 3: Implement `transition.ts`.**

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/transition.ts web/test/transition.test.ts
git commit -m "feat(web): staging for entering, leaving and changing floor"
```

---

### Task 5: Wandering on one floor, through the lift

**Files:**
- Modify: `web/src/office/wander.ts`
- Test: `web/test/wander.test.ts`

**Interfaces:**
- Consumes: `FloorMap`, `emptyFloor`, `layoutBuilding` (Task 1).
- Produces: `class Wander` now takes a `FloorMap` (`constructor(floor: FloorMap, opts?)`, `setMap(floor: FloorMap)`), plus:

```ts
/** Walkers still on their way out to the lift. */
leaving(): number;
```

Behaviour changes:
- Chairs come from `floor.desks`, with `floor.division`.
- A joiner (an agent new to the floor) starts at `floor.lift` and walks to their chair (reduced motion: seated at once).
- A leaver (an agent no longer in the floor's desks) walks from their last tile to `floor.lift`, routed on the new map, and is removed on arrival; they stay in `walkers()` until then. With reduced motion, or with no route, they are removed at once. Leavers take no spot, don't count toward the "a third away" rule, and ignore `setBusy`.
- An agent whose desk moved within the floor is re-seated at the new chair, as today.

- [ ] **Step 1: Update the existing tests to build their maps with `layoutBuilding` (take the department floor), and add:**

```ts
it('only picks spots on its own floor', () => { /* run many steps with FAST timing; every staying walker's spotId is in floor.spots */ });
it('walks a new hire out of the lift', () => {
  const w = new Wander(before, { rng: seq(0.5) }); w.setMap(after);         // after = same floor with one more agent
  const j = w.walkers().find((x) => x.agentId === newId)!;
  expect([j.x, j.y]).toEqual([17, 0]); expect(j.mode).toBe('walking');
});
it('walks a leaver to the lift and then removes them', () => {
  w.setMap(withoutAgent);
  expect(w.leaving()).toBe(1);
  for (let i = 0; i < 200; i++) w.step(100);
  expect(w.leaving()).toBe(0);
  expect(w.walkers().some((x) => x.agentId === firedId)).toBe(false);
});
it('removes a leaver at once with reduced motion', () => { /* reducedMotion: true → leaving() 0, walker gone */ });
it('walks the last agent out of an emptied floor', () => { /* setMap(emptyFloor(floor)) → leaving() === desks count */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @agent-office/web test wander`
Expected: FAIL (type errors and new tests).

- [ ] **Step 3: Implement** the changes. `Wander` now accepts only a `FloorMap`, so `OfficeMap.tsx` (still room-based until Task 8) feeds it a stopgap: the first department floor, `layoutBuilding(depts, team)[1] ?? layoutBuilding(depts, team)[0]`. Task 8 replaces this. Keep the app compiling.

- [ ] **Step 4: Run all unit tests and typecheck**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/wander.ts web/src/office/OfficeMap.tsx web/test/wander.test.ts
git commit -m "feat(web): agents wander on their own floor and use the lift"
```

---

### Task 6: The scene: floor parts, Floor, Tower and the lift door

**Files:**
- Modify: `web/src/office/scene/parts.ts`, `web/src/office/models.tsx`
- Create: `web/src/office/scene/Floor.tsx` (from `scene/Building.tsx`, which stays until Task 8), `web/src/office/scene/Tower.tsx`, `web/src/office/scene/Lights.tsx`
- Test: `web/test/floor-parts.test.ts`

**Interfaces:**
- Consumes: `FloorMap` (1); tower constants, `towerWindows`, `signAnchor`, `WINDOW_COLOURS`, `WindowState` (2); `nearSides` (3); `Staging` (4).
- Produces in `parts.ts` (beside `buildingParts`):

```ts
export interface WallBlock { rect: TileRect; near: boolean }   // drawn WALL_LOW when near, else WALL_HIGH
export interface FloorParts {
  floors: Array<{ x: number; y: number; color: string }>;
  walls: WallBlock[];
  windows: Placed[];           // only while the north wall is far
  lift: Placed | null;         // null while the north wall is near
  desks: Array<Placed & { agentId: number }>; screens: Array<Placed & { agentId: number }>;
  keyboards: Placed[]; chairs: Array<Placed & { agentId: number }>;
  plants: Placed[]; sofas: Placed[]; coffee: Placed; water: Placed;
  hiringDesk: Placed | null; board: Placed | null;
}
export function floorParts(floor: FloorMap, opts: { sitting: boolean; turn: number }): FloorParts;
```

Rules:
- One `WallBlock` per `'wall'` tile; `near` is true when every side the tile lies on (corners lie on two) is in `nearSides(turn)`. `'door'` tiles (lift, entrance) get no wall.
- Floor tiles: the `work` rect tinted `mix(FLOOR_COLOUR, floor.color, 0.25)`; everything else `FLOOR_COLOUR`.
- Windows at `{ x: w.x + 0.5, y: 1, yaw: 0 }`; lift at `{ x: 17.5, y: 1, yaw: 0 }`.
- Desks, screens, keyboards and chairs as `buildingParts` places them today. Sofas face `'up'`. Coffee and water face `'right'` when x < FLOOR_W / 2, else `'left'`.
- `models.tsx` adds `LiftDoor({ x, y, yaw }: Placed)`: a frame 1.0 wide × 2.1 tall × 0.12 deep in `#9ca3af`, two closed panels 0.45 × 2.0 in `#d1d5db`, and a 0.12 × 0.2 call panel at 1.2 up beside it with emissive `#fde68a`.
- `Lights.tsx`: the `Lights` component moved out of `Building.tsx`, taking `{ width, depth, height }` so its shadow camera covers a floor or the whole tower.
- `Floor.tsx`: `Floor({ parts, stagingRef })` draws `FloorParts` like `Building` does, with near walls in their own instanced mesh scaled each frame to `stagingRef.current.nearWall`, and furniture and agents' opacity set to `contents` while 0 < contents < 1 (opaque again at 1), the group's y set to `shift`.
- `Tower.tsx`: `Tower({ floors, windows, stagingRef, hoveredRef, target })`, where `windows: WindowState[]` (one per floor), `hoveredRef: { current: number | null }`, `target: number | null` (the storey being entered or left). It draws, inside a group at y = `drop`:
  - each storey: a closed box over `TOWER_RECT` from its base, `STOREY_H` tall, in `WALL_COLOUR`; a colour band `BAND_H` tall at its base on all four faces, in the floor's colour (brightened `mix(colour, '#ffffff', 0.35)` while hovered);
  - windows from `towerWindows`, as emissive quads on the south and east faces, 0.01 proud, fading to their state colour over 300 ms (instant with reduced motion);
  - a roof: a `ROOF_H` slab on top with a 0.3-tall, 0.2-thick edge;
  - a plain plot: a 60 × 60 plane in `#cbd5e1` at y −0.01, centred under the tower;
  - storeys above `target` raised by `lift`; opacity `others` for every storey but `target`, `target` for it.

- [ ] **Step 1: Write the failing tests** for `floorParts`:

```ts
it.each([[0, ['south', 'east']], [2, ['north', 'west']]])('makes the near walls low at turn %s', (t, near) => {
  // every wall block on a near side (and not on a far side) has near true; the NW corner at turn 0 is far
});
it('draws back-wall windows and the lift only while the north wall is far', () => {
  expect(floorParts(floor, { sitting: true, turn: 0 }).windows).toHaveLength(2);
  expect(floorParts(floor, { sitting: true, turn: 0 }).lift).toEqual({ x: 17.5, y: 1, yaw: 0 });
  expect(floorParts(floor, { sitting: true, turn: 1 }).windows).toHaveLength(0);
  expect(floorParts(floor, { sitting: true, turn: 1 }).lift).toBeNull();
});
it('leaves door tiles without walls', () => { /* no wall block at (17,0); lobby none at (11,14) */ });
it('tints only the work area', () => { /* tile (5,5) tinted, (15,5) FLOOR_COLOUR */ });
it('places the lobby pieces and nothing at desks', () => { /* lobby: hiringDesk at centre of {3,4,3,1}, board set, desks [] */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @agent-office/web test floor-parts`
Expected: FAIL.

- [ ] **Step 3: Implement `floorParts`, `LiftDoor`, `Lights`, `Floor` and `Tower`.** `Floor` and `Tower` aren't mounted yet; they must typecheck.

- [ ] **Step 4: Run all unit tests and typecheck**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/office/scene web/src/office/models.tsx web/test/floor-parts.test.ts
git commit -m "feat(web): tower and single-floor scene parts with a lift door"
```

---

### Task 7: Where you are, the floor bar and the Team list

**Files:**
- Modify: `web/src/state/store.ts`, `web/src/panels/TeamList.tsx`, `web/src/panels/TopBar.tsx`
- Create: `web/src/office/FloorBar.tsx`
- Test: `web/test/floorbar.test.ts`, `web/test/place.test.ts`

**Interfaces:**
- Consumes: `FloorMap` (1).
- Produces in `store.ts` (client state; `focusedDivision` stays until Task 8):

```ts
export type Turn = 0 | 1 | 2 | 3;
export type Place = { kind: 'building' } | { kind: 'floor'; floorId: string; turn: Turn };
// state
place: Place;                                   // starts { kind: 'building' }
agentShown: { id: number; n: number } | null;   // bumped by showAgent
// actions
enterFloor(floorId: string): void;              // from the building: turn 0; from another floor: keeps the turn
leaveFloor(): void;                             // place = building
setTurn(turn: Turn): void;                      // no-op in the building
showAgent(id: number): void;                    // selectAgent(id), screen 'office', agentShown = { id, n: n + 1 }
```

`resetCamera` also sets `place` to the building.

- Produces in `FloorBar.tsx`:

```ts
export type KeyAction = 'turnLeft' | 'turnRight' | 'leave' | null;
/** q/Q → turnLeft, e/E → turnRight, Escape → leave; null when defaultPrevented, or the target is an input, textarea, select or contenteditable. */
export function keyAction(e: { key: string; defaultPrevented: boolean; target: EventTarget | null }): KeyAction;
export function floorTitle(floor: FloorMap): string;   // '3 · Engineering', 'G · Lobby'
export function FloorBar(props: {
  floor: FloorMap; isTop: boolean;
  onBuilding(): void; onTurn(dir: 1 | -1): void; onFloor(dir: 1 | -1): void;
}): JSX.Element;
```

- `FloorBar` renders `data-testid="floor-bar"` at the top left over the map with the title and buttons `floor-building` ("Building"), `floor-rotate-left` and `floor-rotate-right` (aria-labels "Rotate left", "Rotate right"), `floor-up` ("Floor up", disabled when `isTop`) and `floor-down` ("Floor down", disabled in the lobby). It listens for `keydown` on `window` while mounted and only while `screen === 'office'`, calling the props through `keyAction`. E is clockwise (`onTurn(1)`), Q counter-clockwise (`onTurn(-1)`).
- `TeamList` rows call `showAgent(a.id)` instead of `selectAgent` + `setScreen`.
- `TopBar` hides the Overview button while `place.kind === 'floor'`.

- [ ] **Step 1: Write the failing tests**

```ts
// floorbar.test.ts
it('maps keys to actions', () => {
  const t = document.createElement('div');
  expect(keyAction({ key: 'e', defaultPrevented: false, target: t })).toBe('turnRight');
  expect(keyAction({ key: 'Q', defaultPrevented: false, target: t })).toBe('turnLeft');
  expect(keyAction({ key: 'Escape', defaultPrevented: false, target: t })).toBe('leave');
  expect(keyAction({ key: 'x', defaultPrevented: false, target: t })).toBeNull();
});
it.each(['input', 'textarea', 'select'])('ignores keys typed into a %s', (tag) => {
  expect(keyAction({ key: 'e', defaultPrevented: false, target: document.createElement(tag) })).toBeNull();
});
it('ignores contenteditable and handled keys', () => { /* div contentEditable='true' → null; defaultPrevented true → null */ });
it('titles floors', () => { /* number 3 label 'Engineering' → '3 · Engineering'; lobby → 'G · Lobby' */ });

// place.test.ts (the Zustand store, reset between tests)
it('enters at turn 0 and keeps the turn between floors', () => {
  useOffice.getState().enterFloor('engineering'); expect(useOffice.getState().place).toEqual({ kind: 'floor', floorId: 'engineering', turn: 0 });
  useOffice.getState().setTurn(2); useOffice.getState().enterFloor('design');
  expect(useOffice.getState().place).toEqual({ kind: 'floor', floorId: 'design', turn: 2 });
});
it('leaves and resets to the building', () => { /* leaveFloor → building; resetCamera → building */ });
it('showAgent selects, shows the office and bumps agentShown', () => { /* twice for the same id → n 1 then 2 */ });
```

If the web Vitest environment isn't DOM-enabled for these files, add `// @vitest-environment jsdom` at the top (check `web/vite.config.ts` first; `jsdom` is already used by other web tests if present — do not add a dependency).

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm --filter @agent-office/web test floorbar place`
Expected: FAIL.

- [ ] **Step 3: Implement** the store additions, `FloorBar`, and the `TeamList` and `TopBar` changes.

- [ ] **Step 4: Run all unit tests and typecheck**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/state/store.ts web/src/office/FloorBar.tsx web/src/panels/TeamList.tsx web/src/panels/TopBar.tsx web/test/floorbar.test.ts web/test/place.test.ts
git commit -m "feat(web): where-you-are state, floor bar and Team list jump"
```

---

### Task 8: Wire the building into the office view

**Files:**
- Modify: `web/src/office/OfficeMap.tsx`, `web/src/office/Labels.tsx`, `web/src/state/store.ts`, `web/src/state/reduce.ts`
- Delete: `layoutOffice`, `OfficeMap`/`RoomMap` types and the room code in `layout.ts`; `buildingParts`/`BuildingParts` in `parts.ts`; `scene/Building.tsx`; `hitTest`/`MapHit` in `hit.ts`; `focusedDivision`/`focusDivision`; their tests in `web/test/layout.test.ts`, `parts.test.ts`, `hit.test.ts`.
- Test: `web/test/labels.test.ts` (update)

**Interfaces:**
- Consumes everything above.
- Produces (dev-only hooks, replacing today's shapes):
  - `window.__agentOfficeCamera()` → `{ cx, cy, zoom, turn, gliding, moving, place }`, where `place` is `'building'` or `` `floor:${id}:${turn}` `` and `moving` is true while a move or turn runs;
  - `window.__agentOfficeFloorOf(agentId)` → the floor id of a present agent, or null;
  - `window.__agentOfficeScreenPoint(agentId)` works inside a floor at any turn (null in the building view);
  - `office-map` gets `data-place` with the same string as `place`.

**Behaviour to wire:**
1. `const floors = useMemo(() => layoutBuilding(depts, team), …)`. The visuals are computed for every present agent; `windows = floors.map((f) => floorWindows(f.kind === 'lobby' ? null : f.desks.map((d) => d.agentId), tasks, seen, now))`.
2. **Displayed floor:** in a floor, the floor with `place.floorId`. If that floor is gone from `floors`, keep showing `emptyFloor(lastShownFloor)`; once `wander.leaving() === 0` (checked in the frame step; at once with reduced motion), call `leaveFloor()`.
3. **Wander:** a new `Wander(displayedFloor, opts)` whenever the displayed floor id changes (for a change move, at `swapped`); otherwise `setMap(displayedFloor)`. No wander runs in the building view.
4. **Camera size:** building `{ w: FLOOR_W, h: FLOOR_D, top: towerHeight(floors.length) }`; floor `{ w: FLOOR_W, h: FLOOR_D, top: WALL_HIGH }`. Building framing `framedBeside(view, covered, (v) => overview(size, v))`; floor framing `framedBeside(view, covered, (v) => frameRect(floor.inner, v, size, turn))`.
5. **Moves:** one `move` ref holding a `Move` or null, and the camera glide in `glide`:
   - building → floor: `{ kind: 'enter', storey: index of the floor }` plus a glide to the floor framing at turn 0, `ms: MOVE_MS`;
   - floor → building (Building button, Escape, `resetCamera`, removed floor): `{ kind: 'leave', storey: the floor's current index }` plus a glide to the building framing, its turn target `turn <= 2 ? 0 : 4`, normalised to 0 on landing;
   - floor → another floor (up/down buttons or `showAgent`): `{ kind: 'change', dir: sign of the index difference }`; the camera stays, re-framed after `swapped`;
   - `resetCamera` (the Overview button) in the building view glides back to the building framing, with no move;
   - with reduced motion, none of these animate: place, camera and scene switch at once.
   - `stagingAt(move, inFloor, now)` runs each frame into a `stagingRef` read by `Tower` and `Floor`; when `done`, `move` is cleared.
6. **Turns:** `onTurn(dir)` goes through `pressTurn`; a started turn glides `cam.turn` by `dir` over `TURN_MS` and calls `setTurn(normaliseTurn(cam.turn + dir))`; on landing, `landTurn` may start the queued one. Floor parts are rebuilt with `turn: Math.round(cam.turn)`.
7. **Ignored while moving:** while a move or a turn runs, canvas clicks, sign clicks, the floor bar buttons and keys do nothing — except a `showAgent` request, which is stored and acted on when the move lands (the latest wins).
8. **`agentShown` changes:** look up the agent's floor id; if none (fired), do nothing; if in the building, enter it; if in another floor, change to it; if on it, do nothing. The panel opens through `selectedAgentId` as today and the floor is framed beside it.
9. **Clicks:** building view → `hitStorey`, entering that storey's floor; floor view → `hitFloor` (agent → `selectAgent`; hiring → `setScreen('hiring')`; board → `setScreen('projects')`).
10. **Hover (building view, no drag):** `hitStorey` on pointer move into `hoveredRef`; the map root's cursor is `pointer` while something is hovered; the hovered storey's sign gets `data-hover="true"`.
11. **Scene:** `staging.tower` → `<Tower …/>`; `staging.floor` → `<Floor parts={floorParts(displayed, …)} …/>`, `<Agents/>` and `<Screens/>` (agents and screens inside the floor's group so they share its fade and shift). `<Lights>` sized for the tower or the floor.
12. **Labels:** `Labels` takes `{ mode: 'building'; floors; windows; onFloor(i) }` or `{ mode: 'floor'; floor; … }`:
    - building (and no move running): one sign per floor, `floor-sign-<id>`, label text, border in the floor colour, `data-windows=<WindowState>`, anchored at `signAnchor(i)`, calling `onFloor(i)`;
    - floor: agent tags for the floor's desks with bubbles for everyone on the floor; the lobby's `lobby-hiring-desk` and `lobby-project-board` buttons when `floor.kind === 'lobby'`; no room signs.
13. **Floor bar:** mounted only in a floor, with `isTop` = last floor and up/down moving by one index.
14. Remove `focusedDivision`/`focusDivision` from `reduce.ts` and `store.ts`, and `data-focused`.

- [ ] **Step 1: Update `web/test/labels.test.ts`** for the new `Labels` props and add a test that the building mode renders `floor-sign-lobby` and `floor-sign-engineering` with `data-windows`, and no agent tags.

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm --filter @agent-office/web test labels`
Expected: FAIL.

- [ ] **Step 3: Implement the wiring and deletions above.**

- [ ] **Step 4: Run all unit tests and typecheck**

Run: `pnpm --filter @agent-office/web test && pnpm typecheck`
Expected: PASS, with the deleted modules' tests gone.

- [ ] **Step 5: Check it by hand** on a throwaway stack (temp `AGENT_OFFICE_HOME`, fixture roster, `AGENT_OFFICE_ENGINE=fake`; never the owner's own home folder): the tower shows, a sign click glides in, Q/E turn, Escape glides out, hiring a 13th agent into one department adds a numbered floor. Stop only the processes you started.

- [ ] **Step 6: Commit** in two commits. First the wiring, with nothing left referring to the old room code:

```bash
git add web/src web/test
git commit -m "feat(web): building view and floors in the office view"
```

Then delete the old room code and its tests, run `pnpm --filter @agent-office/web test && pnpm typecheck` again, and commit:

```bash
git add -A web/src web/test
git commit -m "refactor(web): remove the single-floor room layout"
```

---

### Task 9: Browser tests

**Files:**
- Modify: `web/e2e/office.spec.ts`, `web/e2e/helpers.ts`

**Interfaces:**
- Consumes the hooks and test ids from Tasks 7–8.
- Produces in `helpers.ts`:

```ts
/** The floor id of a present agent, from the dev hook (polls until the office is up). */
export async function floorOf(page: Page, agentId: number): Promise<string>;
/** Clicks the agent's floor sign and waits until data-place is that floor and nothing is moving. */
export async function enterFloorOf(page: Page, agentId: number): Promise<string>;
```

The suite shares one server, so hires pile up: always find floors with `floorOf`, never assume `engineering` has under 13 agents.

- [ ] **Step 1: Update the existing office tests** to enter the agent's floor (`enterFloorOf`) before looking for agent tags, bubbles, markers or the lobby buttons (the lobby: click `floor-sign-lobby`). Replace `data-focused` checks with `data-place`, "click a room then Overview" with "enter a floor then Building", "a second click on the focused room frames it again" with "the Building overview button returns to the overview after a pan", and "firing the last agent of the focused room goes back to Overview" with the new removal test below.

- [ ] **Step 2: Add the new tests**

```ts
test('the building shows a sign for each floor', /* lobby + the hired agent's floor signs visible; data-place 'building' */);
test('clicking a sign enters that floor', /* data-place `floor:${id}:0`; floor-bar shows floorTitle */);
test('the rotate buttons and Q/E turn the view', /* rotate-right → :1, E → :2, Q → :1, rotate-left → :0 */);
test('Escape and the Building button leave the floor', /* each → data-place 'building', overview-button visible */);
test('floor up and down change floor and stop at the ends', /* in the lobby floor-down disabled; at the top floor floor-up disabled; up from the lobby → number 1 */);
test('a Team list click lands on the agent floor with the panel open', /* from the building: team-row-<id> → data-place floor:<floorOf>, agent panel visible */);
test('firing a floor last agent removes it and takes you out', /* fire everyone in a test-only division, hire one, enter, fire → floor-sign gone, data-place 'building' */);
test('an agent waiting for approval turns their floor windows amber', /* giveTask E2E-INSTALL style → floor-sign data-windows 'waiting'; approve → back to 'idle' */);
test('keys typed in a text field neither turn nor leave', /* in a floor with the agent panel open, focus its task textarea, type 'qe' and press Escape inside it → data-place unchanged */);

test.describe('moves, with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('input during an enter glide is ignored', /* click sign A then at once Escape, Q and sign-click B (if B exists) → ends at floor:A:0 */);
  test('a Team list click during a move lands after it', /* click lobby sign then at once team-row of an agent → ends on the agent floor, panel open */);
  test('a quarter turn keeps the centre and zoom', /* E → camera cx, cy, zoom unchanged after landing, turn 1 */);
});
```

The wandering test keeps its shape, inside the agent's floor.

- [ ] **Step 3: Run the browser tests**

Run: `pnpm test:e2e`
Expected: all pass. Run it three times; any flake is fixed, not retried away.

- [ ] **Step 4: Commit**

```bash
git add web/e2e
git commit -m "test(web): browser tests for the building, floors and rotation"
```

---

### Task 10: Performance check and README

**Files:**
- Modify: `README.md`
- Use (not committed): a copy of the isometric perf probe in the session scratchpad.

- [ ] **Step 1: Measure** on a throwaway stack with 40 agents across 5 departments, 3 working and the rest idle, headless Chromium (Metal) at 1440×900 @2×, with `?stats=1` reading `office-fps`:
  - in the building view, for 10 s;
  - inside the floor with the most agents, for 10 s;
  - through 5 enter/leave cycles (report the worst frame).

Expected: 60 fps in both views. If either misses, turn shadows off first and measure again; report both results.

- [ ] **Step 2: Update the README's first line** to say the office is an isometric 3D office building with one floor per department, entered by clicking a floor and turned with Q and E.

- [ ] **Step 3: Run the full checks**

Run: `pnpm test && pnpm typecheck && pnpm test:e2e`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: describe the office building"
```

Put the measured numbers in the pull request body.
