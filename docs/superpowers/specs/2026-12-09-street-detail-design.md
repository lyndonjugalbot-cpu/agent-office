# Agent Office: Realistic Trees and Cars Design

**Status:** proposed. An addition to the street, made after spec 3 and before spec 4.
**Builds on:** [Office street design](2026-12-07-office-street-design.md) (spec 2) and [Office look design](2026-12-08-office-look-design.md) (spec 3).
**Followed by:** spec 4, the interior themes.

## 1. Purpose

The owner wants more trees, more detailed trees, and modern, detailed cars. Today the street has 44 simple Kenney trees in three kinds and 7 blocky Kenney cars.

This spec replaces them with realistic trees and cars, made by Blender scripts kept in the repo like the rest of the look:

- **Trees.** About 100 trees in groves and avenues, at true-to-life height. They sway gently in a breeze.
- **Cars.** Six modern cars with glossy paint, glass and trim, glowing headlights and tail lights, and wheels that turn.

Traffic routes and timings, walkers, the tower and the other props do not change.

### 1.1 What this changes in earlier specs

| Earlier section | Change |
|---|---|
| Spec 2 §3.4, trees | Trees no longer alternate with lamps. 44 trees in three Kenney kinds become about 100 Blender trees in five species: an avenue tree every 6 tiles between the lamps, and larger groves on the grass (§3). |
| Spec 2 §4.3, car models | 7 Kenney models, all 2 long, become six Blender models at true-to-life lengths, 2.2 to 2.9 (§4). Lanes, speed, gaps, light timings and fading are unchanged. |
| Spec 3 §4, "trees are unchanged" | The trees change, and they now sway (§3). The base, props and lamps don't change. |
| Spec 3 §8.1, Blender pipeline | Two new scripts, `trees.py` and `cars.py`, and Draco-compressed output (§5). |
| Spec 3 §8.3, size | The asset folder may grow to 6 MB, up from 3 MB (§5.4). |

## 2. Key decisions

| Decision | Choice |
|---|---|
| Detail | Realistic: real proportions, bark and leaf textures, and glossy car paint with reflections. |
| Tree size | True to life. Avenue trees are about 5 tall and grove trees 4.5 to 7; a storey is 3 and a person 0.9. The owner accepts that avenue trees in front of the tower hide parts of the lobby and first floor in the building view. |
| More trees | Groves on the four grass blocks, plus an avenue of street trees along every pavement. About 100 in total. |
| Cars | A modern city mix: electric hatchback, saloon, taxi, SUV, pickup and delivery van. |
| Movement | Wheels turn, lights glow, and trees sway. Everything stands still under Reduce Motion. |
| How they're made | Scripted in Blender (`pnpm art`), with textures baked in Blender. Nothing is downloaded. |
| Failure | Trees and cars each fall back to today's Kenney models if their files fail to load. |

## 3. Trees

All sizes are in tiles, the world units. Today's Kenney trees are drawn 2.0 to 2.8 tall.

### 3.1 Species

Five species, each in two variants (a and b) grown from different seeds, make 10 models.

| Species | Where | Height | Crown | Look |
|---|---|---|---|---|
| Plane tree | Avenues | 5 | About 3 wide, starting 2.4 up | Mottled grey-green bark and broad leaves, with a clear trunk below the crown |
| Oak | Groves | 5–6 | 5–6 wide, low and spreading | Dark furrowed bark and dense dark-green leaves |
| Birch | Groves | 5–6 | 2.5–3 wide, airy | White bark with dark marks and small light-green leaves on drooping twigs |
| Pine | Groves | 6–7 | 2.5–3.5 wide, in tiers | Red-brown bark and needle tufts on near-level branch whorls |
| Maple | Groves | 4.5–5 | About 4 wide, round | Grey bark and a dense, round crown |

- **Variation.** Each placed tree also gets a turn (yaw) and a size within ±10% of its model, both from a fixed seed.
- **The plane tree's crown** starts above people (0.9) and lamp heads, so walkers pass under it. It is at most 3.2 wide so that it clears the tower front (§3.3).

### 3.2 How a tree is grown

`art/blender/trees.py` grows each tree from its species settings and seed:

- **Wood.**
  - A tapered trunk with a slight lean and a root flare.
  - Then limbs, branches and twigs in three levels, each a tapered tube that uses fewer sides as it thins.
  - The pine is one straight trunk with whorls of near-level branches.
