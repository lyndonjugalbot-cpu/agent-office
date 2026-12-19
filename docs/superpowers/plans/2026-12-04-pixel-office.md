# Pixel Office Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 3D office with a top-down 2D pixel-art office: Kenney CC0 art, wandering idle agents, and a crisp pan-and-zoom camera.

**Architecture:**
- A new unit, `web/src/office/`, holds pure modules for the floor plan, paths, wandering, looks, the camera and hit testing.
- A Canvas 2D renderer draws a cached still layer plus moving sprites in one `requestAnimationFrame` loop.
- A DOM layer above the canvas carries the labels, status icons and clickable signs.
- `web/src/office3d/` and the three.js libraries are removed.
- Panels, state, the server and `shared` stay as they are.

**Tech Stack:** TypeScript (strict, ESM), React 19, Zustand, Tailwind, the Canvas 2D API, Vitest and Playwright. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-04-pixel-office-design.md`. It amends `docs/superpowers/specs/2026-11-30-agent-office-stage-1-design.md` §11.

## Global Constraints

- **Branch:** `feature/pixel-office`, off `develop`, with one pull request into `develop`. Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Public repo:** no personal names, emails, private paths or keys in any committed file.
- **Never:**
  - run `pnpm spike`, `pnpm test:smoke`, or anything that calls the real Claude API;
  - read `~/.claude`;
  - use a real API key.
- **Dependencies:** none added. Remove `three`, `@react-three/fiber`, `@react-three/drei` and `@types/three` (Task 7).
- **Untouched:**
  - `server/`;
  - `shared/`;
  - `web/src/state/`;
  - `web/src/panels/`, except where a task names a file.
- **Art:** only the Kenney CC0 packs "Roguelike Indoors" and "Roguelike Characters", plus grids drawn in code. One tile is 16×16 art pixels (`TILE = 16`).
- **Floor-plan constants** (spec §4):
  - `LOBBY_DEPTH = 8`, `CORRIDOR_WIDTH = 3`, `ROOM_INNER_WIDTH = 13`;
  - `ROOM_BACK = 2`, `DESK_BAND = 3`, `ROOM_FRONT = 2`, `WALL = 1`;
  - `DESKS_PER_ROW = 4` and `ROOMS_PER_ROW = 2`, both from `@agent-office/shared`.
- **Wandering** (spec §5.2):
  - an idle agent waits 20 000–60 000 ms, then stays at a spot 5 000–15 000 ms;
  - at most `ceil(idle / 3)` idle agents are away at once;
  - speed is 3 tiles/s;
  - the walk bob is 1 art pixel every 150 ms;
  - the typing bob is 1 art pixel every 250 ms.
- **Camera** (spec §7):
  - `ZOOMS = [0.5, 1, 2, 3, 4]`;
  - a glide lasts 600 ms, easing in and out;
  - a drag under 4 screen pixels is a click;
  - an agent's hit area is its sprite plus 4 screen pixels.
- **Test ids:**
  - kept: `lobby-hiring-desk`, `lobby-project-board`, `room-sign-<division>`, `agent-tag-<id>`, `agent-bubble-<id>`, `agent-flag-<id>`, `agent-clock-<id>`, `agent-alert-<id>`, `agent-tick-<id>`, `overview-button`;
  - renamed: `office-3d` becomes `office-map`;
  - removed: `office-3d-unavailable`;
  - new: `office-art-missing`, `office-fps`.
- **Dev-only hooks** (`import.meta.env.DEV`): `window.__agentOfficeCamera`, `window.__agentOfficeWalkers` and the `?wander=fast` query.
- **Commands:**
  - unit tests: `pnpm --filter @agent-office/web test`;
  - types: `pnpm typecheck`;
  - browser tests: `pnpm test:e2e`, run in the foreground;
  - everything: `pnpm test`.

## Review Focus

1. **A hire or fire changes the layout while agents are away.**
   - A new room or a new desk row moves tiles, so stored positions are stale.
   - **Expected:** every walker who isn't a new hire is seated at their (new) chair. No one is stuck in a wall.
   - Pinned in Task 4: `setMap reseats away walkers when the layout changes`.
2. **An agent is fired while walking to, or standing at, a spot.**
   - **Expected:** the walker is dropped and the spot is free for others.
   - Pinned in Task 4: `firing frees the spot`.
3. **An agent picks a spot it can't reach.**
   - **Expected:** it stays seated and tries again after a new 20–60 s wait. It never walks on the spot.
   - Pinned in Task 4: `unreachable spot is skipped`.
4. **The tab was hidden and the first frame back has a huge `dt`.**
   - **Expected:** `step` caps `dt` at 100 ms per call, so no one jumps across walls.
   - Pinned in Task 4: `step caps dt`.
5. **The art fails to load** (a blocked request or a missing file).
   - **Expected:** flat-colour drawing, the `office-art-missing` notice, and clicking and status still work.
   - Pinned in Task 7: e2e `office draws without art`.
6. **The office is far taller than the view,** for example 20 departments with a panel open.
   - **Expected:** Overview is 0.5× centred on the lobby, and panning is clamped.
   - Pinned in Task 5: `overview falls back to 0.5x on the lobby`.

---

## File map

| File | Job | Task |
|---|---|---|
| `web/public/assets/kenney/roguelike-indoors/{roguelikeIndoor_transparent.png, License.txt}` | Indoor sheet and licence. These are the pack's own file names; Task 1 records the real ones. | 1 |
| `web/public/assets/kenney/roguelike-characters/{roguelikeChar_transparent.png, License.txt}` | Character sheet and licence. | 1 |
| `web/src/office/sprites.ts` | Sheet geometry, named sprite refs, character layers, grids drawn in code. | 1 |
| `web/src/office/tiles.ts` | Constants, tile kinds, point and rectangle types. | 2 |
| `web/src/office/layout.ts` | `layoutOffice`. | 2 |
| `web/src/office/path.ts` | `findPath` (A*). | 3 |
| `web/src/office/wander.ts` | The `Wander` simulation. | 4 |
| `web/src/office/look.ts` | `lookFor`. | 4 |
| `web/src/office/camera.ts` | Zoom, Overview, framing, pan, glide, conversions. | 5 |
| `web/src/office/hit.ts` | Turning clicks on the map into agents and places. | 5 |
| `web/src/office/render.ts` | Loading sheets, the still layer, frame drawing. | 6 |
| `web/src/office/Labels.tsx` | The DOM label layer. | 6 |
| `web/src/office/OfficeMap.tsx` | `OfficeView`: canvas, loop, input, hooks. | 6 |
| `web/src/office/visual.ts` | Moved from `office3d` unchanged. | 6 |
| `web/src/App.tsx` | Import `OfficeView` from `./office/OfficeMap`. | 6 |
| `web/test/{sprites,layout,path,wander,look,camera,hit}.test.ts` | Unit tests. | 1–5 |
| `web/e2e/office.spec.ts` | Replaces `office3d.spec.ts`. | 7 |
| `web/playwright.config.ts`, `README.md`, `web/package.json` | Reduced motion in e2e, credits, removing the 3D dependencies. | 7 |

---

### Task 1: Pixel-art assets and sprite index

**Owner gate:** before dispatching this task, the controller asks the owner to approve downloading both Kenney zips, giving the file names and sizes. The controller downloads and unzips them into the session scratchpad (each in its own empty folder). It copies only each pack's transparent sprite-sheet PNG and `License.txt` into the paths in the file map. The implementer gets those copied files and never downloads anything.

**Files:**
- Create: `web/src/office/sprites.ts`
- Test: `web/test/sprites.test.ts`
- Add (copied by the controller): `web/public/assets/kenney/**`

**Interfaces:**
- Produces:

```ts
export type SheetId = 'indoors' | 'characters';
export const SHEETS: Record<SheetId, { url: string; width: number; height: number; tile: 16; spacing: number }>;
export interface SpriteRef { sheet: SheetId; col: number; row: number }
export function sheetRect(ref: SpriteRef): { sx: number; sy: number; w: 16; h: 16 }; // sx = col*(16+spacing)
export type IndoorName = 'floor' | 'floorLobby' | 'wallFace' | 'wallTop' | 'window' | 'door' | 'plant'
  | 'sofaL' | 'sofaR' | 'counterL' | 'counterM' | 'counterR' | 'bookshelf';
export const INDOOR: Record<IndoorName, SpriteRef>;
export interface CharacterLayers { bodies: SpriteRef[]; hair: SpriteRef[]; clothes: Array<{ ref: SpriteRef; color: string }>; accessories: SpriteRef[] }
export const CHARACTERS: CharacterLayers;
export interface PixelGrid { palette: Record<string, string>; rows: string[] } // 16 rows × 16 chars, '.' = transparent
export type CustomName = 'deskL' | 'deskR' | 'monitorOff' | 'monitorOn' | 'monitorGlow' | 'chair' | 'waterCooler'
  | 'coffeeMachine' | 'board' | 'iconClock' | 'iconFlag' | 'iconAlert' | 'iconTick';
export const CUSTOM: Record<CustomName, PixelGrid>;
```

- [ ] **Step 1: Measure the sheets.**
  - Read each PNG's pixel size from its header, with `file` or a 20-line Node script over the IHDR chunk.
  - Find the spacing: `(width + spacing) % 17 === 0` means 16-pixel tiles with 1-pixel spacing; check `% 16` too. Record `width`, `height` and `spacing` in `SHEETS`.
  - URLs are `/assets/kenney/roguelike-indoors/<file>` and `/assets/kenney/roguelike-characters/<file>`.
- [ ] **Step 2: Write the failing tests** in `web/test/sprites.test.ts`.

```ts
const inSheet = (r: SpriteRef) => { const s = SHEETS[r.sheet]; const { sx, sy } = sheetRect(r);
  return sx >= 0 && sy >= 0 && sx + 16 <= s.width && sy + 16 <= s.height; };
it('every indoor ref lies inside its sheet', () => Object.values(INDOOR).forEach((r) => expect(inSheet(r)).toBe(true)));
it('every character layer lies inside its sheet', () => [...CHARACTERS.bodies, ...CHARACTERS.hair,
  ...CHARACTERS.clothes.map((c) => c.ref), ...CHARACTERS.accessories].forEach((r) => expect(inSheet(r)).toBe(true)));
it('has at least 4 bodies, 6 hair, 8 clothes', () => { expect(CHARACTERS.bodies.length).toBeGreaterThanOrEqual(4);
  expect(CHARACTERS.hair.length).toBeGreaterThanOrEqual(6); expect(CHARACTERS.clothes.length).toBeGreaterThanOrEqual(8); });
it('clothes colours are #rrggbb', () => CHARACTERS.clothes.forEach((c) => expect(c.color).toMatch(/^#[0-9a-f]{6}$/)));
it('custom grids are 16x16 and use only their palette', () => Object.values(CUSTOM).forEach((g) => {
  expect(g.rows).toHaveLength(16); g.rows.forEach((row) => { expect(row).toHaveLength(16);
    [...row].forEach((ch) => expect(ch === '.' || ch in g.palette).toBe(true)); }); }));
it('sheetRect uses the spacing', () => expect(sheetRect({ sheet: 'indoors', col: 2, row: 1 }))
  .toEqual({ sx: 2 * (16 + SHEETS.indoors.spacing), sy: 16 + SHEETS.indoors.spacing, w: 16, h: 16 }));
```

- [ ] **Step 3: Run `pnpm --filter @agent-office/web test -- sprites`.** Expected: FAIL (the module is missing).
- [ ] **Step 4: Fill `sprites.ts`.**
  - **Indoor and character refs:** view each sheet and pick each `IndoorName` by eye, recording `col` and `row`:
    - `counterL`, `counterM` and `counterR` form a 3-tile counter (the hiring desk);
    - `sofaL` and `sofaR` form a 2-tile sofa;
    - `wallFace` is the vertical face of a wall, and `wallTop` is the top of a wall seen from above.
  - **Clothes colours:** take each clothes entry's `color` from the main colour of its torso pixels, by eye or with a script.
  - **Custom grids:**
    - draw them with palette colours sampled from the indoor sheet (wood browns, greys);
    - `iconFlag` is amber `#f59e0b`, `iconAlert` is red `#dc2626`, `iconTick` is green `#16a34a`;
    - `monitorGlow` uses `#7dd3fc` for its screen and `monitorOn` uses `#38bdf8`.
- [ ] **Step 5: Run the test again.** Expected: PASS. Also run `pnpm typecheck`.
- [ ] **Step 6: Commit.**
  - `git add web/public/assets/kenney web/src/office/sprites.ts web/test/sprites.test.ts`
  - `git commit -m "feat(office): add the Kenney CC0 sheets and the sprite index"`

---

### Task 2: Tile floor plan

**Files:**
- Create: `web/src/office/tiles.ts`, `web/src/office/layout.ts`
- Test: `web/test/layout.test.ts` (replaces the 3D one; delete the old file in this task)

**Interfaces:**
- Consumes: `Department` and `HiredAgent` from `@agent-office/shared`, and `DESKS_PER_ROW` and `ROOMS_PER_ROW`.
- Produces:

```ts
// tiles.ts
export const TILE = 16, LOBBY_DEPTH = 8, CORRIDOR_WIDTH = 3, ROOM_INNER_WIDTH = 13, ROOM_BACK = 2, DESK_BAND = 3, ROOM_FRONT = 2, WALL = 1;
export type TileKind = 'void' | 'wall' | 'backWall' | 'floor' | 'door' | 'desk' | 'chair' | 'furniture';
export interface Pt { x: number; y: number }                 // tile coordinates, y grows downward
export interface TileRect { x: number; y: number; w: number; h: number }
// layout.ts
export interface DeskMap { agentId: number; deskIndex: number; desk: TileRect; chair: Pt }
export interface RoomMap { division: string; label: string; color: string; rect: TileRect; inner: TileRect;
  door: Pt; desks: DeskMap[]; windows: Pt[] }
export type SpotKind = 'coffee' | 'water' | 'sofa' | 'window' | 'beside';
export interface Spot { id: string; kind: SpotKind; at: Pt; division: string | null; besideAgentId: number | null }
export interface OfficeMap { width: number; height: number; tiles: TileKind[]; rooms: RoomMap[]; lobby: TileRect;
  corridor: TileRect | null; entrance: Pt; hiringDesk: TileRect; projectBoard: TileRect; coffee: Pt; water: Pt;
  sofas: TileRect[]; plants: Pt[]; spots: Spot[] }
export function tileAt(map: OfficeMap, p: Pt): TileKind;      // 'void' outside the map
export function walkable(map: OfficeMap, p: Pt): boolean;     // floor | door | chair
export function layoutOffice(departments: Department[], agents: HiredAgent[]): OfficeMap;
```

**Geometry:** this pins spec §4 down. Grid row 0 is nearest the lobby; later grid rows stack upward. Columns run from x = 0:

| x | What |
|---|---|
| 0 | Left room's outer wall. |
| 1–13 | Left room inside. |
| 14 | Left room's corridor wall. |
| 15–17 | Corridor. |
| 18 | Right room's corridor wall. |
| 19–31 | Right room inside. |
| 32 | Right room's outer wall. |

`width = 33`. Where a grid row has no right room, x = 19–32 is `void` and x = 18 stays `wall`.

- **Inside depth of grid row r:** `D_r = ROOM_BACK + DESK_BAND * max(1, rows) + ROOM_FRONT`, where `rows = ceil(desks / 4)`. Use the deeper of the row's two rooms. Neighbouring grid rows share one wall line.
- **Height:**
  - with rooms: `height = 1 + Σ(D_r + 1) + LOBBY_DEPTH + 1`;
  - with no rooms: `height = 1 + LOBBY_DEPTH + 1`, with a solid top wall and no corridor.
- **Inside a room**, using inside coordinates where (0, 0) is `inner.x, inner.y`:
  - rows 0–1 are `backWall`, with windows at inside x = 0 and 12 on row 1;
  - desk band `k` starts at row `2 + 3k`;
  - desk `i` sits in band `floor(i / 4)` at slot `s = i % 4`: the desk is at inside x = `1 + 3s` and `2 + 3s` on the band's first row, and the chair is at (`1 + 3s`, band row + 1);
  - every other tile inside is `floor`.
- **Spots inside a room:**
  - a window spot is the floor tile under each window: inside (0, 2) and (12, 2);
  - a `beside` spot is `chair + (1, 0)`, one per desk.
- **Door:** on the corridor wall (x = 14 for a left room, x = 18 for a right one), at the room's bottom inside row.
- **Wall between the lobby and grid row 0:** `y = height - 2 - LOBBY_DEPTH`. It is open (`floor`) at x = 15–17 whenever there are rooms.
- **Lobby inside:** x = 1–31, y from `lobbyTop = height - 1 - LOBBY_DEPTH` to `height - 2`. With `L = lobbyTop`:
  - `entrance` is the `door` at (16, `height - 1`);
  - `hiringDesk` is {x: 4, y: L + 2, w: 3, h: 1};
  - `projectBoard` is {x: 26, y: L + 2, w: 3, h: 1};
  - `coffee` is at (2, L + 5) with its spot at (3, L + 5);
  - `water` is at (30, L + 5) with its spot at (29, L + 5);
  - the sofas are {x: 8, y: L + 6, w: 2} and {x: 23, y: L + 6, w: 2}, with spots at (8, L + 5) and (23, L + 5);
  - the plants are at (1, L) and (31, L);
  - all of these except the spots are `furniture`.
- **Spot ids:** `coffee`, `water`, `sofa:0`, `sofa:1`, `window:<division>:0`, `window:<division>:1` and `beside:<agentId>`.

- [ ] **Step 1: Write the failing tests.** `dept(division, order, ids)` and `agent(id)` are local factories.

```ts
it('one room, one agent: exact geometry', () => {
  const m = layoutOffice([dept('engineering', 0, [1])], [agent(1)]);
  expect([m.width, m.height]).toEqual([33, 18]);
  expect(m.rooms[0].rect).toEqual({ x: 0, y: 0, w: 15, h: 9 });
  expect(m.rooms[0].desks[0]).toEqual({ agentId: 1, deskIndex: 0, desk: { x: 2, y: 3, w: 2, h: 1 }, chair: { x: 2, y: 4 } });
  expect(m.rooms[0].door).toEqual({ x: 14, y: 7 });
  expect(m.entrance).toEqual({ x: 16, y: 17 });
  expect(m.hiringDesk).toEqual({ x: 4, y: 11, w: 3, h: 1 });
  expect(tileAt(m, { x: 16, y: 8 })).toBe('floor');   // corridor opening into the lobby
});
it('rooms follow division order, left then right, row by row', () => { /* orders 2,0,1 → rooms[0..2].division by order; rooms[1].rect.x === 18; rooms[2].rect.y < rooms[0].rect.y */ });
it('a fifth desk starts a second band', () => { /* 5 agents: desks[4].desk.y === desks[0].desk.y + 3, desks[4].desk.x === desks[0].desk.x */ });
it('two rooms in a grid row share the deeper depth', () => { /* 1 agent vs 5 agents: rooms[0].rect.h === rooms[1].rect.h === 12 */ });
it('no rooms: just the lobby', () => { const m = layoutOffice([], []); expect(m.height).toBe(10); expect(m.corridor).toBeNull(); expect(m.rooms).toEqual([]); });
it('fired and unknown agents get no desk', () => { /* dept ids [1,2], agents [1 fired] → rooms === [] when no present agents; room omitted */ });
it('every chair and spot is walkable', () => { /* 3 depts × 6 agents: all chairs/spots → walkable(m, p) */ });
```

- [ ] **Step 2: Run `pnpm --filter @agent-office/web test -- layout`.** Expected: FAIL.
- [ ] **Step 3: Implement `tiles.ts` and `layout.ts` to the geometry above.**
  - A department with no present agents gets no room, as in spec §4.
  - `tiles` is row-major: `index = y * width + x`.
- [ ] **Step 4: Run the tests.** Expected: PASS. Then run `pnpm typecheck`.
- [ ] **Step 5: Commit.** The new `web/test/layout.test.ts` overwrites the 3D one in place.
  - `git add web/src/office/tiles.ts web/src/office/layout.ts web/test/layout.test.ts`
  - `git commit -m "feat(office): lay the office out on a tile grid"`

---

### Task 3: Paths

**Files:**
- Create: `web/src/office/path.ts`
- Test: `web/test/path.test.ts`

**Interfaces:**
- Consumes: `OfficeMap`, `Pt` and `walkable` (Task 2).
- Produces: `export function findPath(map: OfficeMap, from: Pt, to: Pt): Pt[] | null`.
  - The path includes both `from` and `to`.
  - When `from` equals `to`, it is `[from]`.
  - When either end isn't walkable, or there is no route, it is `null`.
  - It uses A* over 4 neighbours with a Manhattan heuristic. On ties it explores neighbours in the order up, right, down, left, so results are deterministic.

- [ ] **Step 1: Write the failing tests.**

```ts
it('shortest path length is Manhattan when clear', () => expect(findPath(m, entrance, lobbySpot)!.length).toBe(manhattan + 1));
it('goes around a desk', () => { const p = findPath(m, leftOfDesk, rightOfDesk)!; p.forEach((q) => expect(walkable(m, q)).toBe(true)); expect(p.length).toBeGreaterThan(3); });
it('every step is one tile', () => { const p = findPath(m, entrance, chair)!; p.slice(1).forEach((q, i) => expect(Math.abs(q.x - p[i].x) + Math.abs(q.y - p[i].y)).toBe(1)); });
it('reaches a chair from the entrance through the corridor and door', () => expect(findPath(m, m.entrance, m.rooms[0].desks[0].chair)).not.toBeNull());
it('null for a wall target', () => expect(findPath(m, m.entrance, { x: 0, y: 0 })).toBeNull());
it('same point', () => expect(findPath(m, m.entrance, m.entrance)).toEqual([m.entrance]));
```

- [ ] **Step 2: Run `pnpm --filter @agent-office/web test -- path`.** Expected: FAIL.
- [ ] **Step 3: Implement it.** A binary-heap or simple array open set is fine; maps are at most a few thousand tiles.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(office): find walking paths with A*"`.

