# Agent Office: Office Building Design

**Status:** proposed. Spec 1 of 3 for the office building.
**Builds on:** [Isometric office design](2026-12-05-isometric-office-design.md).
**Followed by:** spec 2, the street (road, people walking, cars, light poles, trees), and spec 3, the interior fit-out (floor mats, table designs, plants, floor patterns). Each gets its own spec, plan and build.

## 1. Purpose

The owner wants the office to feel like a real building. Today every department is a room on one big floor plan. This spec stacks the departments into a tower, one department per floor, with the lobby on the ground floor.

- From outside, the owner sees the whole tower: a sign, a colour band and lit windows on every floor, so they can tell at a glance which floors are busy, waiting or in trouble.
- Clicking a floor zooms into it. Inside, the floor is drawn in the isometric view and can be turned in quarter turns.
- Leaving a floor zooms back out to the tower.

This spec covers the building and getting around it. The street outside and the furniture design pass are specs 2 and 3.

### 1.1 What this changes in the isometric office design

| Isometric office section | Change |
|---|---|
| §2 key decisions | The camera gains a building view and quarter-turn rotation inside a floor (§2). |
| §3 art | No new downloads. The lift door is built from simple shapes (§4.3). |
| §4 floor plan | Replaced by one fixed-size floor per department, plus the lobby (§4). |
| §5.2 movement | Same rules, limited to the agent's own floor. Hires and leavers use the lift (§6). |
| §5.3 clicking | Adds building clicks and rotated floor clicks (§5.4, §7). |
| §6 status visuals | Unchanged inside a floor. Adds floor windows outside (§5.2). |
| §7 camera | Adds the building view, entering and leaving, and rotation (§7). |
| §8 code structure | Updated by §8. |
| §9 performance | Same target, measured in both views (§9). |

## 2. Key decisions

| Decision | Choice |
|---|---|
| Floors | The lobby is the ground floor. Above it, one floor for each department that has agents, in today's department order. A new floor appears when a hire lands in a department that had none. |
| Floor size | Every floor has the same footprint: 12 desks in 3 rows of 4, plus a break corner and a lift door. |
| Overflow | A department's 13th agent gets a second floor directly above its first, named with a number (for example "Engineering 2"). |
| Outside | Each floor shows a department sign, a colour band and status windows. |
| Agents | Agents stay on their own floor. Each floor has its own break corner. |
| Navigation | One 3D world. Clicking a floor glides the camera in, the floors above lift away, the near walls drop low and the contents appear. Leaving reverses it. |
| Rotation | Inside a floor only, in quarter turns (90°), animated. The building view keeps a fixed angle. |
| Server and data | Unchanged. The building is worked out in the browser from today's departments and agents. |

## 3. Floors and their order

- **Lobby:** always the ground floor, numbered **G**. It exists even with no agents hired.
- **Department floors:** numbered 1, 2, 3 and up from the lobby, in department `order`, counting only departments with present agents (not fired).
- **Which floor an agent is on:** an agent's desk number is their position in their department's `agentIds` list, counting present agents only, as today. Desks 1–12 are on the department's first floor, 13–24 on its second, and so on.
- **Overflow floors:** come directly above the department's first floor, before the next department. They are named with the department label and a number from 2 (for example "Engineering 2"). The first floor keeps the plain label.
- **Floor ids:** `lobby`, the division for a first floor (for example `engineering`), and the division plus a number for overflow floors (for example `engineering:2`).
- **Changes:**
  - when a hire needs a floor that doesn't exist, it is added in its place and the floors above move up one storey;
  - when a floor's last agent leaves, the floor is removed and the floors above move down one storey;
  - when an agent leaves and the desks behind them shift up, an agent whose desk moves to another floor leaves their old floor through the lift and walks out of the lift on the new one (§6).
- **Size:** 5 departments make a 6-storey tower with the lobby. With 40 agents across 5 departments, that grows to 7–9 storeys, depending on how many departments pass 12 agents.

## 4. Floor plan

Every floor, the lobby included, uses the same tile grid and the same footprint, so the tower's sides are straight. Tiles map to the world as today: tile `(x, y)` is the square from `(x, 0, y)` to `(x + 1, 0, y + 1)`, with the floor at height 0.

### 4.1 Footprint

- **Size:** 20 × 13 inner tiles, inside a 1-tile wall all round, so 22 × 15 tiles in all.
- **Work area:** the left 13 inner columns, laid out like today's room:
  - a 2-tile back strip with the windows;
  - 3 desk bands of 3 tiles, each with 4 desks; a desk is 2 tiles wide and desks are 3 tiles apart, starting 1 tile in from the left wall, with the chair on the tile in front of the desk's left half;
  - a 2-tile front strip to walk along.