- **Bark.** A 512 × 512 bark atlas with one tile per species. It is baked in Blender from procedural shader nodes.
- **Leaves.**
  - Leaf cards are small quads, 0.3 to 0.6 across. They sit at the twig ends and along the outer branches, facing outwards with random tilts.
  - They use a 1024 × 1024 leaf atlas, baked in Blender, with one leaf-cluster tile per species; the pine's tile is a needle tuft.
  - The cards are alpha-masked and two-sided.
- **Colour.**
  - Each card varies a little in lightness and hue, stored as a vertex colour.
  - Cards on the inner and lower side of the crown are slightly darker.
- **Budget.** At most 8,000 triangles per model: up to 2,500 for the wood and up to 5,500 for the leaves.
- **Materials.** `bark` and `leaves`. The app finds the parts by these names.
- **Origin.** The centre of the trunk's base, at ground level.

### 3.3 Placement

The pure function `treeSpots()` in `street.ts` gives every tree's species, variant, position, yaw and scale. The plan pins the exact coordinates.

- **Avenues.**
  - Plane trees stand on the same kerb lines as today's street trees, 0.3 in from the road.
  - There is one every 6 tiles, set 3 tiles from the lamp spots, so each lamp stands halfway between two trees. The lamps don't move.
  - Today's rule that keeps the lobby doorway clear (x 9–14 on the front pavement) stays.
  - About 30 avenue trees.
- **Groves.**
  - Oaks, birches, pines and maples stand in mixed groves on the four grass blocks: about 70 trees.
  - They replace today's 27 hand-placed trees.
  - Crowns may overlap, as in a real grove.
- **Rules.** These extend spec 2's and spec 3's placement rules:
  - Grove trunks are 2 or more tiles from every road and pavement, as today.
  - No trunk is in the tower. No crown reaches into the tower: the front kerb line is 1.7 from the tower's front.
  - Trunks are 1.5 or more from benches, flower beds, hedges and rocks.
  - No avenue tree stands within 2 tiles of the crossroads, as today.
  - Trunks are 0.8 or more from lamps, bollards and traffic lights. An avenue spot that clashes moves along the kerb by up to 1.5 tiles, or is dropped.
  - Grove trunks are 2.5 or more from the base's edge, so crowns don't hang over it.
  - A crown may overhang a road, but only above 2.4. The tallest car is 1.3.
- **Total.** About 100 trees, up from 44.
- **What gets hidden.** Avenue trees in front of the tower hide parts of the lobby and first floor in the building view, which the owner accepts. Floor clicks still work, because a storey is picked by `hitStorey` maths on the canvas's pointer events, not by scene raycasts. The floor signs are HTML and draw above the scene.

### 3.4 Swaying

- **Sway data.** Each model stores a sway weight in a second UV set, so Draco keeps it (§5.3):
  - **u** is the sway weight. It is 0 at the base of the trunk and rises to 1 at the twig tips.
  - **v** is a flutter phase per leaf card, from 0 to 1. It is 0 on the wood.
- **The breeze.** A small patch to the tree materials' vertex shader moves each vertex along a fixed breeze direction. The movement is the sway weight squared times a slow wave made of two sine waves. Leaf cards add a faster, smaller flutter on top.
- **Out of step.** Each tree's phase comes from its position, so neighbours don't sway in step.
- **Amplitude.** At most 0.12 tiles at the top of a crown. The exact values are tuned in the build and recorded in the plan.
- **Clock.** The breeze runs on the street clock (`streetTime`). Under Reduce Motion that clock is frozen, so the trees stand still.
- **Shadows.** A matching depth material applies the same sway and leaf mask, so leaf-shaped shadows sway with the trees.

### 3.5 Drawing

- **Instancing.** Each model is drawn as two instanced meshes, wood and leaves. 10 models make 20 draw calls, plus the shadow pass.
- **Shadows.** Trees cast and receive shadows.
- **Floor view.** As today, the street and its trees are hidden in the floor view.

## 4. Cars

### 4.1 The lineup

| Model | Length | Height | Width | Details |
|---|---|---|---|---|
| Electric hatchback | 2.2 | 0.8 | 0.95 | Closed grille, full-width light bars front and back, flush door handles, aero wheels |
| Saloon | 2.5 | 0.75 | 0.95 | Grille, chrome window line, boot |
| Taxi | 2.5 | 0.75, plus the roof sign | 0.95 | The saloon's body with a lit roof sign; always yellow |
| SUV | 2.5 | 0.9 | 1.0 | Taller body, roof rails, black wheel arches |
| Pickup | 2.8 | 0.95 | 1.0 | Crew cab, open load bed, black trim |
| Delivery van | 2.9 | 1.3 | 1.05 | Tall panel van with a cargo box and sliding-door line; always white |