---

### Task 4: Wandering and looks

**Files:**
- Create: `web/src/office/wander.ts`, `web/src/office/look.ts`
- Test: `web/test/wander.test.ts`, `web/test/look.test.ts`

**Interfaces:**
- Consumes: `OfficeMap`, `Spot` and `Pt` (Task 2); `findPath` (Task 3); `CHARACTERS` and `SpriteRef` (Task 1).
- Produces:

```ts
// wander.ts
export interface WanderTiming { waitMinMs: number; waitMaxMs: number; stayMinMs: number; stayMaxMs: number }
export const NORMAL_TIMING: WanderTiming;   // 20000, 60000, 5000, 15000
export const FAST_TIMING: WanderTiming;     // 1000, 2000, 1000, 1000 (the dev-only ?wander=fast hook)
export type WalkMode = 'seated' | 'walking' | 'staying';
export interface Walker { agentId: number; x: number; y: number; facing: 'left' | 'right'; frame: 0 | 1;
  mode: WalkMode; spotId: string | null }               // x, y in tiles (fractional while walking)
export interface WanderOptions { rng?: () => number; timing?: WanderTiming; reducedMotion?: boolean }
export class Wander {
  constructor(map: OfficeMap, opts?: WanderOptions);   // everyone seated at their chair (after a reload)
  setMap(map: OfficeMap): void;
  setBusy(busy: ReadonlySet<number>): void;
  setReducedMotion(on: boolean): void;
  step(dtMs: number): void;                            // dt capped at 100 per call
  walkers(): readonly Walker[];                        // sorted by y then agentId (draw order, back to front)
}
// look.ts
export interface Look { body: SpriteRef; hair: SpriteRef; clothes: SpriteRef; accessory: SpriteRef | null }
export function hashId(agentId: number): number;     // FNV-1a 32-bit of `agent:${agentId}`
export function lookFor(agentId: number, color: string, layers?: CharacterLayers): Look;
```