- **Aisle:** the next inner column, kept clear.
- **Break corner:** the right 6 inner columns (§4.2).
- **Walls:** which walls are full height and which are low depends on the view (§5.3).
- **Windows:** on the back wall, at the same places as today's room windows, with their window spots.
- **Plant:** a potted plant in the back-left inner corner, as today.
- **Floor colour:** the work area is tinted toward the department's colour; the aisle and break corner are a neutral light grey.

### 4.2 Break corner

Each department floor's break corner holds a coffee machine, a water cooler, a sofa and a plant, reusing today's models and shapes. They give the floor's `coffee`, `water` and `sofa` wander spots. The lift door is on the back wall, in the break corner (§4.3).

### 4.3 Lift door

- On the back wall of every floor, in the break corner, with one walkable tile in front of it.
- Built from simple shapes in the Kenney style, like the water cooler and project board: a grey frame, two closed door panels and a small lit panel beside it.
- It is scenery: clicking it does nothing.

### 4.4 Lobby

- The lobby has the same footprint and walls.
- It keeps today's lobby pieces: the hiring desk, project board, coffee machine, water cooler, sofas and plants, rearranged to fit, with the lift door on the back wall.
- It has a main entrance in the front wall, facing the street that spec 2 adds.
- It has no agents for now. The hiring desk and project board are clickable, as today.

## 5. The building view

### 5.1 The tower

- Each storey is drawn as a closed block of the floor footprint, 3 units tall: a floor slab, walls and windows. Nothing inside is drawn.
- The storeys sit directly on top of each other, the lobby at the bottom, on a plain flat plot. Spec 2 replaces the plot with the street.
- The top storey is capped with a roof: a flat slab with a low edge.
- **Department sign:** on the front of each storey, in the DOM label layer like today's room signs. It shows the floor label (for example "Engineering" or "Engineering 2"). The lobby's says "Lobby".
- **Colour band:** a strip in the department's colour along the bottom of each storey's outside walls. The lobby's band is neutral grey.

### 5.2 Status windows

Each storey has a row of windows along its two faces that the camera sees. All of a floor's windows share one state, taken from the agents on that floor, with the highest one winning:

| Priority | State | When | Windows |
|---|---|---|---|
| 1 | Alert | Any agent on the floor has the red marker (`agentVisual(...).alert`). | Red |
| 2 | Waiting | Any agent's status is `waiting_for_you`. | Amber |
| 3 | Working | Any agent's status is `working` or `queued`. | Lit warm white |
| 4 | Idle | Otherwise. | Dim |

- The lobby's windows are always lit warm white.
- Windows use emissive materials, with no extra lights.
- With reduced motion off, changes fade over 300 ms. With it on, they switch at once.

### 5.3 Walls inside a floor

Inside a floor, the two walls farthest from the camera are full height (2.5 units) and the two nearest it are low (0.3 units), so the camera always sees in. Which walls these are follows the current rotation. Window walls use the window wall model when they are full height.

### 5.4 Pointing and clicking

- Hovering a storey or its sign highlights it: its colour band and sign brighten, and the pointer becomes a hand.
- Clicking a storey's block or its sign enters that floor (§7.2).
- The click test projects each storey's block to the screen and picks the one nearest the camera under the pointer, using the same projection as the drawing.
- Drag and wheel zoom work as today.

## 6. Agents on floors

- **Own floor:** an agent's wander spots (coffee, water, sofa, window and beside a colleague) are only those on their own floor. The rest of the wander rules are unchanged.
- **Joining:** a new hire walks out of the lift door to their desk.
- **Leaving:** a fired agent walks to the lift door and vanishes there. If they were their floor's last agent, the floor is removed after they vanish (§3).
- **Moving floor:** an agent whose desk moves to another floor (§3) leaves through the lift, as above, and joins the new floor as a new hire does.
- **Only the floor you're in is animated.** Agents on other floors aren't drawn, and their walkers aren't stepped.
- **Entering a floor:** its agents start as after a reload: at their desks, with idle agents starting to wander from there.
- **Reduced motion:** unchanged. Agents stay at their desks, and joiners appear at their desk.
- **Status visuals inside a floor** are unchanged from the isometric office (screens, icons, speech bubbles, name tags).

## 7. Camera and navigation