- **Scale.** The lengths match a person 0.9 tall. Today every car is 2 long (`CAR_LEN`), which `CAR_LENGTHS` (one per model) replaces.
- **Which model drives where.** Each car slot keeps a fixed model, `slot % 6`, so each model is on the road twice.

### 4.2 Detail and materials

`art/blender/cars.py` models each car:

- **Body.** A smooth, subdivided body with bevelled panel creases.
- **Glass.**
  - Dark tinted glass. It is opaque, because no interior is modelled.
  - It is glossy, so it reflects the dusk sky (§4.4).
- **Trim.**
  - Black plastic and chrome: grille, mirrors, door handles, bumpers and window lines.
  - Number plates are plain light rectangles with no characters.
- **Wheels.**
  - Tyres with sidewalls and alloy rims: five spokes, or aero discs on the electric hatchback.
  - Each axle's pair of wheels is one object, `axle_front` or `axle_rear`, with its origin on the axle line, so turning a wheel pair is a single rotation.
- **Budget.** At most 20,000 triangles per car, wheels included.
- **Materials.** These names are fixed; the app finds the parts by them:
  - `paint`;
  - `glass`;
  - `trim`: black and chrome, told apart by a small metal/roughness texture;
  - `lights`: headlights, tail lights and the taxi sign, told apart by an emissive texture;
  - `wheel`: tyre and rim, told apart the same way.

### 4.3 Paint

| Colour | Value |
|---|---|
| White | `#f2f2ef` |
| Black | `#121316` |
| Silver | `#a7abb0` |
| Graphite | `#4a4e54` |
| Deep blue | `#1f3a68` |
| Red | `#9e1b22` |
| Dark green | `#1f4a3a` |
| Champagne | `#b9a37e` |
| Taxi yellow | `#f2b705` (taxi only) |

- **Who gets which colour.** The pure function `carPaint(slot)` in `street.ts` gives each car slot its colour:
  - the taxi is always taxi yellow and the van always white;
  - the three cars in a lane all differ;
  - the two cars of the same model differ.
- **Finish.** Glossy clear-coat paint. The models use Blender's coat setting, which exports as `KHR_materials_clearcoat`. The starting values are clear coat 1, clear-coat roughness 0.08, metalness 0.5 and roughness 0.35. They are tuned in the build.

### 4.4 Lights and reflections

- **Headlights.** Warm white (`#fff1d6`), emissive and not tone mapped, so bloom picks them up.
- **Tail lights.** Red (`#ff2a2a`), set up the same way.
- **The taxi's roof sign.** A warm yellow glow.
- **Headlight pool.**
  - Each car carries a soft pool of light on the road just ahead of its bumper: an ellipse 1.6 long and 1.2 wide.
  - It is a flat additive decal drawn in code inside the car's group, like the floor view's light pools, so it fades with its car.
  - It is warm white at about 25%, under the bloom threshold.
- **Dusk reflections.**
  - A small environment map is built once in code (`office/scene/carEnv.ts`):
    - a dark navy sky (`#12122a`) with a violet glow (`#8b5cf6`);
    - a warm horizon band (`#ff9e6b`);
    - dark ground (`#1d1b33`).
  - It is prefiltered with three's PMREM.
  - It is set as the environment map on the cars' `paint`, `glass`, `trim` and `wheel` materials only. The scene's environment stays unset, so nothing else in the look changes.

### 4.5 Movement

- **Unchanged.** Lanes, speed, gaps, light timings and the fade at the road ends stay as in spec 2.
- **Distance driven.** `carsAt(t)` adds `travelled` to each car: the distance it has driven along its lane.
- **Wheels.** The pure `wheelTurn(travelled, radius)` gives the wheel angle (distance over radius). The wheel radius comes from `dimensions.json`. Under Reduce Motion the street clock is frozen, so the wheels stay still.
- **The crossroads.**
  - Timing is set by each car's centre, so it doesn't change.
  - A 2.9 car's body stays in the crossroads about 0.15 s longer at each end than a 2-long car's. That is still inside its road's turn, so no lane offsets change.
  - The crossroads tests use each model's real length.

### 4.6 Drawing

- **Own copies.** Each car stays its own copy, as today, with its own materials, so it fades on its own and takes its own paint.
- **Draw calls.** About 7 per car: `paint`, `glass`, `trim`, `lights`, two axles and the pool. 12 cars make about 84, plus the shadow pass. The pool casts no shadow.
- **Shadows.** Cars cast shadows, as today.