**Behaviour** (spec §5.2):

- **Each idle seated agent** has a wait timer of `waitMin + rng() * (waitMax - waitMin)`, set when they sit down. When it runs out, the agent goes wandering only if:
  - fewer than `ceil(idleCount / 3)` idle agents are away;
  - and a free spot exists that is not taken or reserved. The candidates are `coffee`, `water`, `sofa:*`, `window:<own division>:*` and `beside:<teammate in the same room>`.
- The spot is picked with `floor(rng() * candidates.length)`.
- **If the agent can't go** (the limit is reached, no spot is free, or `findPath` returns `null`), they stay seated and get a new wait timer.
- **On the way:**
  - they walk the path at 3 tiles/s;
  - `facing` follows the sign of the x step and keeps its last value on vertical steps;
  - `frame` toggles every 150 ms while walking and is 0 otherwise.
- **At the spot** they stay `stayMin + rng() * (stayMax - stayMin)` ms, then walk back to their chair, sit (`seated`, `spotId: null`) and get a new wait timer.
- **The spot is reserved** from the moment it is picked until the agent leaves it.
- **When the agent becomes busy** (`setBusy`), wherever they are, they drop the spot and walk straight back to their chair. A busy agent never starts a wander.
- **`setMap` with a changed layout:**
  - **A new agent** (not in the previous map) appears at `entrance` and walks to their chair, unless reduced motion is on, in which case they are seated.
  - **A removed agent** is dropped and their reservation freed.
  - **Every other agent** is seated at their chair in the new map, whatever they were doing.
  - **When `setMap` gets a map with the same chairs** (a same-layout refresh), it changes nothing.