### 7.1 Where you are

The office is in one of two places:

- **Building:** the tower view.
- **Floor:** one floor, with a rotation of 0, 1, 2 or 3 quarter turns.

The office starts in the building view. A reload starts in the building view again.

### 7.2 Entering a floor

Clicking a storey or its sign enters that floor. Over 600 ms, with an ease-in-out curve:

- the camera glides to frame the floor, as room framing does today;
- the floors above rise by 2 storeys and fade out;
- the floors below fade out;
- the near walls of the chosen floor drop from full height to low, and its contents fade in.

Clicks and keys for the office are ignored while the glide runs. With reduced motion on, the switch is instant.

**From the Team list:** clicking an agent enters their floor the same way and opens their panel. The floor is framed in the part of the view beside the panel. If you are already inside another floor, it changes floor as the up and down buttons do (§7.5).

### 7.3 Inside a floor

A small bar over the office shows the floor's name and number (for example "3 · Engineering") and these buttons:

| Button | Key | Action |
|---|---|---|
| Building | Escape | Leave the floor (§7.5). Takes the Overview button's place inside a floor. |
| Rotate left | Q | Turn the view a quarter turn counter-clockwise. |
| Rotate right | E | Turn the view a quarter turn clockwise. |
| Floor up | | Go to the floor above. Disabled on the top floor. |
| Floor down | | Go to the floor below. Disabled in the lobby. |

- The keys are ignored while a text field has focus or a modal is open.
- Drag, wheel zoom and the zoom levels work as today. Framing a room becomes framing the floor.
- Agent clicks, the hiring desk and the project board work as today, through the rotated projection.

### 7.4 Rotation

- A quarter turn takes 400 ms with an ease-in-out curve. The camera orbits around the floor point at the centre of the view, keeping its zoom.
- Rotation 0 is today's angle, from the front-right corner. Each step moves the camera 90° around.
- The drawing, the DOM labels and the click tests all use one projection that includes the rotation, so they agree at every angle.
- Clicks are ignored while a turn runs. Pressing again during a turn queues one more turn at most.
- With reduced motion on, the view turns at once.
- Changing floor with the up and down buttons keeps the rotation. Entering from the building view starts at rotation 0.

### 7.5 Leaving a floor and changing floor

- **Leaving:** the Building button or Escape plays the entry in reverse over 600 ms and returns to the building view at its fixed angle, framed as the Building overview.
- **Changing floor:** the up and down buttons glide the camera one storey over 600 ms, fading the old floor's contents out and the new floor's in. With reduced motion on, it switches at once.
- **When your floor is removed** (its last agent left), the office returns to the building view as if you had pressed Building.

### 7.6 Building view camera

- The same isometric angle, zoom levels, drag limits and wheel rules as today.
- **Building overview (default):** the largest zoom level at which the whole tower, roof included, fits the view, centred on the tower. If none fits, the smallest level, centred on the tower. In the building view, the Overview button returns here.
- With the agent panel open, the tower is framed in the part of the view beside the panel.

## 8. Code structure

The unit stays `web/src/office`.

| Module | Status | Job |
|---|---|---|
| `layout.ts` | Rewritten | `layoutBuilding(departments, agents)` replaces `layoutOffice`. It returns the floors in order, lobby first and overflow floors right after their first. Each floor carries today's floor-plan fields (tiles, desks, spots, plant, windows) plus its id, label, number, colour, lift door and break corner, at the fixed footprint (§4). |
| `tower.ts` | New | Pure. Storey heights, each storey's block in the world, and `floorWindows(agentIds, tasks, seen, now)`, which gives a floor's window state (§5.2). |
| `iso.ts` | Changed | The projection takes a rotation (an angle around a centre point), shared by drawing, labels and click tests. |
| `camera.ts` | Changed | Adds the building overview, floor framing, rotation targets and glides, and the enter and leave glides. |
| `hit.ts` | Changed | Adds building clicks (the storey nearest the camera) and rotated floor and agent clicks. |
| `wander.ts` | Small change | Walkers are kept per floor, spots come from the agent's floor, and joiners and leavers use the lift door. |
| `scene/Tower.tsx` | New | Draws the outside: storey blocks, colour bands, status windows, the roof and the plain plot. |
| `scene/Floor.tsx` | Renamed from `scene/Building.tsx` | Draws only the current floor, with near and far walls set by the rotation. |
| `scene/parts.ts` | Changed | The fixed floor, break corner, lift door and rearranged lobby. |
| `scene/Transition.tsx` | New | Runs the enter, leave and change-floor glides: camera, rising and fading floors, dropping walls and fading contents. |
| `FloorBar.tsx` | New | The floor name and the Building, rotate and floor buttons, and the Q, E and Escape keys. |
| `OfficeMap.tsx` | Changed | Switches between the building and floor views, and wires clicks, hover and the bar. |
| `Labels.tsx` | Changed | Floor signs in the building view; today's labels inside a floor, through the rotated projection. |
| Office store | Changed | The focused room becomes where you are: the building, or a floor id and rotation. A Team list agent click goes to their floor. |

