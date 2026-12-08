# Agent Office: Office Look Design

**Status:** proposed. Spec 3 of 4 for the office building.
**Builds on:** [Office building design](2026-12-06-office-building-design.md) (spec 1) and [Office street design](2026-12-07-office-street-design.md) (spec 2).
**Followed by:** spec 4, the interior themes (floor mats, table designs, plants, floor patterns, per-department fit-outs).

## 1. Purpose

The owner supplied a reference render: the tower at dusk, with glass fronts showing lit offices, glowing department bands, a detailed roof, and a rounded street base with a glowing edge. It also showed a restyled interface. This spec makes the live office look like that.

The look is built from 3D models made by Blender scripts kept in the repo, and is lit and made to glow in the browser. The office stays live and interactive: the tower still grows as agents are hired, and traffic, agents and status all keep working. The live scene aims to come close to the reference render. It cannot match a still render pixel for pixel.

The look changes how things appear, not what they do. Behaviour, layout, wording and button names stay the same.

### 1.1 What this changes in earlier specs

| Earlier section | Change |
|---|---|
| Spec 1 §5.1, the tower | Each storey is a glass module with rounded corners and a glowing band. The lobby and roof get their own modules (§3). |
| Spec 1 §5.2, status windows | Windows show lit offices; status dims or tints them and pulses the band (§5). |
| Spec 1 §7, floor view | Floors are lit for evening: backdrop, edge glow, light pools and glowing screens (§6). |
| Spec 2 §3, the street | The ground becomes a rounded base with a glowing edge. Crossings, benches, bollards, flower beds, hedges and rocks are added, and the lamps are replaced (§4). |
| Spec 2 §12, out of scope | Lit street lamps are now in scope. Day and night are still out (the scene is always dusk). |
| Every panel | One shared visual style and icons (§7). |

## 2. Key decisions

| Decision | Choice |
|---|---|
| Time of day | Always dusk, in both the building view and the floor view. |
| How Blender is used | Python scripts in `art/blender/`, run headless by one command. They write `.glb` models and window pictures, which are committed. Nobody needs Blender to run, test or develop the app. |
| Tower | Built live from modules: one lobby module, then a storey module per floor, then a roof module. It still grows and shrinks with hiring. |
| Windows | Pictures of lit offices behind tinted glass. A floor's status dims or tints its windows and pulses its band. |
| Glow | A bloom effect on bright (emissive) parts only. It switches itself off for the session if the frame rate stays low. |
| Interface | The whole app takes one shared style, with Lucide icons. Layout, wording, behaviour and accessible names do not change. |
| Failure | Each new kind of asset falls back to today's look if it fails to load. |

## 3. The tower

All sizes are in tiles, the world units. Sizes the app and the Blender scripts share live in `art/blender/dimensions.json` (§8.2).

### 3.1 Storey module

- **Size.** 22 × 3 × 15 (FLOOR_W × STOREY_H × FLOOR_D). The origin is at the north-west corner at floor level, so it stands exactly where today's storey block stands.
- **Corners.** The four vertical edges are rounded with a 0.6 radius.
- **Band.** A slab edge 0.4 high (BAND_H) runs round the base of the storey and stands 0.05 proud of the walls. Its material is named `band`; the app colours it with the floor's department colour and makes it emissive.
- **Glass bays.**
  - Every face has bays: 7 along the south and north faces and 5 along the east and west faces, centred in each 3-tile segment like today's windows.
  - Each bay is 2.6 wide and 2.0 tall, with its sill 0.55 above the floor, a thin frame (material `frame`) and a pane (material `glass`, dark blue tint, 35% opacity).
  - Behind each south and east bay, 0.35 in from the glass, is a flat office picture (material `interior`, §5.1). The north and west faces are never seen from the fixed building-view angle, so their bays have glass only.
- **Wall.** Material `wall`, a light lavender grey close to the reference.

### 3.2 Lobby module

The lobby module is a storey module with these changes:

