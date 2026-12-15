# Office-look art

Python scripts that build the office's 3D models, trees, cars and window pictures in Blender and write them to
`web/public/assets/office-look/`. The output is committed, so nobody needs Blender to run, test or develop the app. Only
`pnpm art` runs Blender.

Made with **Blender 5.3**.

## Re-running

```sh
pnpm art
```

This runs `build.sh`, which runs each script headless from the repo root:

```sh
"$BLENDER" -b --factory-startup --python-exit-code 1 --python art/blender/<script> -- web/public/assets/office-look
```

`build.sh` uses `/Applications/Blender.app/Contents/MacOS/Blender` unless you set `BLENDER` to another Blender
executable. It stops with an error if Blender is missing or a script fails. Commit the regenerated files afterwards.

## Scripts

| File | Makes |
|---|---|
| `dimensions.json` | The sizes the models share with the app: the storey, band, corner radius, bays, lobby front, roof module height, street base, each tree species' height, crown width and crown base, and the cars' sizes. Keep them in step with the app's numbers in `web/src/office/`. |
| `common.py` | Shared helpers: scene reset, named materials, boxes with rounded vertical edges, and the glTF export (optionally keeping named objects as separate nodes, optionally Draco-compressed at level 6, and optionally with WebP textures, lossy or lossless). |
| `tower.py` | `storey.glb`, `lobby.glb` and `roof.glb`: the Garden stack modules the tower is built from (graphite storeys under cream-edged slabs with hanging plants, the glass lobby on pillars, and the roof's helipad, bolt sign and garden). |
| `base.py` | `base.glb`: the street's ground as the top of a rounded slab, with a glowing violet strip round its edge. |
| `props.py` | The street props: `bench.glb`, `bollard.glb`, `lamp.glb`, `flower-bed-round.glb`, `flower-bed-long.glb`, `hedge.glb`, `rock-a.glb`, `rock-b.glb` and `crossing.glb`. |
| `windows.py` | The window pictures, rendered with EEVEE: `office-a.png` to `office-d.png`, `reception-a.png` and `reception-b.png`. |
| `trees.py` | The trees, two variants of each species: `tree-plane-a.glb` and `tree-plane-b.glb`, and likewise `tree-oak-*`, `tree-birch-*`, `tree-pine-*` and `tree-maple-*`. Each is grown from a seed to its species' size in `dimensions.json`, with bark and leaf-cluster textures it renders with EEVEE. |
| `cars.py` | The street's cars: `car-hatchback.glb` (electric), `car-saloon.glb`, `car-taxi.glb`, `car-suv.glb`, `car-pickup.glb` and `car-van.glb`. Each is a body node plus two axle nodes, `axle_front` and `axle_rear`, that the app turns to roll the wheels. |
| `interior.py` | The floors' interior kit: one `interior-<name>.glb` per piece (desks, chairs, sofas, shelves, the island, the arcade, windows, the lobby's reception and more). Each origin is the centre of the piece's footprint on the floor, front +y. The `main`, `accent`, `accent2`, `rug` and `rug_border` materials are tinted by the app per department theme. Only pieces with a colour role use `main` (sofas, armchairs, stools and the ottoman take `accent`; desks, chairs, the island, arcade, pinball and coffee bar take `accent2`); every other piece is built in fixed materials, since an untinted `main` shows the kit's purple. Hung pieces (windows, art, clocks, pendants and the like) have their origin at their bottom centre on the wall face. The second floors redesign adds a desk model per floor (`reading-desk`, `bench-desk`, …, each one desk area, its monitors dark where the app lights an owned desk's screens), the floors' own pieces, and `wall-<kind>` models that the app stretches along their wall run; `glass-wall` is one tile long and the app stretches it along its run too. PR B adds the Finance, Game Development and Healthcare kit: `desk-corner` and `curtain` are one tile long and stretched like `glass-wall`; `beanbag`, `vr-pad` and `waiting-bench` carry their colour on `main` so each piece can take either accent; `desk-lamp` stands at desk-top height; the battle desk's glow disc lies on the floor under its chair; the neon signs (`neon-gamepad`, `neon-star`, `neon-heart`, `neon-play`, `neon-bolt`) glow in fixed colours. PR C adds the Marketing, Paid Media and Support kit: `cubicle-panel` is one tile long and stretched like `glass-wall`; `pouf` carries its colour on `main`; `console-desk` carries two lit-able screens; `neon-arrow` glows gold. Set `INTERIOR_ONLY=desk,chair` to rebuild only some pieces. |

## Conventions

- **Units** are tiles, the app's world units.
- **Axes.** The model scripts take app coordinates: x, tile y (south is +y) and height. App point (x, y, h) goes at
  Blender (x, −y, h), so the exporter's +Y-up conversion lands it at glTF (x, h, y), the app's three.js space. A tree
  has no front, so `trees.py` builds in Blender's space directly, up +Z.
- **Origin.** Each tower module's origin is the storey's north-west corner at floor level. The base's origin is the
  world origin, with its top at height 0. Each prop's origin is the centre of its footprint on the ground, and its front
  faces app +y (heading 0). Each tree's origin is the centre of its trunk's base, on the ground.
- **One mesh per model.** The export applies every modifier and transform and joins the model into one object, so the
  app gets one draw call per material. A car is the exception: its two axles stay separate nodes.
- **Material names** are what the app looks parts up by (for example `band`, `glass`, `recess`, `glow_warm` and
  `glow_edge`), so keep them when changing a script. Colours are flat, with no textures, except on the trees and the
  cars' trim, lights and wheels. Glowing parts are emissive, for the app's bloom.
- **Trees** have two materials, `bark` and `leaves`, each with a WebP texture. `leaves` is alpha-masked (cutoff 0.5)
  and two-sided, and its texture is pale: each leaf card's vertex colour (COLOR_0) gives its green. The trees are
  Draco-compressed (three's decoder is served at `/draco/`).
- **Sway.** A tree's second UV map (TEXCOORD_1) is for the app's breeze: u is the sway weight, 0 up to the crown base
  and rising with height to exactly 1 at the tree's highest twig tip (a twig's leaves take its tip's weight); v is a
  leaf card's flutter phase, 0 to 1, and 0 on the wood.
- **Cars.** A car's origin is the centre of its footprint, on the ground, and its front faces app +y (glTF +z,
  heading 0), which is Blender −Y. Each axle node holds a pair of wheels (material `wheel`) and sits on its axle line at
  glTF (0, `wheelR`, `front` or `rear`), with no rotation or scale, so spinning it about its own x axis rolls the
  wheels. The body's materials are `paint` (white for the app to tint, with a clear coat, exported as
  `KHR_materials_clearcoat`), `glass`, `trim` and `lights`. `trim`, `lights` and `wheel` share one 16 × 16 palette of
  flat swatches (base colour, metal/roughness and emissive images, lossless WebP): each swatch is a 4 × 4 block whose
  faces' UVs sit on a texel centre, sampled nearest. The lit swatches (headlights, tail lights, the taxi sign) have an
  emissive strength of 5 (`KHR_materials_emissive_strength`), which puts them above the bloom's threshold. The cars
  are Draco-compressed.
- **Window pictures** are not in the models. The app hangs them behind the south and east glass, in front of the dark
  `recess`. Each is a small room seen through a frame of the bay's shape, furnished with the Kenney Furniture Kit models
  in `web/public/assets/kenney/furniture-kit/` (CC0), and lit by a warm ceiling light and glowing screens.
