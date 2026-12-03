# Agent Office: Pixel Office Design

**Status:** proposed. Replaces the 3D office of the Stage 1 design.
**Builds on:** [Stage 1 design](2026-11-30-agent-office-stage-1-design.md).

## 1. Purpose

The owner wants the office to look like a 2D pixel-art game instead of a low-poly 3D scene. This spec swaps the office's drawing layer, camera and art. Everything around the office stays as it is: the panels, hiring, projects, tasks, approvals, the server, the API and the data model.

### 1.1 What this replaces in the Stage 1 design

| Stage 1 section | Change |
|---|---|
| §1, §2, §2.2, §6.2, §7, §13 wording "3D office" or "in 3D" | Read as "the office". |
| §3 web client row | React Three Fiber and drei are dropped. The office is drawn with the browser's Canvas 2D API. |
| §4 diagram, §4.1 `web/office3d` unit and §14 layout | Replaced by the `web/office` unit in §8 of this spec. |
| §11.1 floor plan and look | Replaced by §3 and §4. |
| §11.2 status visuals | Same rules, drawn as pixel art (§6). |
| §11.3 camera | Replaced by §7. |
| §11.4 panels | Unchanged, except they are drawn over the office map instead of a 3D view. |
| §11.5 performance | Replaced by §9. |
| The "3D can't be drawn" fallback | Removed. Every supported browser has Canvas 2D. The Team list stays. |

## 2. Key decisions

| Decision | Choice |
|---|---|
| View | Top-down, like a floor plan seen from above. |
| Art | Two free CC0 packs from Kenney, plus a few office pieces drawn in code in the same style (§3). |
| Liveliness | Idle agents wander the office. Busy agents stay at their desks (§5). |
| Drawing | Canvas 2D with image smoothing off, one animation loop. No game library. |
| The 3D office | Removed with its libraries. |

## 3. Art

### 3.1 Packs

- **Kenney "Roguelike Indoors"** (kenney.nl/assets/roguelike-indoors, CC0 1.0): floors, walls, doors, windows, tables, chairs, shelves, plants and other furniture.
- **Kenney "Roguelike Characters"** (kenney.nl/assets/roguelike-characters, CC0 1.0): characters built from layers (body, hair, clothes and accessories), facing the viewer, in one pose.
- Both use 16×16 pixel tiles in the same style.

### 3.2 Storing and crediting

- Only the sprite-sheet images and each pack's licence file go into the repo, under `web/public/assets/kenney/roguelike-indoors/` and `web/public/assets/kenney/roguelike-characters/`. The zips and preview images do not.
- CC0 allows this in a public repo. The README credits Kenney (kenney.nl) anyway, as the packs ask.
- Downloading the packs is a build step that needs the owner's yes first, with the file names and sizes.

### 3.3 Pieces drawn in code

The furniture pack is made for homes, so these office pieces are drawn in code as 16×16 pixel grids, using colours taken from the packs:

- office desk (2 tiles wide)
- monitor, in three states: off, on, glowing
- office chair
- water cooler
- coffee machine
- status icons: clock, amber flag, red marker, green tick

### 3.4 If the art fails to load

The map is drawn with flat coloured tiles and plain coloured figures, and a small notice says the office art didn't load. Clicking, status and panels keep working.

## 4. Floor plan

All sizes are in tiles. One tile is 16×16 art pixels.

- **Lobby:** a band across the front (bottom) of the office, 8 tiles deep and as wide as the office.
  - It holds the hiring desk (opens the hiring screen) and the project board (opens the projects screen).
  - It also has a coffee machine, a water cooler, a sofa and plants, which agents wander to.
  - The office entrance is in the middle of the lobby's front wall.
- **Corridor:** 3 tiles wide, running up the middle of the office from the lobby. It splits the rooms into two columns.
- **Department rooms:**
  - Two columns, one each side of the corridor, filled left then right, row by row, in the roster's `divisions.json` order.
  - Each room has a door onto the corridor.
  - Inside, a room is 13 tiles wide. From the top it has:
    - 2 tiles of back wall, with windows, the department sign and a plant;
    - then one 3-tile band per row of desks: desk, chair, aisle;
    - then 2 tiles of floor in front of the door.
  - A row holds up to 4 desks. A room has as many rows as it needs, and at least one.
  - A room's floor is tinted with its division's colour, and its sign shows the division's label.
  - Rooms in the same row of the grid are as deep as the deeper of the two, so walls line up.
  - Walls are 1 tile thick. Neighbouring rooms share a wall.
- **Desks:** each hired agent gets a desk in their division's room, in hiring order (left to right, then the next row down). Their chair is the tile below the desk.
- **Walkable tiles:** floor, doorways, aisles and chair tiles. Walls, desks and furniture block.
- A room appears when the first agent in its division is hired. It disappears when its last agent is fired.