- **Entrance.** The south face has double glass doors 3 wide across x 10–13, the existing entrance, full bay height. Their picture is a lit reception (§5.1).
- **Canopy.** A canopy 3.6 wide sticks out 1.2 over the pavement at height 2.6, with a warm strip light underneath (material `glow_warm`).
- **Wall lights.** One warm wall light on each side of the doors (`glow_warm`).
- **Planters.** Two shrub planters, each 1 × 0.6, stand against the front wall either side of the doors (x 8.6–9.6 and x 13.4–14.4, y 15.0–15.6). They are clear of the doorway (x 10–13) and of the walkers' route line along y 16 (§4.3 checks this).

### 3.3 Roof module

- **Rim.** A rim round the roof edge with warm strip lights along its inner top edge (`glow_warm`).
- **Skylight.** A glass pyramid skylight about 5 × 3, glowing warm from inside (`glow_warm`).
- **Plant.** Three air-conditioning units with dark fan grilles, two vent pipes, and two planter boxes with shrubs.
- **Height.** The roof module's total height is `ROOF_MODULE_H`, from the dimensions file (about 1.5). `towerHeight(count)` becomes `count × STOREY_H + ROOF_MODULE_H`, so framing and the top storey's hit box include the roof plant.

### 3.4 Floor signs

The signs stay where they are (spec 1) and keep their behaviour. They are restyled to match the reference:

- a dark pill (`#151530` at 85%);
- a 2 px border in the department colour, with a soft outer glow in the same colour;
- white semibold text.

Hovering a sign brightens its border and glow along with the storey's band.

## 4. The street and the base

Traffic, walkers, routes, timings, trees and traffic lights are unchanged from spec 2.

### 4.1 The base

- **Shape.** The ground (`GROUND`: x −24 to 46, y −24 to 46) becomes the top of a rounded slab, with a corner radius of 3.
- **Sides.** The slab is 1.2 deep, with dark sides (`#1d1b33`).
- **Edge glow.** A glowing violet strip (`#8b5cf6`, material `glow_edge`) runs round its top edge.
- **What's on top.** Roads, pavements and grass are drawn on top as today. The roads stop at the slab's edge, where cars already fade in and out (spec 2 §4.3).
- **Beyond the base.** Nothing is drawn beyond the base. The page background shows through (§4.4).

### 4.2 New street props

These are all Blender models. Their positions are fixed in `street.ts`, and the exact coordinates are pinned in the plan.

| Prop | Count | Where |
|---|---|---|
| Zebra crossing | 4 | One on each arm of the crossroads, painted flat on the road just outside the crossroads |
| Bench | 6 | On grass, beside pavements, facing the road |
| Bollard (with a small warm light) | about 16 | Along the kerb by the lobby and at the four corners of the crossroads |
| Flower bed (round or long, with pink and purple flowers) | 6 | On grass |
| Hedge | 4 lines | On grass, along pavement edges |
| Rock | 6 | On grass, in small groups |
| Curved street lamp (warm emissive head) | same as today | Replaces today's square lamp at the same spots |

### 4.3 Placement rules

These extend spec 2's rules:

- No prop stands on a road.
- Nothing stands in the lobby doorway (x 10–13, y 15–17).
- Benches, flower beds, hedges and rocks are 2 or more tiles from every road and pavement, as trees are.
- Bollards and lamps stand on the kerb edge of a pavement, never on a walker's route line.

### 4.4 Light and glow

- **Background.** A deep navy-purple (`#12122a`) with a soft violet radial glow behind the tower. It is drawn by the page behind a transparent canvas.
- **Moon light.** The sun becomes a cool moon light (`#c7d2fe`). It keeps today's direction, shadows and shadow area.
- **Fill light.** A warm, low fill light (hemisphere: warm ground, cool sky) replaces the bright ambient light.
- **Glow materials.** Glowing parts are emissive and skip tone mapping, so the bloom effect picks them up. These are the bands, `glow_warm`, `glow_edge`, the window pictures, lamp heads, bollard lights and skylight.
- **Bloom** (§9.2) applies in both views.

The exact light values are tuned in the build against the reference and recorded in the plan.

## 5. Windows and status

### 5.1 Window pictures

- **The pictures.** A Blender script renders six small pictures, 512 × 384 each:
  - four lit offices (`office-a` to `office-d`), each with a desk, chair, glowing monitor, plant and a ceiling light pool, in different arrangements;
  - two lit receptions (`reception-a`, `reception-b`).