## 5. Blender pipeline

### 5.1 Scripts and output

| File | Makes |
|---|---|
| `art/blender/trees.py` | `tree-plane-a.glb`, `tree-plane-b.glb`, `tree-oak-a.glb`, `tree-oak-b.glb`, `tree-birch-a.glb`, `tree-birch-b.glb`, `tree-pine-a.glb`, `tree-pine-b.glb`, `tree-maple-a.glb`, `tree-maple-b.glb` |
| `art/blender/cars.py` | `car-hatchback.glb`, `car-saloon.glb`, `car-taxi.glb`, `car-suv.glb`, `car-pickup.glb`, `car-van.glb` |
| `art/blender/common.py` | Gains a seeded random helper, a texture-baking helper, Draco export, and an export that keeps named parts as separate objects. Today's `export` joins everything into one object, and the axles must stay separate. |
| `art/blender/build.sh` | Also runs `trees.py` and `cars.py`. |

- **Output folder.** As spec 3: `web/public/assets/office-look/`, committed.
- **Blender in tests.** No test or app build runs Blender.

### 5.2 Textures

- **Atlases.** The bark and leaf atlases (§3.2) and the car parts' small textures (§4.2) are baked in Blender and embedded in the models.
- **Format.** WebP. Blender 5.3's glTF exporter offers `WEBP` as an image format, and three's loader reads it.

### 5.3 Compression

- **Draco.** Every tree and car model is exported with Draco mesh compression (`export_draco_mesh_compression_enable`, level 6). This was checked: Blender 5.3 has the option, and a test export worked.
- **What compression keeps.** The sway data and the per-card colour are standard attributes: a second UV set and a vertex colour. Draco keeps both. The build checks that they survive export.
- **The decoder.**
  - The app loads models with drei's `useGLTF`, whose default decoder path is a Google CDN. The app sets its own path once, at `/draco/`.
  - That path serves three's own decoder files from `three/examples/jsm/libs/draco/gltf/`, which are MIT licensed. A small Vite plugin serves them in dev and copies them into the build, so they always match the installed three and are never committed.
  - Nothing is fetched from the internet.
- **Today's models** are not compressed and load as before.

### 5.4 Size and shared dimensions

- **Size.**
  - `web/public/assets/office-look/` may grow to 6 MB, up from 3 MB. The asset test changes to match.
  - Expected: about 1 MB of trees, 1.2 MB of cars and 1 MB of textures, on top of today's 1 MB.
- **Shared dimensions.** `art/blender/dimensions.json` gains:
  - `trees`: each species' height, crown width and crown base;
  - `cars`: each model's length, height and width, the wheel radius and the axle positions.
  - The scripts read these values, and a unit test checks them against `street.ts`.
- **Licences.** The new models and textures are original work under the repo's own licence. The README's credit line covers them.

## 6. Code