## 5. Agents

### 5.1 Look

- Each agent's look is chosen from the character layers using a hash of the agent's id: body, hair and accessories. The same agent always looks the same.
- The clothes layer is the one whose main colour is closest to the agent's colour.
- The agent's emoji and nickname float above their head.

### 5.2 Movement

**Busy agents stay put.** An agent whose status (from `statusTask`) is `queued`, `working` or `waiting_for_you`, or who has an unread red marker, sits at their desk.

**Idle agents wander:**
- Every 20–60 seconds (chosen at random each time), an idle agent may pick a spot:
  - the lobby coffee machine;
  - the lobby water cooler;
  - a lobby sofa;
  - a window in their own room;
  - the tile beside a teammate's chair.
- They walk there, stay 5–15 seconds, then walk back to their chair.
- At most a third of idle agents (rounded up) are away from their desks at once.
- Each spot holds one agent. An agent never picks a spot that is taken or reserved.
- Walking speed is 3 tiles per second, along the shortest path on walkable tiles (A* over the 4 neighbouring tiles).
- Agents may pass through each other. There is no collision.

**Walking look:** the character pack has one pose, so a walk is a 2-frame bob of 1 art pixel every 150 ms. The sprite flips to face left or right.

**When an agent becomes busy** while away from their desk, they walk straight back. Their status markers appear at once and follow them.

**New hire:** they walk in from the office entrance to their chair.

**Fired agent:** they disappear at once.

**Reduced motion:** when the browser reports `prefers-reduced-motion`:
- agents stay at their chairs;
- a new hire appears at their desk;
- there is no walking bob, typing motion or pulse.

**After a reload,** every agent starts at their chair.

### 5.3 Clicking

- Clicking an agent opens the agent panel, even while they walk.
- An agent's hit area is their sprite plus 4 screen pixels around it. Where hit areas overlap, the agent drawn in front wins.
- Clicking a room's floor or sign frames that room (§7).
- Clicking the hiring desk or the project board opens its screen.

## 6. Status visuals

These are the same rules as Stage 1 §11.2, using the same `agentVisual` logic, which moves unchanged from `web/office3d/visual.ts`.

| Status | Visual |
|---|---|
| Idle | Monitor off. The agent may wander. |
| `queued` | At the desk, with a small clock icon. |
| `working` | At the desk. The monitor glows, and the agent's head bobs 1 pixel every 250 ms (typing). The speech bubble shows the latest action. |
| `waiting_for_you` | At the desk, with a pulsing amber flag above them. |
| `done` | Green tick for 10 seconds, then idle. |
| `failed`, `budget_reached`, `interrupted` | Red marker until the owner opens the task. |
| `stopped` | Back to idle. |

- **Speech bubbles:**
  - in a framed room, they show only for agents in that room;
  - in Overview, they show only for agents waiting for the owner.
- **Labels and markers:** name tags, speech bubbles and status icons are drawn in a DOM layer over the canvas, in a pixel style: a dark box with a 1-pixel border and square corners. That keeps text sharp, keeps the existing test ids and keeps them readable to screen readers. Their positions follow the agents every frame.

## 7. Camera

- **Map:** the office is a 2D map in art pixels, drawn at a zoom level.
- **Zoom levels:** 0.5×, 1×, 2×, 3× and 4× art pixels per screen pixel.
  - Scrolling, or pinching on a trackpad, steps through them, keeping the point under the pointer still.
  - Whole steps keep pixels square and crisp. 0.5× is only for very large offices.
- **Overview (default):** the largest zoom level at which the whole office fits the view, centred.
  - When even 0.5× doesn't fit, Overview uses 0.5× and centres on the lobby.
  - The **Overview** button returns here.
- **Pan:** drag to move the map.
  - The map can't be dragged further than half a view past its edges.
  - A drag of under 4 screen pixels counts as a click.
- **Framing a room:** clicking a room glides the camera over 600 ms (ease in and out) to the largest zoom level that fits that room. **Overview** glides back.
- **Window resize:** the camera keeps its centre and zoom, then clamps to the map.
- **Device pixels:** the canvas is sized in device pixels and draws with image smoothing off, so art stays sharp on Retina screens. Glides use exact positions while moving, then land on whole device pixels.

## 8. Code structure

A new unit `web/office` replaces `web/office3d`.