- **`setReducedMotion(true)`** seats everyone and stops all wandering. `false` starts fresh wait timers.

**Look:**
- `body = bodies[h % n]`, `hair = hair[(h >>> 8) % n]`, `accessory = (h >>> 16) % (n + 1) === 0 ? null : accessories[((h >>> 16) % (n + 1)) - 1]`, where `h = hashId(agentId)`.
- `clothes` is the entry whose `color` is nearest the agent's colour by squared RGB distance; on a tie, the lowest index wins.

- [ ] **Step 1: Write the failing tests.**
  - A test map from `layoutOffice` has 1 room with 3 agents.
  - `seq(...values)` is an rng returning the values in turn.
  - `run(w, ms)` steps in 50 ms chunks.

```ts
it('starts everyone seated at their chair', () => expect(new Wander(m).walkers().map((w) => [w.mode, w.x, w.y])).toEqual(chairs.map((c) => ['seated', c.x, c.y])));
it('an idle agent leaves after its wait and comes back', () => { const w = new Wander(m, { rng: () => 0, timing: NORMAL_TIMING });
  run(w, 20_050); expect(w.walkers()[0].mode).toBe('walking');
  let back = false; for (let t = 0; t < 60_000 && !back; t += 50) { w.step(50); back = w.walkers()[0].mode === 'seated'; }
  expect(back).toBe(true); expect([w.walkers()[0].x, w.walkers()[0].y]).toEqual([chairs[0].x, chairs[0].y]); });
it('a busy agent never leaves', () => { const w = new Wander(m, { rng: () => 0 }); w.setBusy(new Set([1])); run(w, 120_000);
  expect(w.walkers().find((a) => a.agentId === 1)!.mode).toBe('seated'); });
it('becoming busy sends an away agent back', () => { /* after leaving: setBusy({id}) → mode 'walking', spotId null, then seated at chair */ });
it('at most a third of idle agents are away', () => { /* 6 agents, rng () => 0: after 20_050 ms, count(mode !== 'seated') === 2 */ });
it('no two agents share a spot', () => { /* across a 10-minute run sampling every step: spotIds of non-seated walkers are unique */ });
it('reduced motion keeps everyone seated', () => { const w = new Wander(m, { reducedMotion: true }); run(w, 120_000); expect(w.walkers().every((a) => a.mode === 'seated')).toBe(true); });
it('a new hire walks in from the entrance', () => { const w = new Wander(m); w.setMap(withHire); const n = w.walkers().find((a) => a.agentId === 9)!;
  expect([n.mode, Math.round(n.x), Math.round(n.y)]).toEqual(['walking', withHire.entrance.x, withHire.entrance.y]); });
it('setMap reseats away walkers when the layout changes', () => { /* agent away → setMap(layout with a new room) → that agent seated at its new chair */ });
it('firing frees the spot', () => { /* agent at 'coffee' → setMap without it → another agent can pick 'coffee' (rng forcing index of coffee) */ });
it('unreachable spot is skipped', () => { /* map with the coffee spot walled off by hand (tiles edited): agent picking it stays seated and gets a new timer */ });
it('step caps dt', () => { /* walking agent: step(10_000) moves at most 0.3 tiles */ });
it('walking toggles frame every 150 ms and faces the step direction', () => { /* sample frame at 0, 150, 300 ms */ });
// look.test.ts
it('same id, same look', () => expect(lookFor(7, '#ff0000')).toEqual(lookFor(7, '#ff0000')));
it('clothes nearest the agent colour', () => { /* fake layers: clothes colours ['#ff0000', '#00ff00'] → lookFor(1, '#ee1111').clothes is the red ref */ });
it('hashId is FNV-1a', () => expect(hashId(1)).toBe(fnv1a('agent:1')));   // fnv1a written out in the test
```

