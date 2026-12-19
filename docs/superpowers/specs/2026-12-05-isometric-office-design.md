# Agent Office: Isometric Office Design

**Status:** proposed. Replaces the drawing layer of the pixel office.
**Builds on:** [Pixel office design](2026-12-04-pixel-office-design.md), which builds on the [Stage 1 design](2026-11-30-agent-office-stage-1-design.md).

## 1. Purpose

The owner wants to see the office and its agents better. The top-down pixel view is flat: walls are lines and agents are small sprites seen from above. This spec draws the same office in smooth isometric 3D, using free Kenney models, seen from a fixed angle like a board game.

The floor plan, the wandering behaviour, the panels, the status rules and everything outside the office stay as they are. Only the drawing, the camera maths, click testing and the art change.

### 1.1 What this replaces in the pixel office design

| Pixel office section | Change |
|---|---|
| §2 view, art, drawing | Smooth isometric 3D with Kenney models, drawn with three.js through React Three Fiber (§2). |
| §3 art | Replaced by §3. The roguelike sprite sheets and the code-drawn pixel grids are removed. |
| §4 floor plan | Unchanged, except each room gets a plant (§4). |
| §5.1 look | Replaced by §5.1. |
| §5.2 movement | Unchanged rules. Facing becomes four-way and walking uses the model's animation (§5.2). |
| §5.3 clicking | Same targets, found through the isometric projection (§5.3). |
| §6 status visuals | Same rules, drawn on the computer screen and above the head (§6). |
| §7 camera | Replaced by §7. |
| §8 code structure | Replaced by §8. |
| §9 performance | Same target, new method (§9). |
| §3.4 art fallback | Replaced by the loading and failure messages in §3.4. |

## 2. Key decisions

| Decision | Choice |
|---|---|
| View | Isometric, from the office's front-right corner, at a fixed angle. The camera pans and zooms; it never tilts or turns. |
| Projection | Orthographic, so things far away are drawn the same size as things near. |
| Art | Two free CC0 Kenney packs (§3). The few missing office pieces are built from simple shapes in the same style. |
| Drawing | three.js through React Three Fiber and drei, one `<Canvas>`. |
| Walls | Back walls at full height; front walls cut down to a low edge so every room can be seen into (§4). |
| Liveliness | Unchanged: idle agents wander, busy agents stay at their desks. |

## 3. Art

### 3.1 Packs

- **Kenney "Furniture Kit"** (kenney.nl/assets/furniture-kit, CC0 1.0): 140 low-poly models, including office desks, computer screens, keyboards, office chairs, walls with windows and doorways, floors, sofas, plants, kitchen pieces and a coffee machine.
- **Kenney "Mini Characters"** (kenney.nl/assets/mini-characters, CC0 1.0): 40 small chunky characters with animations, plus props.

### 3.2 Pieces used

- **From the Furniture Kit:** floor tile, plain wall, wall with window, wall with doorway, office desk, computer screen, keyboard, office chair, sofa, two potted plants, coffee machine, and a desk for the hiring desk. About 15 models.
- **From Mini Characters:** the human characters only, no robots, zombies or other non-human figures. About 20 models.
- **Built from simple shapes in the same flat, low-poly style:**
  - water cooler: a pale blue bottle on a white box;
  - project board: a whiteboard on two legs with three coloured notes.
- Exact model names are fixed in the plan after the packs are downloaded and inspected.

### 3.3 Storing and crediting

- Only the model files used, their shared textures and each pack's licence file go into the repo, under `web/public/assets/kenney/furniture-kit/` and `web/public/assets/kenney/mini-characters/`. Zips, previews and unused models do not.
- Models are stored as glTF binary (`.glb`). If a pack has no glTF files, the needed models are converted once with a script at download time, and only the converted files are committed.
- The old roguelike folders under `web/public/assets/kenney/` are removed.
- The README credits Kenney (kenney.nl), replacing the roguelike credit.
- Downloading the packs is a build step that needs the owner's yes first, with the file names and sizes.

