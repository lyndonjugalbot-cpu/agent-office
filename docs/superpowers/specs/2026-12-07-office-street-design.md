# Agent Office: Office Street Design

**Status:** proposed. Spec 2 of 3 for the office building.
**Builds on:** [Office building design](2026-12-06-office-building-design.md) (spec 1) and the [isometric office design](2026-12-05-isometric-office-design.md).
**Followed by:** spec 3, the interior fit-out (floor mats, table designs, plants, floor patterns).

## 1. Purpose

When the owner leaves a floor, they see the tower standing on a plain grey plot. This spec puts it on a street corner: roads with cars passing, pavements with people walking by, lamp posts and trees.

The street is scenery. It makes the building view feel alive. It does not show anything about the office: it looks the same whether agents are busy or idle.

### 1.1 What this changes in the office building design

| Spec 1 section | Change |
|---|---|
| §5.1 the tower | The plain plot is replaced by the street (§3). |
| §7.6 building view camera | The overview frames the tower and the crossroads; panning stops at the edge of the ground (§6). |
| §8 code structure | Adds `street.ts` and `scene/Street.tsx`; the move, turn and panel logic leaves `OfficeMap.tsx` for a hook (§7). |
| §9 performance | Same target, measured with the street (§8). |

## 2. Key decisions

| Decision | Choice |
|---|---|
| Purpose | Scenery only. The street does not react to the office. |
| Layout | A corner: a road along the tower's front and one along its right-hand (east) side, meeting at a crossroads off the tower's front-right corner. |
| Traffic | Clock-driven: every car's and person's position is worked out from the time alone, with no stored state. |
| Crossroads | Timed so that cars from the two roads are never in it together and no car ever stops. Traffic lights show the same timing. |
| Cars | Straight through only, one lane each way, driving on the right. |
| People | The office's own small characters, walking along the pavements. They never cross a road. |
| When it shows | The building view only. It fades out with the tower when entering a floor. |
| Reduce Motion | The street is drawn but frozen at one fixed moment. |
| Art | Three more free Kenney packs (CC0): Car Kit, City Kit Roads and Nature Kit. |
| First step | Move the move, turn and panel logic out of `OfficeMap.tsx` into a hook, with no change in behaviour. |

## 3. The street layout

All positions are in floor tiles, on the same grid as spec 1: x grows east, y grows south (towards the camera at turn 0). The tower covers x 0–22, y 0–15; its front (south) face has the lobby door at x 11.

```
            north (behind the tower)
     ┌──────────────────────┐ ░ ┌──────┐ ░
     │        TOWER         │ ░ │ side │ ░
     │   x 0–22, y 0–15     │ ░ │ road │ ░
     └──────────[door]──────┘ ░ │x24–30│ ░
   ░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │      │ ░░░░░░░░░
   ══════ front road y 17–23 ═══╬ X ╬═══════════════
   ░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │      │ ░░░░░░░░░
     grass                    ░ │      │ ░  grass
            south (towards the camera)
```

### 3.1 Ground

- The ground is a 70 × 70 square from x −24 to 46 and y −24 to 46.
- It replaces spec 1's plain plot (`PLOT` in `scene/Tower.tsx`).
- Everything outside the roads and pavements is grass.

### 3.2 Roads

| Road | Runs | Covers | Lanes |
|---|---|---|---|
| Front road | East–west, the full width of the ground | y 17–23 | Westbound y 17–20 (centre 18.5); eastbound y 20–23 (centre 21.5) |
| Side road | North–south, the full depth of the ground | x 24–30 | Southbound x 24–27 (centre 25.5); northbound x 27–30 (centre 28.5) |

- The crossroads is where they overlap: x 24–30, y 17–23.
- Each lane has a dashed centre line between it and the opposite lane. The crossroads has no lines.

### 3.3 Pavements

Each road has a 2-tile pavement on both sides:

| Pavement | Covers |
|---|---|
| North of the front road (west of the crossroads it runs along the tower's front) | y 15–17 |
| South of the front road | y 23–25 |
| West of the side road (north of the crossroads it runs along the tower's east face) | x 22–24 |
| East of the side road | x 30–32 |

- A pavement stops where it meets the other road.
- The pavement north of the front road runs right up to the tower's front wall, so the lobby door opens straight onto it.

### 3.4 Lamp posts, trees and traffic lights

**Along the pavements**
- Lamp posts and trees alternate along the kerb edge of every pavement, about every 6 tiles, 0.3 tiles in from the road.
- None stands within 2 tiles of the crossroads.
- None stands in front of the lobby door, x 10–13 on the pavement north of the front road.

**At the crossroads**
- One traffic light stands at each corner, at (23.5, 16.5), (30.5, 16.5), (23.5, 23.5) and (30.5, 23.5).
- Each light shows its road's state from the timetable (§4.2).

**Elsewhere**
- Each grass block has a few clusters of trees at fixed spots.
- No tree stands within 2 tiles of a road or a pavement.

The street lamps are never lit; day and night are out of scope.

## 4. Cars

### 4.1 Lanes and spacing

- Cars drive at 3 tiles per second down the centre of their lane, always straight; none turn.
- Each lane is a loop 72 tiles long:
  - the 70 tiles across the ground;
  - a 2-tile hidden gap past the end, after which the car comes back in at the start.
- There are 3 cars per lane, 24 tiles (8 seconds) apart, so 12 cars in all.
- About 6 are inside the overview framing (§6) at any moment.

### 4.2 The crossroads timetable

The crossroads runs on an 8-second cycle: the front road has its turn for the first 4 seconds, then the side road for the next 4.

- **Timing.** A car is in the crossroads while any part of it overlaps x 24–30, y 17–23, about 2.7 seconds for a 2-tile car. Every car's start offset is chosen so that time falls wholly inside its own road's turn.
- **Spacing.** Cars in a lane are exactly one cycle apart, so every car in that lane reaches the crossroads at the same point in the cycle.
- **Result.** Cars from the two roads are never in the crossroads together, and no car ever slows or stops.
- **Lights.** Each road's lights are green for the first 3 seconds of its turn, amber for the last second, and red during the other road's turn.

### 4.3 Models and fading

- Each of the 12 car slots has its own model from the Car Kit (saloon, taxi, van, small truck and so on), fixed for good so cars never change model.
- Neighbouring slots in a lane use different models.
- A car fades in over its first 2 tiles on the ground and out over its last 2.
- It is fully visible everywhere else.

## 5. People

### 5.1 Routes

There are four routes, one round each street corner. Each is L-shaped and runs along the middle of the pavements:

| Route | From | Corner | To |
|---|---|---|---|
| Tower corner | West edge along y 16 | (23, 16) | North edge along x 23 |
| South-west | West edge along y 24 | (23, 24) | South edge along x 23 |
| North-east | North edge along x 31 | (31, 16) | East edge along y 16 |
| South-east | East edge along y 24 | (31, 24) | South edge along x 31 |

- The tower-corner route passes the lobby door.
- No route touches a road.

### 5.2 Walking

- **Pace.** People walk at 1 tile per second.
- **Numbers.** Each route carries 4 people, two each way, so 16 in all. About 10 are inside the overview framing at any moment.
- **Sides.** The two directions keep to opposite halves of the pavement, 0.4 tiles either side of its middle, so people never walk through each other.
- **Looping.** Each person walks their route from end to end, disappears past the far end for a hidden gap of 10 seconds, then comes back at the start.
- **Spacing.** People's start offsets are spread unevenly, so they don't move in step.
- **Fading.** People fade in and out over the first and last 2 tiles of their route.
- **Characters.** Each person has a fixed character from the office's Mini Characters set, mixed so neighbours on a route don't look alike. They play the walk animation the agents use.
- **Interaction.** People can't be clicked or hovered.

## 6. Camera and showing the street

- **Overview.** The building overview frames the tower plus the crossroads (x 0–30, y 0–23, up to the tower's height). This keeps both roads in view. The tower is a little smaller on screen than in spec 1.
- **Panning and zooming.** In the building view, panning and zooming are limited to the ground (§3.1).
- **Fading.** The street fades with the tower's other storeys: its opacity follows the same staging value (`others`) as the plot does today.
  - Entering a floor fades it out.
  - Leaving a floor fades it back in.
  - When it is fully faded it is not drawn and nothing on it updates.
- **Inside a floor.** Nothing changes from spec 1.
- **Reduce Motion.** With Reduce Motion on, the street is frozen at a fixed moment (time 2 s into the cycle), so it is still drawn but nothing moves.
- **Hidden tab.** When the tab is hidden the scene already stops drawing. Because the street runs off the clock, it picks up in the right place when the tab comes back.
- **Clicks.** Clicks and hover pass through the street. Clicking a storey of the tower works as in spec 1, even if a car or a tree is in front of it.
- **Shadows.**
  - The tower, cars, people, lamp posts, trees and lights cast shadows inside the shadow camera's area.
  - That area grows from the tower alone to the tower plus the crossroads.
  - Outside it, nothing casts shadows.

## 7. Code structure

| File | Kind | Responsibility |
|---|---|---|
| `office/useOfficeMoves.ts` | New | The move, turn, panel and Team-click state machine taken out of `OfficeMap.tsx`, with no change in behaviour. |
| `office/street.ts` | New, pure | The layout (§3) as constants: `GROUND`, the road, lane, pavement and crossroads rects. `streetProps()` gives where each lamp, tree and light stands. `lightAt(road, t)` gives a light's state. `carsAt(t)` and `peopleAt(t)` give, for each car and person: `{ model, x, y, heading, opacity }`. No three.js imports. |
| `office/art.ts` | Changed | Adds `STREET`: the car, road piece, lamp, tree and traffic light models. |
| `office/scene/Street.tsx` | New | Draws the street: the ground, roads, pavements and markings as a few merged meshes; lamps, trees and lights as one instanced mesh per model; a fixed pool of 12 cars and 16 people moved each frame from `carsAt` / `peopleAt`. People use the existing character loader and walk clip. |
| `office/scene/Tower.tsx` | Changed | The plain plot is removed. |
| `office/scene/Lights.tsx` | Changed | The shadow camera covers the tower plus the crossroads. |
| `office/camera.ts` | Changed | The overview frames the tower plus the crossroads; panning and zooming are limited to the ground. |
| `office/OfficeMap.tsx` | Changed | Uses `useOfficeMoves`; mounts `Street` next to `Tower` with the same staging. Adds the dev hook `__agentOfficeStreet()`: `{ opacity, cars, people, frozen }`, where `cars` and `people` count those currently shown. |

**Hook extraction.** `useOfficeMoves` is the first step and is reviewed on its own. The existing unit tests and all browser tests must pass unchanged, apart from imports.

## 8. Performance

- The target is still 60 fps on the owner's Mac (Apple M4), measured as in spec 1: headless Chromium (ANGLE Metal), 1440 × 900 @2×, 40 agents across 5 departments, 3 working.
- It is measured in three places:
  - the building view with the street, for 10 seconds;
  - inside the busiest floor (street hidden), for 10 seconds;
  - over 5 enter/leave cycles (report the worst frame).
- If the building view misses 60 fps:
  - first, limit shadows to the tower;
  - then halve the people.
  - Report each result.

## 9. Art

The three packs:

- **Kenney "Car Kit"** (kenney.nl/assets/car-kit, CC0 1.0): cars, taxis, vans and small trucks.
- **Kenney "City Kit (Roads)"** (kenney.nl/assets/city-kit-roads, CC0 1.0): road and pavement pieces, street lamps and traffic lights.
- **Kenney "Nature Kit"** (kenney.nl/assets/nature-kit, CC0 1.0): trees.

How they are used:

- **Downloading** the packs is a build step that needs the owner's yes first, with the file names and sizes.
- **Choosing models.** The models used are fixed in the plan after the packs are inspected.
- **What goes into the repo.** Only the model files used, their shared textures and each pack's licence file are committed, as glTF binary (`.glb`), under `web/public/assets/kenney/car-kit/`, `city-kit-roads/` and `nature-kit/`. Zips, previews and unused models are not. If a pack has no glTF files, the needed models are converted once with a script at download time, and only the converted files are committed.
- **Shapes instead of models.** Roads and pavements may be drawn as flat shapes in the pack's colours rather than tiles, if that is simpler. Lamps, lights, trees and cars use the models.
- **Credit.** The README's Kenney credit names the new packs.

## 10. Failure handling

- **A street model fails to load.**
  - That kind of item is left out: no cars, no trees, no lamps or no lights.
  - The ground, roads, pavements, the rest of the street and the tower still show.
  - This matches how a failed furniture model is handled.
- **WebGL is unavailable or the scene fails.** Spec 1's message and the Team list still work. The street changes nothing there.

## 11. Testing

### 11.1 Unit tests (`street.ts`)

These sample a full cycle, every 50 ms over at least 72 seconds:

- Cars from the two roads are never in the crossroads at the same time.
- A car's time in the crossroads always lies inside its road's turn.
- Every car stays on its lane's centre line, keeps a 24-tile gap to the car ahead and moves at a steady speed. No car ever stops.
- No person ever stands on a road rect.
- No lamp, tree or light stands on a road, and none stands in the lobby doorway (x 10–13, y 15–17).
- Every car and person is at full opacity whenever they are more than 2 tiles inside the ground. They fade only at the edges and are hidden in their gap.
- The lights match the timetable: green, amber and red at the right times for both roads.
- Car models and person characters are fixed for each slot over time.
- The overview framing contains the tower and the crossroads at every tower height from 1 to 12 storeys.

### 11.2 Browser tests

- The building view shows the street: `__agentOfficeStreet()` reports opacity 1 and at least one car and one person shown.
- Entering a floor fades the street to opacity 0 and leaving brings it back to 1. This checks the opacity during a move as well as after it.
- With Reduce Motion, two readings a second apart give the same car and person positions (`frozen: true`).
- With the street's model requests blocked, the tower still shows, a floor can be entered and left, and the Team list works.
- All existing browser tests still pass after the hook extraction and with the street.

### 11.3 Manual check

- The street looks right in the building view: cars pass through the crossroads without meeting, people walk the pavements, lamps and trees line the kerbs, and the lights change.
- Entering and leaving a floor fades the street smoothly with the tower.
- The frame-rate check (§8) passes.

## 12. Out of scope

- Day and night, and lit street lamps.
- Cars turning, queuing or stopping; people crossing roads.
- Sounds.
- Clicking or hovering on cars, people or street furniture.
- The street reacting to the office (more traffic when agents are busy, and so on).
- Streets behind the tower, and other buildings.
- The interior fit-out (spec 3).

## 13. Delivery

One branch, `feature/office-street`, off `develop`, with one PR into `develop` for the owner's approval. Suggested order:

1. Extract `useOfficeMoves` (no change in behaviour).
2. Download the packs (needs the owner's yes), inspect them and commit the models used.
3. `street.ts` with its unit tests.
4. `scene/Street.tsx`, the plot's removal and the shadow area.
5. Camera framing and limits, wiring into `OfficeMap.tsx`, the dev hook and the fade.
6. Browser tests.
7. Performance check and README.