- [ ] **Step 2: Run `pnpm --filter @agent-office/web test -- wander look`.** Expected: FAIL.
- [ ] **Step 3: Implement `wander.ts` and `look.ts`.** `Wander` holds its own clock (the sum of `dt`). Nothing in it reads `Date.now()` or `Math.random()` unless `rng` is left out, in which case it defaults to `Math.random`.
- [ ] **Step 4: Run the tests.** Expected: PASS. Then run `pnpm typecheck`.
- [ ] **Step 5: Commit.** `git commit -m "feat(office): let idle agents wander and give each agent a look"`.

---

### Task 5: Camera and hit testing

**Files:**
- Create: `web/src/office/camera.ts`, `web/src/office/hit.ts`
- Test: `web/test/camera.test.ts` (replaces the 3D one), `web/test/hit.test.ts`

**Interfaces:**
- Consumes: `TILE`, `TileRect`, `OfficeMap` and `RoomMap` (Task 2); `Walker` (Task 4).
- Produces:

```ts
// camera.ts — map points are art pixels; screen points are CSS pixels relative to the canvas
export const ZOOMS = [0.5, 1, 2, 3, 4] as const;
export const GLIDE_MS = 600;
export interface View { width: number; height: number }
export interface Cam { cx: number; cy: number; zoom: number }           // map point at the view centre
export interface MapSize { w: number; h: number }                       // art pixels: map.width*TILE, map.height*TILE
export function overview(size: MapSize, view: View, lobbyCentre: { x: number; y: number }): Cam;
export function frameRect(rect: { x: number; y: number; w: number; h: number }, view: View, size: MapSize): Cam;
export function zoomAt(cam: Cam, view: View, at: { x: number; y: number }, dir: 1 | -1, size: MapSize): Cam;
export function panBy(cam: Cam, dx: number, dy: number, view: View, size: MapSize): Cam;
export function clampCam(cam: Cam, size: MapSize): Cam;                // cx in [0, size.w], cy in [0, size.h]
export function toScreen(cam: Cam, view: View, p: { x: number; y: number }): { x: number; y: number };
export function toMap(cam: Cam, view: View, s: { x: number; y: number }): { x: number; y: number };
export interface Glide { from: Cam; to: Cam; start: number }
export function glideAt(g: Glide, now: number): { cam: Cam; done: boolean };   // cubic ease in-out over GLIDE_MS
export function snapCam(cam: Cam, dpr: number): Cam;                    // cx, cy rounded so cx*zoom*dpr is a whole number
// hit.ts
export type MapHit = { kind: 'agent'; agentId: number } | { kind: 'room'; division: string }
  | { kind: 'hiring' } | { kind: 'board' } | null;
export function hitTest(map: OfficeMap, walkers: readonly Walker[], cam: Cam, view: View, s: { x: number; y: number }): MapHit;
```