### 3.4 Loading and failure

- While models load, the office area shows "Setting up the office…" (`office-loading`).
- If WebGL isn't available, or a model fails to load, the office area shows "The office couldn't be drawn. Your team is still in the Team list." (`office-unavailable`). The rest of the app keeps working.
- The Team list, panels, hiring and projects never depend on the office drawing.

## 4. Floor plan

The tile grid from the pixel office §4 is unchanged: lobby, corridor, rooms, desk bands, walls, doors and walkable tiles. One tile becomes one world unit in 3D, with the floor at height 0.

- **Map to world:** tile `(x, y)` is the world square from `(x, 0, y)` to `(x + 1, 0, y + 1)`. Grid y grows toward the lobby, so the lobby is at the front, nearest the camera.
- **Walls:**
  - a room's back (north) wall and left (west) wall are full height, 2.5 units;
  - its front (south) and right (east) walls are 0.3 units high, so the camera sees in;
  - the same rule applies to the lobby's walls;
  - back walls use the window wall model wherever the layout has a window;
  - doorways use the doorway wall model, or a gap in a low wall.
- **Floors:**
  - a room's floor is tinted toward its division's colour;
  - the corridor and lobby floors are a neutral light grey.
- **Desks:** each desk is the office desk model with a computer screen and keyboard facing the chair, and an office chair on the chair tile.
- **Room plant:** each room gets a potted plant in its back-left inner corner. `layoutOffice` adds the tile to `plants` and marks it as furniture, so it blocks walking. The left window spot moves one tile toward the front to make room.
- **Lobby:** the hiring desk, project board, coffee machine, water cooler, sofas and plants keep their current tiles.

## 5. Agents

### 5.1 Look

- Each agent is one of the human Mini Characters, chosen by a hash of the agent's id. The same agent always looks the same.
- Their clothes are tinted with the agent's colour (after `normaliseColour`).
  - If a character's clothes aren't a separate material in the model, the agent instead stands on a flat ring in their colour. The plan records which applies after the pack is inspected.
- Characters are scaled so their height is about 0.9 units.

### 5.2 Movement

The wander rules in pixel office §5.2 are unchanged: the same busy test, timings, spots, a third away at most, one agent per spot, 3 tiles per second, A* paths, no collisions, new hires walk in from the entrance, fired agents vanish, everyone starts seated after a reload.