- **Test hooks:** `window.__agentOfficeCamera` adds where you are (building, or the floor id and rotation). `window.__agentOfficeScreenPoint(agentId)` works inside a floor at any rotation.
- **Test ids:** `floor-sign-<floor id>` for each sign, `floor-bar`, `floor-building`, `floor-rotate-left`, `floor-rotate-right`, `floor-up` and `floor-down`.
- **Unchanged:** the server, `shared`, the panels, approvals, hiring and projects screens, the Team list (apart from going to the agent's floor), and the 3D models. No new downloads.

## 9. Performance

- **Target:** 60 fps on an Apple-silicon Mac, with 40 hired agents across 5 departments, 3 working and the rest idle.
- **Measured:** in the building view, and inside the busiest floor, with the headless method and `office-fps` reporting used for the isometric office.
- **How:**
  - storey blocks and windows repeat, so they are drawn as instanced meshes;
  - only the current floor's furniture and agents are drawn and animated;
  - the shadow map covers the tower in the building view and the floor inside one.
- If the target is missed, shadows are turned off first, as today, and the result is reported in the PR.

## 10. Failure handling

Unchanged from the isometric office: the "Setting up the office…" note while models load, and the "couldn't be drawn" message if WebGL or the models fail. The Team list, hiring and projects keep working without the 3D view.

## 11. Testing

**Unit tests (Vitest):**
- **`layout`:**
  - every floor, the lobby included, has the same footprint;
  - the lobby is first and departments keep their order;
  - a department's 13th agent gets an overflow floor directly above its first, named with a 2;
  - firing a floor's last agent removes the floor and moves the floors above down;
  - every floor's desks, spots, break corner and lift tile are reachable.
- **`tower`:** window state priority (alert over waiting over working over idle), and the lobby always lit.
- **`iso`:** screen → floor → screen round trips at all four rotations.
- **`camera`:** the building overview fits the whole tower; floor framing at each rotation; a rotation glide ends on its target.
- **`hit`:** building clicks hit the right storey, including the one nearer the camera where blocks overlap on screen; agent clicks hit at each rotation.
- **`wander`:** agents only pick spots on their own floor; joiners start at the lift door; leavers walk to it.

**Browser tests (Playwright):**
- the building view shows a sign for each floor;
- clicking a sign enters that floor;
- the rotate buttons and the Q and E keys turn the view;
- Escape and the Building button return to the building view;
- the floor up and down buttons change floor, and are disabled at the top floor and the lobby;
- a Team list agent click lands on their floor with their panel open;
- firing a floor's last agent removes its sign, and takes you out if you were inside;
- an agent waiting for approval turns their floor's windows amber.

The existing office tests are updated to enter a floor first. Runs keep reduced motion on, except for the camera, rotation and wander tests.

**Manual check:** with 40 agents, the tower looks right in the building view, entering and leaving glide smoothly, each rotation looks right, and both views run at 60 fps.

## 12. Out of scope

- The street, people, cars, light poles and trees (spec 2).
- The furniture and floor design pass: floor mats, table designs, more plants, floor patterns (spec 3).
- Agents riding the lift between floors.
- Rotating the whole building.
- Touch gestures for rotation.
- Free rotation or tilting.

## 13. Delivery

- **Branch and pull request:** one branch, `feature/office-building`, off `develop`, with one pull request into `develop` after review. The same process applies: a task review per task, a whole-branch review, and the owner's approval before merging.
- **Order:**
  1. Write `layoutBuilding` and the fixed floor plan.
  2. Write `tower` and the window states.
  3. Add rotation to `iso`, and the building view and rotation to `camera` and `hit`.
  4. Update `wander` for floors and the lift.
  5. Write the scene: `Tower`, `Floor`, the parts changes and `Transition`.
  6. Write `FloorBar`, and update `OfficeMap`, `Labels` and the store.
  7. Update the browser tests.
  8. Run the performance check.