**Rules:**
- `overview` uses the largest zoom in `ZOOMS` at which `size` fits `view`, centred on the map. When even 0.5× doesn't fit, it uses `{ cx: lobbyCentre.x, cy: lobbyCentre.y, zoom: 0.5 }`, clamped.
- `frameRect` uses the largest zoom at which the rectangle plus 1 tile of margin fits. It is centred on the rectangle, then clamped.
- `zoomAt` steps to the next or previous zoom in `ZOOMS`, staying put at either end. It keeps `toMap(at)` unchanged, then clamps.
- `hitTest` checks in this order:
  1. **Agents:** front-most first, meaning the higher walker index in the y-sorted list. An agent's box is its 16×16 sprite at `(x*TILE, y*TILE - 4)` art pixels, grown by `4 / zoom` art pixels on each side.
  2. The hiring desk, then the project board.
  3. The room whose `rect` contains the tile.
  4. Otherwise `null`.

- [ ] **Step 1: Write the failing tests.**

```ts
const size = { w: 33 * 16, h: 18 * 16 };
it('overview picks the largest zoom that fits', () => expect(overview(size, { width: 1100, height: 600 }, lobby).zoom).toBe(2));
it('overview falls back to 0.5x on the lobby', () => expect(overview({ w: 528, h: 4000 }, { width: 800, height: 600 }, { x: 264, y: 3900 }))
  .toEqual({ cx: 264, cy: 3900, zoom: 0.5 }));
it('zoomAt keeps the pointer point still', () => { const c = zoomAt(cam, view, at, 1, size); expect(toMap(c, view, at)).toEqual(toMap(cam, view, at)); });
it('zoomAt stops at the ends', () => expect(zoomAt({ ...cam, zoom: 4 }, view, at, 1, size).zoom).toBe(4));
it('clamps the centre to the map', () => expect(panBy(cam, 1e6, 1e6, view, size)).toMatchObject({ cx: 0, cy: 0 }));
it('toScreen and toMap round-trip', () => expect(toMap(cam, view, toScreen(cam, view, { x: 37, y: 91 }))).toEqual({ x: 37, y: 91 }));
it('a glide eases and lands on the target', () => { const g = { from: a, to: b, start: 0 }; expect(glideAt(g, 300).done).toBe(false);
  expect(glideAt(g, 600)).toEqual({ cam: b, done: true }); });
it('snapCam lands on device pixels', () => { const c = snapCam({ cx: 10.37, cy: 5.11, zoom: 2 }, 2); expect((c.cx * 4) % 1).toBe(0); });
// hit.test.ts
it('clicks an agent', () => expect(hitTest(m, walkers, cam, view, screenOf(walkers[0]))).toEqual({ kind: 'agent', agentId: walkers[0].agentId }));
it('the 4px margin counts', () => { /* a point 3 screen px left of the sprite box → agent; 6 px → room */ });
it('front-most agent wins where boxes overlap', () => { /* two walkers at the same x, y 0.5 apart → the larger y */ });
it('hiring desk, board, room, nothing', () => { /* screen points over m.hiringDesk, m.projectBoard, room floor, void */ });
```