- **Facing:** four-way (toward the camera's left, right, front or back), taken from the direction of the current path step. The model turns to face it at once.
- **Animations:**
  - walking agents play the model's walk animation;
  - standing agents at a spot play its idle animation;
  - seated agents use the model's sitting animation if the pack has one, on the chair. If it has none, they stand behind the desk at the chair tile with the chair pushed half a tile back. The plan records which applies.
  - a working agent adds a small typing motion: a 0.03-unit bob every 250 ms.
- **Reduced motion** (`prefers-reduced-motion`), unchanged from the pixel office:
  - agents stay at their chairs, and a new hire appears at their desk;
  - animations are held on their first frame, and there is no typing bob or pulse.

### 5.3 Clicking

- **Floor clicks:** the pointer is projected onto the floor plane to find the tile, and the existing room logic applies.
- **Agent clicks:** an agent's hit area is the screen rectangle of their figure plus 4 screen pixels around it. Where hit areas overlap, the agent nearest the camera wins. This works while agents walk.
- **Targets are unchanged:**
  - an agent opens the agent panel;
  - a room's floor or sign frames the room;
  - the hiring desk and project board open their screens.

## 6. Status visuals

The rules and `agentVisual` logic from pixel office §6 are unchanged.

| Status | Visual |
|---|---|
| Idle | Screen dark grey. The agent may wander. |
| `queued` | At the desk, with the clock icon. |
| `working` | At the desk. The screen glows blue-white (an emissive material, no extra light), and the agent types. The speech bubble shows the latest action. |
| `waiting_for_you` | At the desk. The screen is amber, with the pulsing amber flag above the agent. |
| `done` | Green tick for 10 seconds, then idle. |
| `failed`, `budget_reached`, `interrupted` | The screen is red, with the red marker until the owner opens the task. |
| `stopped` | Back to idle. |

- **Labels:** name tags, speech bubbles, status icons, room signs and the lobby buttons stay in the DOM layer over the canvas. Their styles, test ids and screen-reader text stay the same.
  - Each frame, they are placed at the projected screen point above each agent's head, or at the room sign's or lobby piece's point.
  - The compact name tags (just the icon and status) show at the two smallest zoom levels.
- **Speech bubbles:** the pixel office rules are unchanged.

## 7. Camera

- **Angle:** true isometric. The camera looks down at 35.264° from horizontal, from the front-right corner, at 45° between the map's x and y axes. One floor tile is a diamond on screen, √3 times as wide as it is tall.
- **Camera state:** the floor point at the centre of the view (in tiles), plus a zoom in screen pixels per world unit.
- **Zoom levels:** 16, 24, 36, 54 and 80 screen pixels per world unit.
  - Scrolling, and pinching on a trackpad, step through the levels with the current wheel rules, keeping the floor point under the pointer still.
- **Overview (default):** the largest zoom level at which the office's whole screen outline fits the view, centred. If none fits, the smallest level, centred on the lobby. The **Overview** button returns here.
- **Pan:** drag to move. The rules are unchanged from the pixel office:
  - the office's screen outline can't be dragged further than half a view past the view's edges;
  - the right-hand limit widens by the width the agent panel covers;
  - a drag of under 4 screen pixels counts as a click.
- **Framing a room:** a 600 ms ease-in-out glide to the largest zoom level that fits the room's screen outline, including its full-height walls.
  - With the agent panel open, the room is framed in the part of the view beside the panel.
  - Opening or closing the panel re-frames only if the camera is still where it last framed. Otherwise the camera slides by the panel's width.
- **Window resize:** the camera keeps its centre floor point and zoom, then applies the pan limits.
- **Device pixels:** the canvas renders at the device pixel ratio, up to 2.

## 8. Code structure

The unit stays `web/src/office`.

| Module | Status | Job |
|---|---|---|
| `tiles.ts`, `path.ts`, `colour.ts`, `visual.ts`, `motion.ts`, `wheel.ts` | Unchanged | As now. |
| `layout.ts` | Small change | Adds a room plant to each room (§4). |
| `wander.ts` | Small change | Facing becomes `'up' \| 'down' \| 'left' \| 'right'`. The walk frame is dropped, since the animation plays in the model. |
| `iso.ts` | New | Pure maths. Turns a world point (tile x, height, tile y) into a screen offset from the camera centre, and turns a screen point into a floor point. Also gives a rectangle's screen outline. |
| `camera.ts` | Rewritten | Pure, on top of `iso.ts`. Same functions as now: zoom levels, Overview, room framing, glides, pan limits, panel-aware framing, and screen↔floor points. |
| `hit.ts` | Rewritten | Floor tile hits through `iso.ts`, and agent hit areas from projected figure rectangles, nearest to the camera first. |
| `look.ts` | Rewritten | `lookFor(agentId)` returns the character model name. |
| `models.ts` | New | The model file list, loading through drei's `useGLTF`, cloning characters with `SkeletonUtils`, tinting, and the shapes for the water cooler and project board. |
| `scene/Building.tsx` | New | Floors, walls and furniture from the office map. Rebuilt only when the layout changes. |
| `scene/Agents.tsx` | New | One character per agent. Each frame, it reads positions and facing from `wander` and runs each animation mixer. |
| `scene/Screens.tsx` | New | Computer screen colours and glow per status. |
| `OfficeMap.tsx` | Rewritten | The React Three Fiber `<Canvas>`, with an orthographic camera driven from `camera.ts` state; pointer and wheel input; the frame loop that steps `wander`, applies glides and moves the labels; and the loading and failure states. |
| `Labels.tsx` | Small change | Positions come from `iso.ts` instead of the 2D camera. |

- **Removed:** `render.ts`, `sprites.ts`, the roguelike sprite sheets and their tests.
- **Dependencies added back:** `three`, `@react-three/fiber`, `@react-three/drei` and `@types/three`, at the versions used before the pixel office or newer.
- **Test hooks kept:** `window.__agentOfficeCamera` and `window.__agentOfficeWalkers`. A new hook, `window.__agentOfficeScreenPoint(agentId)`, returns an agent's current screen point, so browser tests can click agents.
- **Unchanged:** `web/state`, `web/panels`, `shared` and `server`.

## 9. Performance

- **Target:** 60 fps on an Apple-silicon Mac, with 40 hired agents in 5 rooms, 3 working and the rest idle and wandering. Checked at Overview and with a room framed.
- **Measurement:** the same headless method as the pixel office check, reported through `office-fps`.
- **How:**
  - furniture that repeats (floor tiles, walls, desks, chairs, screens, keyboards) is drawn as instanced meshes, one draw call per model;
  - each character is one skinned mesh with its own animation mixer;
  - shadows come from one directional light, with a single shadow map covering the office;
  - if the target is missed, shadows are turned off before anything else, and the result is reported in the PR.
- Paths are still found only when an agent starts a walk. Labels still move with `transform` only.

## 10. Testing

**Unit tests (Vitest):**
- **`iso`:**
  - a tile's corners land on a diamond √3 times as wide as it is tall;
  - screen → floor → screen round trips;
  - a rectangle's outline contains its corners.
- **`camera`:**
  - Overview fit, including when no level fits;
  - zooming keeps the pointer's floor point still;
  - pan limits, including with the panel open;
  - framing a room includes its full-height walls;
  - framing beside the panel;
  - a glide ends on its target.
- **`hit`:**
  - a floor click finds the right tile and room;
  - an agent click hits within 4 pixels of the figure and misses outside;
  - overlapping agents resolve to the one nearer the camera.
- **`look`:**
  - the same id gives the same character;
  - only human characters are chosen.
- **`layout`:** every room has a plant on a blocked tile, and all spots stay reachable.
- **`wander`:** facing follows the path direction in all four directions. The existing tests stay.
- **`visual`, `colour`, `wheel`, `path`:** unchanged.

**Browser tests (Playwright):** `web/e2e/office.spec.ts` keeps its scenarios, using the new screen-point hook to click agents:
- hiring creates a room;
- clicking an agent opens the panel;
- status markers show and clear;
- framing a room and Overview;
- the lobby buttons;
- wheel zoom and the compact tags;
- an idle agent wanders off and returns;
- a fired agent leaves.

The tests also cover:
- a test that blocks the model files and checks that `office-unavailable` shows and the Team list still works;
- runs keep reduced motion on, except for the camera and wander tests, as now.

**Manual check:** with 40 agents, at Overview and in a framed room, the office looks right, agents pass behind desks correctly, and it runs at 60 fps.

## 11. Out of scope

- Turning the camera to other angles.
- Agents visibly talking to each other. That belongs with Stage 2 collaboration.
- Furniture or decorations placed by the owner.
- Day and night lighting.
- Sound.
- Touch-screen pinch. Trackpad pinch works.

The pixel office follow-ups for resize blanking and the device-pixel setting are dropped, since that renderer is removed. The room plant is included (§4).

## 12. Delivery

- **Branch and pull request:** one branch, `feature/isometric-office`, off `develop`, with one pull request into `develop` after review. The same process applies: a task review per task, a whole-branch review, and the owner's approval before merging.
- **Order:**
  1. Download the packs (needs the owner's yes), inspect them, and commit the models used.
  2. Write `iso` and `camera`.
  3. Write `hit`, `look`, and the `layout` and `wander` changes.
  4. Write `models` and the `scene` components.
  5. Rewrite `OfficeMap` and update `Labels`.
  6. Remove `render`, `sprites` and the roguelike art, and update the README.
  7. Update the e2e tests.
  8. Run the performance check.