- **What they're built from.** The script uses the Kenney Furniture Kit models already in the repo (CC0).
- **Which picture a bay gets.** The pure function `bayPicture(storey, face, index)` gives a fixed variant, so that two side-by-side bays never match.
  - The lobby's bays use the reception pictures, except the door bay.
  - Department storeys use the office pictures.
- **Depth.** The picture sits 0.35 behind the glass, so it shifts a little as the camera pans. This reads as depth.

### 5.2 Status

A floor's window state is worked out exactly as in spec 1 §5.2: the highest of alert, waiting, working and idle across its agents. The lobby is always `working`.

| State | Window pictures | Band |
|---|---|---|
| Idle | Brightness 0.35 | Emissive 1.0 |
| Working | Brightness 1.0 | Emissive 1.0 |
| Waiting | Brightness 1.0, 45% amber wash (`#f59e0b`) | Pulses amber, emissive 1.0 to 2.2 over 2 s |
| Alert | Brightness 1.0, 45% red wash (`#ef4444`) | Pulses red, emissive 1.0 to 2.2 over 2 s |

- **Fade.** Changes between states fade over 300 ms, as today.
- **Reduce Motion.** With Reduce Motion on, a pulsing band holds steady at emissive 1.6.
- **Hover.** Hovering a storey raises its band's emissive by 50%. This replaces today's lighten-on-hover.
- **Pure functions.** `windowLook(state)` and `bandGlow(state, t, reducedMotion)` in `tower.ts` give these values.

## 6. The floor view

Inside a floor, the room's layout, furniture and agents are unchanged until spec 4. The mood changes:

- **Backdrop.** The same dark navy-purple background with a violet glow behind the room.
- **Edge glow.** A thin strip in the department colour runs round the outer base of the floor's walls (`glow_edge`, tinted).
- **Light pools.** Soft warm pools are painted under each desk and at the centre of the break corner. Each is a 2.5-tile radial gradient drawn as a flat additive decal, not a real light.
- **Screens.** Desk screens are emissive, so they glow.
- **Agents.** Agents keep a soft warm self-light (emissive at 15% of their base colour), so they stay readable against the darker room.
- **Room light.** The room's own lighting drops by no more than 25% from today's.

## 7. The interface

### 7.1 Shared style

The style is defined once, as Tailwind theme variables in `web/src/styles.css`:

| Token | Value | Use |
|---|---|---|
| `night` | `#0e0e1f` to `#17163a` gradient | Page background |
| `surface` | white at 6%, 12 px backdrop blur | Panels and cards |
| `line` | white at 10% | Panel and card borders |
| `accent` | `#8b5cf6` (`#7c3aed` when pressed) | The current view, primary buttons, selection, focus rings |
| `money` | `#4ade80` on `#14532d` at 60% | The cost pill |
| `warn`, `danger` | Today's amber and red | Status, unchanged in meaning |
| radius | 12 px for panels, full for pills | |

- **Font.** Text stays in the system font, with semibold for labels.
- **Contrast.** Every pair of text and background colours meets WCAG AA (4.5:1, or 3:1 for large text).

### 7.2 Top bar

Each control is a rounded pill with a Lucide icon (`lucide-react`, ISC licence):

| Control | Icon |
|---|---|
| Overview | grid |
| Project picker | layers |
| Working count | people |
| Approvals | flag |
| Projects | folder |
| Hire | person with a plus |
| Settings | gear |

- **Current view.** The current view is filled violet with a soft glow.
- **Cost pill.** The cost pill uses `money`.
- **Accessibility.** Icons are `aria-hidden`, so each control's accessible name is exactly what it is today.

### 7.3 Team panel and everything else

- **Team panel.** Each agent is a rounded glass card: emoji in a circle, name, and status on the right. The selected agent's card has a violet border.
- **Everything else** takes the same style. That covers the floor bar (Building, rotate, up and down, now with icons), the hiring screen, settings, projects and the setup screen, the agent panel and its tabs, approval cards and list, the folder browser, and the reconnecting banner.
- **What doesn't change.** Layout, wording, behaviour, keyboard use and accessible names all stay the same.