- [ ] **Step 2: Run `pnpm --filter @agent-office/web test -- camera hit`.** Expected: FAIL.
- [ ] **Step 3: Implement both modules.**
- [ ] **Step 4: Run the tests.** Expected: PASS. Then run `pnpm typecheck`.
- [ ] **Step 5: Commit.** The new `web/test/camera.test.ts` overwrites the 3D one in place. `git commit -m "feat(office): add the 2D camera and hit testing"`.

---

### Task 6: Drawing, labels and the office view

**Files:**
- Create: `web/src/office/render.ts`, `web/src/office/Labels.tsx`, `web/src/office/OfficeMap.tsx`
- Move: `web/src/office3d/visual.ts` to `web/src/office/visual.ts` (unchanged), and update the import in `web/test/visual.test.ts`
- Modify: `web/src/App.tsx` (import `OfficeView` from `./office/OfficeMap`, and replace the 3D comment)

**Interfaces:**
- Consumes: everything from Tasks 1–5; `agentVisual` and `nextTickExpiry` (moved); `prefersReducedMotion` (move `web/src/office3d/motion.ts` to `web/src/office/motion.ts` unchanged); and the store's `focusedDivision`, `focusDivision`, `cameraReset`, `selectAgent`, `setScreen`, `screen` and `seenAlerts`.
- Produces: `export function OfficeView(): JSX.Element` with the same role in `App` as before.

**`render.ts`:**
- `loadSheets(): Promise<Record<SheetId, HTMLImageElement> | null>`: resolves `null` if either image fails.
- `gridCanvas(g: PixelGrid): HTMLCanvasElement`: cached per name; also gives `toDataURL()` for the DOM icons.
- `drawStatic(map, sheets | null): HTMLCanvasElement`: the size is `map.width*16` × `map.height*16`.
  - Each room's floor colour is the division colour mixed 70% toward `#1e2230` when there is no art. With art, the floor tile is drawn with a 30% fill of the division colour over it.
  - Walls, back walls, windows, doors and furniture are drawn from `INDOOR` and `CUSTOM`.
- `drawFrame(ctx, args)`, where `args` is `{ staticLayer, cam, view, dpr, walkers, looks, visuals, now, sheets }`. It sets `imageSmoothingEnabled = false`, draws the still layer through the camera transform, then for each desk the monitor: `monitorOff` when idle, `monitorOn` when queued or waiting, `monitorGlow` when working. Then it draws the walkers back to front:
  - the body, clothes, hair and accessory layers, flipped horizontally when facing left;
  - a seated agent whose status is working is raised 1 pixel during alternate 250 ms periods;
  - a walking agent is raised 1 pixel when `frame === 1`;
  - with no art, each agent is a 10×14 rectangle in their colour.

**`Labels.tsx`:**
- It uses the 3D version's registry pattern: anchors register a DOM node, and the loop sets `style.transform = translate(x px, y px)` each frame. Nothing re-renders.
- What it renders:
  - the lobby buttons (`lobby-hiring-desk`, `lobby-project-board`);
  - the room signs (`room-sign-<division>`, which call `focusDivision`);
  - one anchor per agent, holding the bubble (`agent-bubble-<id>`), the status icon and the tag button (`agent-tag-<id>`, with `data-status`).
- Status icons are `<img>` elements from `gridCanvas(CUSTOM.iconX).toDataURL()` with `image-rendering: pixelated`, carrying the existing test ids and `title`s. The flag pulses with `motion-safe:animate-pulse`.
- Pixel style: `bg-slate-950/90 border border-slate-400 rounded-none`, text 11 px.
- Bubbles (spec §6):
  - when a room is focused, they show for agents in that room;
  - in Overview, they show only for agents whose status is `waiting_for_you`.

**`OfficeMap.tsx` (`OfficeView`):**
- The root is `<div data-testid="office-map" data-focused={focused ?? ''} className="absolute inset-0 isolate overflow-hidden">`.
- **Canvas:** it fills the root, sized `cssW * dpr` × `cssH * dpr` through a `ResizeObserver`. On resize it keeps the centre and zoom, then clamps.
- **State:** `layoutOffice` is memoised from the snapshot; `drawStatic` re-runs when the map changes. One `Wander` lives in a ref, with `setMap` called on map change. `setBusy` gets the set of agents whose `agentVisual` status is `queued`, `working` or `waiting_for_you`, or whose `alert` is true.
- **Timing:** `?wander=fast` in dev uses `FAST_TIMING`. `setReducedMotion` follows `prefersReducedMotion()`, checked every frame.
- **Loop:** one `requestAnimationFrame` loop that runs only while `screen === 'office'`. Each frame it:
  1. calls `wander.step(dt)`;
  2. advances any glide;
  3. calls `drawFrame`;
  4. positions the labels.
- **Pointer input:**
  - `pointerdown` captures the pointer;
  - moves of 4 pixels or more pan with `panBy`;
  - on `pointerup`, a move of under 4 pixels runs `hitTest`:
    - an agent calls `selectAgent`;
    - a room calls `focusDivision`;
    - the hiring desk calls `setScreen('hiring')`;
    - the board calls `setScreen('projects')`.
  - A window `pointermove` with `buttons === 0` ends a drag, so the existing e2e scenario keeps working.
- **Wheel:** `deltaY < 0` zooms in; `ctrlKey` (trackpad pinch) is treated the same. It calls `zoomAt`, steps at most once per 120 ms, and calls `preventDefault` with `{ passive: false }`.
- **Camera:**
  - focusing a division glides to `frameRect` of that room's rect in pixels;
  - `focusedDivision === null`, and any change to `cameraReset`, glide to `overview`;
  - with reduced motion, the camera jumps instead of gliding;
  - the first frame sets Overview with no glide.