| Module | Job |
|---|---|
| `tiles.ts` | Tile size and floor-plan constants from §4, and the tile kinds. |
| `layout.ts` | `layoutOffice(divisions, team)` returns the office map. The map holds the tile grid with walkability, the rooms, the desks and chairs, the wander spots, the lobby and the entrance. Pure function. |
| `path.ts` | `findPath(map, from, to)`: A* over walkable tiles, returning a list of tiles. Pure function. |
| `wander.ts` | A simulation of each agent's position, facing and walk frame. Its inputs are the map, each agent's busy flag and reduced motion. It has `step(dtMs)`, and its random numbers and clock are injectable. Pure apart from its own state. |
| `look.ts` | `lookFor(agentId, color)` returns the sprite layers for an agent. Pure. |
| `sprites.ts` | Loads the sheets, names the sprites used, and holds the pixel grids from §3.3. |
| `camera.ts` | Zoom steps, Overview fit, room framing, glides, pan limits, and turning screen points into map points and back. Pure. |
| `render.ts` | Draws the still layer (floors, walls, furniture) to an offscreen canvas when the layout changes. Each frame it draws that layer, then agents and animated pieces (monitors, pulse). |
| `OfficeMap.tsx` | The React component: the canvas, one `requestAnimationFrame` loop, pointer and wheel input, and hit testing. |
| `Labels.tsx` | The DOM layer for name tags, bubbles, icons, room signs and lobby buttons. |
| `visual.ts` | Moved unchanged from `office3d`. |

- **Removed:**
  - `web/src/office3d/`;
  - the `three`, `@react-three/fiber`, `@react-three/drei` and `@types/three` dependencies.
- **Unchanged:** `web/state`, `web/panels`, `shared` and `server`.

## 9. Performance

- **Target:** 60 fps on an Apple-silicon Mac with 40 hired agents in 5 rooms:
  - 3 working;
  - the rest idle and wandering;
  - checked at Overview and with a room framed.
- **Measurement:** the same headless method as the Stage 1 check.
- **How:**
  - the still layer is cached and only redrawn when the layout changes;
  - each frame draws one image for the still layer, plus about 5 small images per agent;
  - paths are found only when an agent starts a walk;
  - the DOM labels move with `transform` only.

## 10. Testing

**Unit tests (Vitest):**
- **`layout`:**
  - room order follows `divisions.json`;
  - rows grow at 4 desks;
  - two rooms in the same grid row get the same depth;
  - every desk's chair is walkable;
  - every wander spot and chair can be reached from the entrance.
- **`path`:**
  - finds the shortest path;
  - goes around desks and walls;
  - returns nothing for a target that can't be reached.
- **`wander`, with seeded random numbers and a fake clock:**
  - a busy agent never leaves the desk;
  - an agent that becomes busy heads back to the desk;
  - no more than a third of idle agents are away;
  - no two agents share a spot;
  - reduced motion keeps everyone seated;
  - a new hire walks from the entrance.
- **`look`:**
  - the same id gives the same look;
  - the clothes colour is closest to the agent's colour.
- **`camera`:**
  - Overview fit, including the case where 0.5× doesn't fit;
  - zooming keeps the pointer point still;
  - pan limits;
  - screen-to-map round trips;
  - a glide ends on the target.
- **`visual`:** the existing tests move with the file.

**Browser tests (Playwright):**
- `web/e2e/office3d.spec.ts` becomes `office.spec.ts` with the same scenarios:
  - hiring creates a room;
  - clicking an agent opens the panel;
  - status markers show and clear;
  - framing a room and Overview;
  - the lobby buttons.
- **Test ids:**
  - `office-3d` becomes `office-map`;
  - `office-3d-unavailable` and its test are removed;
  - all other office test ids stay the same.
- E2e runs set reduced motion, so agents sit still and clicks are steady. One test turns motion on and checks that an idle agent leaves the desk and comes back, using a test hook that shortens the wander times.

**Manual check:** with 40 agents, at Overview and in a framed room, the office looks right and runs at 60 fps.

## 11. Out of scope

- Walk-cycle animation frames. The pack has one pose.
- Agents visibly talking to each other. That belongs with Stage 2 collaboration.
- Sound.
- Day and night lighting.
- Decorating or moving furniture.
- Touch-screen pinch. Trackpad pinch works.

## 12. Delivery

- **Branch and pull request:** one branch, `feature/pixel-office`, off `develop`, with one pull request into `develop` after review. The same build process as Stage 1 applies: a task review per task, a whole-branch review, and the owner's approval before merging.
- **Order:**
  1. Download and commit the packs (needs the owner's yes).
  2. Write `tiles`, `layout` and `path`.
  3. Write `wander` and `look`.
  4. Write `camera`.
  5. Write `render`, `OfficeMap` and `Labels`, and wire them into `App`.
  6. Remove `office3d` and its dependencies.
  7. Update the e2e tests and the README.
  8. Run the performance check.