## 8. Blender pipeline

### 8.1 Scripts and output

| File | Makes |
|---|---|
| `art/blender/common.py` | Shared helpers: reset the scene, named materials (§3), bevels, and glTF export (Y-up, materials kept, modifiers applied). |
| `art/blender/tower.py` | `storey.glb`, `lobby.glb`, `roof.glb` |
| `art/blender/base.py` | `base.glb` |
| `art/blender/props.py` | `bench.glb`, `bollard.glb`, `flower-bed-round.glb`, `flower-bed-long.glb`, `hedge.glb`, `rock-a.glb`, `rock-b.glb`, `lamp.glb`, `crossing.glb` |
| `art/blender/windows.py` | `office-a.png` to `office-d.png`, `reception-a.png`, `reception-b.png`, rendered with EEVEE |
| `art/blender/build.sh` | Runs each script with `blender -b --factory-startup --python …`. It finds Blender from `$BLENDER`, else the standard macOS application path, and fails with a clear message if Blender is missing. |

- **Command.** `pnpm art` runs `build.sh`.
- **Output.** Everything goes to `web/public/assets/office-look/`, and the output is committed.
- **Blender version.** 5.3, recorded in `art/blender/README.md` along with how to re-run the scripts.
- **Tests.** No test or app build runs Blender.

### 8.2 Shared dimensions

`art/blender/dimensions.json` holds:

- the storey size;
- the band height;
- the corner radius;
- the bay size, sill and layout;
- the picture setback;
- `ROOF_MODULE_H`;
- the base rect, corner radius and depth.

The scripts read it. A unit test checks it against `tower.ts` and `street.ts`, so the models and the app can't drift apart.

### 8.3 Size and licences

- **Size.** `web/public/assets/office-look/` stays at 3 MB or less in total. A unit test checks this.
- **Licences.**
  - The Blender-made models and pictures are original work under the repo's own licence.
  - The pictures include Kenney Furniture Kit models (CC0), which are already credited.
  - The README names the new art and how it is made.

## 9. Code

### 9.1 Code structure

| File | Kind | Responsibility |
|---|---|---|
| `office/art.ts` | Changed | Adds `LOOK`: the office-look asset paths, and `LOOK_PARTS`: the part names the app relies on (`band`, `glass`, `frame`, `interior`, `wall`, `glow_warm`, `glow_edge`). |
| `office/tower.ts` | Changed | `ROOF_MODULE_H` and the new `towerHeight`. `bayPicture`, `windowLook` and `bandGlow` (§5). |
| `office/street.ts` | Changed | Positions of the new props and the lamp swap (§4.2). |
| `office/bloom.ts` | New, pure | `bloomGovernor`: the frame-rate off-switch (§9.2). |
| `office/scene/Tower.tsx` | Changed | Builds the tower from the lobby, storey and roof modules. Colours each band, drives window brightness, wash and band glow, and handles hover. Falls back to today's blocks. |
| `office/scene/Street.tsx` | Changed | Draws the base, the new props (instanced per model) and the new lamps. Falls back to today's flat ground and square lamps. |
| `office/scene/Lights.tsx` | Changed | Dusk lights (§4.4). |
| `office/scene/Floor.tsx` | Changed | The edge glow, light pools and emissive screens (§6). |
| `office/scene/Effects.tsx` | New | Bloom through `@react-three/postprocessing`, governed by `bloomGovernor`. |
| `office/OfficeMap.tsx` | Changed | A transparent canvas, mounts `Effects`, and adds the dev hook `__agentOfficeLook()`: `{ loaded, fallback, bloom, storeys }`. |
| `office/Labels.tsx`, `office/FloorBar.tsx`, `panels/*.tsx`, `App.tsx`, `styles.css` | Changed | The interface style and icons (§7). |

New dependencies: `@react-three/postprocessing` (and its `postprocessing` peer) and `lucide-react`.

### 9.2 Bloom off-switch

- **Settings.** Bloom uses a luminance threshold of 0.9, intensity 0.8, and mipmap blur at half resolution.
- **Measuring.** `bloomGovernor` averages the frame rate over 2-second windows. Windows during a camera glide, and while the tab is hidden, are not counted.
- **Switching off.** Two counted windows in a row under 50 fps switch bloom off for the rest of the session. It never turns back on by itself.
- **What stays.** Everything still shows without bloom; the glowing parts are just bright without a halo.