| File | Kind | Responsibility |
|---|---|---|
| `office/art.ts` | Changed | Adds the tree and car paths to `LOOK`. `LOOK_PARTS` gains `bark`, `leaves`, `paint`, `glass`, `trim`, `lights`, `wheel`, `axle_front` and `axle_rear`. |
| `office/street.ts` | Changed | `treeSpots()`, `CAR_LENGTHS`, `carPaint(slot)` and `wheelTurn()`, and `travelled` on each car. |
| `office/scene/sway.ts` | New | The breeze patch for the tree materials and their matching depth material. |
| `office/scene/carEnv.ts` | New | Builds the dusk environment map once and disposes it on unmount. |
| `office/scene/Street.tsx` | Changed | `LookTrees` (instanced, swaying) and `LookCars` (own copies with paint, turning axles and pools). Each falls back to today's trees or cars. |
| `office/lookState.ts` | Changed | `LookKind` gains `trees` and `cars`. |
| `office/OfficeMap.tsx` | Changed | `__agentOfficeStreet()` gains `wind` (the breeze clock) and `wheels` (each car's wheel angle). |
| `web/vite.config.ts` | Changed | Serves and builds the Draco decoder at `/draco/`. |
| `art/blender/*` | New and changed | §5.1. |

There are no new npm dependencies.

## 7. Performance

- **Target.** 60 fps on the owner's Mac (Apple M4) in the building view with bloom on, measured as in spec 3 §10.
- **Draw calls.** At most 600 in the building view, up from about 416 today.
- **Triangles.** At most 2.5 million a frame, including the shadow pass. The trees come to about 0.8 million and the cars to about 0.25 million.
- **How it's counted.** With `renderer.info` over every pass of a frame.
- **The floor view.** Unchanged, because the street is hidden there.
- **If the building view misses 60 fps,** apply these in order and report each result:
  1. Leaf shadows stop swaying, so the shadow pass uses a plain alpha-masked depth material.
  2. Only car bodies cast shadows.
  3. The groves are thinned to about 45 trees.
- **Bloom.** The governor from spec 3 §9.2 stays and still protects slower machines.

## 8. Failure handling

| If this fails to load | It falls back to |
|---|---|
| A tree model, the leaf or bark texture, or the Draco decoder | Today's Kenney trees (`treeA`/`treeB`/`treeC`) at the new spots, sized as today |
| A car model or the Draco decoder | Today's Kenney cars, 2 long, exactly as today |

- **Each on its own.** Trees and cars fall back independently, each through its own boundary (`Kind`).
- **The dev hook.** `__agentOfficeLook()` reports `settled.trees` and `settled.cars` as `loaded` or `failed`.
- **What still works.** Traffic, walkers, the tower, floors and the Team list all keep working through any of these.

## 9. Testing

### 9.1 Unit tests

- **`treeSpots()`:**
  - about 100 trees, with every species present;
  - avenue trees every 6 tiles and 3 from the lamps, with the lamps unchanged;
  - the doorway clear;
  - every rule in §3.3: roads, pavements, tower, props, lamps, bollards, traffic lights and the base edge;
  - yaw and scale fixed for a given spot, and scale within ±10%.
- **`carPaint(slot)`:** the taxi is always yellow and the van always white; the three cars in a lane differ, and the two cars of a model differ.
- **`wheelTurn()`:** the angle is distance over radius, and it is unchanged under the frozen clock.
- **The crossroads.** Today's two crossroads tests pass with each model's real length.
- **`dimensions.json`** matches `street.ts` for tree sizes, car sizes and the wheel radius.
- **Assets:**
  - every tree and car file exists and uses Draco;
  - each model's height (trees) or length, height and width (cars) is within 5% of `dimensions.json`;
  - each model has its named materials;
  - no tree is over 8,000 triangles and no car over 20,000;
  - each car has `axle_front` and `axle_rear`;
  - the folder is 6 MB or less.

### 9.2 Browser tests

- **Loading.** The building view loads the trees and cars: `settled.trees` and `settled.cars` are `loaded`.
- **Asset requests blocked.** With the office-look requests blocked, both are `failed`, today's trees and cars show, and traffic still runs.
- **Decoder blocked.** With only `/draco/` blocked, both are `failed` and fall back. The tower and the other props still load.
- **Reduce Motion.** Two readings of `wind` and `wheels` a second apart are equal.
- **Motion on.** `wind` and a moving car's `wheels` change over a second.
- **Existing tests.** All of today's browser tests still pass.

### 9.3 Manual check

- **Trees.** They read as real trees at dusk: species are easy to tell apart, crowns have depth, and the sway is gentle.
- **Cars.** They read as modern cars: paint reflects the dusk sky, and headlights and tail lights glow.
- **What's hidden.** The avenue trees hide parts of the lobby and first floor as expected, the doorway stays clear, and floor clicks still work.
- **Speed.** The frame-rate check (§7) passes.

## 10. Out of scope

- Changes to traffic routes, lanes, timings, walkers, the tower, the lamps or the other props.
- Cars stopping at lights, brake lights, indicators or a bus.
- Day and night, seasons, weather, falling leaves.
- Car interiors and drivers.
- Seeing through trees that stand in front of the tower.
- Spec 4's interiors.

## 11. Delivery

One branch, `feature/street-detail`, off `develop`, with one PR into `develop` for the owner's approval. Suggested order:

1. The Draco pipeline end to end:
   - the export option and keep-parts export in `common.py`;
   - the decoder at `/draco/`;
   - one test model loading in the app;
   - the asset-size test raised to 6 MB.
2. `trees.py`: species, textures and sway data, with the asset tests.
3. `treeSpots()` with the placement tests.
4. `LookTrees` in `Street.tsx` with the sway shader, depth material and fallback.
5. `cars.py`: the six models, with the asset tests.
6. `CAR_LENGTHS`, `carPaint`, `wheelTurn` and `travelled`, with the unit tests and the crossroads tests at real lengths.
7. `LookCars` with paint, the dusk environment map, turning axles, headlight pools and fallback.
8. The dev hook and browser tests.
9. Performance check, README and the manual check.