- **Missing art:** when `loadSheets()` gives `null`, it draws without art and shows `<p data-testid="office-art-missing">Office art didn't load. Showing a plain map.</p>` in the bottom-left corner.
- **Dev hooks:**
  - `window.__agentOfficeCamera = () => ({ cx, cy, zoom, gliding })`;
  - `window.__agentOfficeWalkers = () => wander.walkers()`.
- **FPS:** `?stats=1` shows `<span data-testid="office-fps">` with the frames per second averaged over the last second.

- [ ] **Step 1: Move `visual.ts` and `motion.ts`, and fix the imports.** Run `pnpm --filter @agent-office/web test -- visual`. Expected: PASS.
- [ ] **Step 2: Implement `render.ts`, `Labels.tsx` and `OfficeMap.tsx`, and switch `App.tsx` to the new `OfficeView`.**
- [ ] **Step 3: Run `pnpm --filter @agent-office/web test` and `pnpm typecheck`.** Expected: PASS. `office3d` still compiles but nothing imports it.
- [ ] **Step 4: Look at it with your own eyes.**
  - **Start the app:**
    - make a temporary home: `export AGENT_OFFICE_HOME=$(mktemp -d)` and `HOME=$AGENT_OFFICE_HOME`;
    - set `AGENT_OFFICE_ENGINE=fake` and `AGENT_OFFICE_FAKE_SCRIPT=web/e2e/fake-script.json`;
    - set `AGENT_OFFICE_ROSTER_URL` to a `file://` copy of the e2e roster fixture, the same way `web/e2e/prepare.ts` builds it;
    - run `pnpm dev`.
  - **Save the key and hire:** save the test key `sk-test-e2e-000000000000` in the setup screen, then hire 3 agents in 2 divisions.
  - **Check:**
    - the art looks right;
    - agents wander, using `?wander=fast`;
    - clicking an agent opens the panel;
    - clicking a room frames it, and Overview glides back.
  - **Clean up:** stop only the PIDs you started, and delete the temporary home.
- [ ] **Step 5: Commit.** `git commit -m "feat(office): draw the pixel office with wandering agents"`.

---

### Task 7: Remove the 3D office, update the browser tests and docs

**Files:**
- Delete: `web/src/office3d/` and `web/test/assets.test.ts`
- Modify: `web/package.json` (remove `three`, `@react-three/fiber`, `@react-three/drei` and `@types/three`), then run `pnpm install` so the lockfile changes
- Rename and rewrite: `web/e2e/office3d.spec.ts` becomes `web/e2e/office.spec.ts`
- Modify: `web/playwright.config.ts`: add `reducedMotion: 'reduce'` to `use`, with a comment saying why (agents sit still and clicks are steady)
- Modify: `web/e2e/*.spec.ts` and `web/e2e/helpers.ts`, wherever `office-3d` appears, to use `office-map`
- Modify: `README.md`:
  - the office description;
  - drop three.js from the stack;
  - add a "Credits" line: art by Kenney (kenney.nl), CC0.

**What `office.spec.ts` covers:**
- **Same scenarios as before:**
  - hiring creates a room (absent, then present, for `room-sign-marketing`);
  - the green tick;
  - the red marker until the task is opened;
  - the clock;
  - clicking a room and then Overview;
  - clicking an agent tag opens the panel;
  - the lobby desk and board open their screens.
- **Camera tests:** they read `__agentOfficeCamera` (`cx`, `cy`, `zoom`, `gliding`) instead of the 3D pose. A focused room has a larger `zoom`, or the same zoom with a different centre. Overview returns to the first pose exactly.
- **"Overview undoes a pan and a zoom":** drag the canvas 150 pixels and scroll the wheel; `cx` changes and `zoom` changes. Then Overview restores both.
- **"A drag whose button came up outside the window ends":** the same steps as today, asserting `cx`.
- **New: "an idle agent wanders and returns".**
  - Set `test.use({ reducedMotion: 'no-preference' })` and open `/?wander=fast`.
  - Hire one agent, then poll `__agentOfficeWalkers` until that agent's `mode` is not `seated` (within 10 s), then until it is `seated` again (within 15 s).
- **New: "office draws without art".**
  - `page.route('**/assets/kenney/**', (r) => r.abort())`, then load the page.
  - Check that `office-art-missing` is visible, and that hiring still creates the room sign and the agent tag opens the panel.
- **Removed:** the WebGL test.

- [ ] **Step 1: Delete `office3d`, remove the dependencies, run `pnpm install`, and run `pnpm typecheck`.** Expected: clean.
- [ ] **Step 2: Rewrite the e2e spec and update the config and helpers.**
- [ ] **Step 3: Run `pnpm test:e2e` in the foreground.** Expected: every test passes. Run it twice in a row; both runs must pass.
- [ ] **Step 4: Run `pnpm test && pnpm typecheck`.** Expected: PASS: shared 9, server 924 + 1 skipped, and the web count reported.
- [ ] **Step 5: Update the README, then commit in two commits.**
  - `git commit -m "refactor(web): remove the 3D office and three.js"` (deletions and `package.json`/lockfile)
  - `git commit -m "test(web): browser tests for the pixel office; docs and credits"`

---

### Controller: performance check and pull request

- **Performance:** with 40 hired agents in 5 rooms, 3 working and the rest idle with `?wander=fast`, at `?stats=1`, measure in headless Chromium (`--use-angle=metal`, 1440×900 at 2×) for 8 seconds:
  - at Overview;
  - with a room framed.
  - **Target:** about 60 fps, with no frame over 20 ms more than once a second.
  - Record the numbers in the ledger.
- **Review:** dispatch the whole-branch review, do the fix round, push `feature/pixel-office`, and open the pull request into `develop`. **Stop for the owner's review.**