## 10. Performance

- **Target.** The target is still 60 fps on the owner's Mac (Apple M4).
- **How it's measured.** As in spec 2 §8:
  - headless Chromium (ANGLE Metal), 1440 × 900 @2×, 40 agents across 5 departments, 3 working;
  - in the building view for 10 seconds, on the busiest floor for 10 seconds, and over 5 enter/leave cycles (worst frame).
- **If the building view misses 60 fps,** apply these in order and report each result:
  1. Bloom at quarter resolution.
  2. Shadows from the tower only.
  3. Bollards halved.
- **Draw calls.** Storey modules share their geometry, and props are instanced per model, so draw calls stay roughly flat as the tower grows.

## 11. Failure handling

Each kind of asset falls back on its own:

| If this fails to load | It falls back to |
|---|---|
| Tower modules | Today's block storeys, plain windows and roof |
| Base or a prop model | Today's flat ground, or that prop left out, as spec 2 does for a failed model |
| Window pictures | Today's flat emissive windows, with status colours |
| Bloom (no postprocessing support) | No bloom |

- **What still works.** The office still works through any of these: floors, signs, the Team list and status.
- **Without WebGL.** Spec 1's message and the Team list still work.

## 12. Testing

### 12.1 Unit tests

- `dimensions.json` matches `tower.ts` and `street.ts` (storey size, band, roof height, base rect).
- `bayPicture`:
  - is fixed for a given storey, face and bay;
  - never gives the same picture to two bays side by side;
  - gives reception pictures only on the lobby.
- `windowLook` and `bandGlow` give §5.2's values for each state. Under Reduce Motion, the band glow is steady at 1.6.
- `towerHeight` includes `ROOF_MODULE_H`, and the overview still frames the tower and crossroads for 1 to 12 storeys.
- The new props follow §4.3. No prop is on a road or in the doorway, and none is on a walker's route.
- `bloomGovernor` switches off after two low windows in a row, ignores glide and hidden windows, and never turns back on.
- Every text and background token pair in `styles.css` meets WCAG AA.
- `web/public/assets/office-look/` is 3 MB or less, and every file the app refers to exists.

### 12.2 Browser tests

- The building view loads the look: `__agentOfficeLook()` reports `loaded: true`, `fallback: false`, and `storeys` equal to the floor count.
- Status still shows. A waiting floor's windows and band change, and existing status tests are adapted to read the new look.
- With Reduce Motion on, two readings of a waiting band a second apart are equal.
- With the office-look requests blocked:
  - `fallback: true`;
  - the tower still shows;
  - a floor can be entered and left;
  - the Team list works.
- The top bar's controls keep their accessible names.
- All 55 existing browser tests still pass.

### 12.3 Manual check

- The building view looks close to the reference render: glass offices, glowing bands, roof plant, rounded glowing base, crossings, benches, flower beds and warm lamps.
- Hovering and status pulses read clearly.
- The floor view is moody but agents are easy to see.
- Every screen of the interface matches the new style.
- The frame-rate check (§10) passes.

## 13. Out of scope

- Interior themes, desk arrangements, rugs, floor patterns and new furniture (spec 4).
- A daytime look, day and night cycles, and weather.
- Changes to traffic, walkers or agent behaviour.
- Other buildings, and streets behind the tower.
- Sound.
- New interface features, or changes to layout or wording.

## 14. Delivery

One branch, `feature/office-look`, off `develop`, with one PR into `develop` for the owner's approval. Suggested order:

1. The interface style and icons (no 3D changes), with the contrast test.
2. The Blender pipeline, `dimensions.json` and the tower modules, with the dimensions test.
3. `Tower.tsx` on the modules, window pictures and status (`bayPicture`, `windowLook`, `bandGlow`), with fallback.
4. The base and the new street props, with the placement tests.
5. Dusk lights, the floor-view mood and bloom with its governor.
6. The dev hook and browser tests.
7. Performance check, README and the manual check against the reference.
