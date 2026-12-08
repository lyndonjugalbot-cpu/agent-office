# Office-look art

Python scripts that build the office's 3D models in Blender and write them to `web/public/assets/office-look/`. The
output is committed, so nobody needs Blender to run, test or develop the app. Only `pnpm art` runs Blender.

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
| `dimensions.json` | The sizes the models share with the app: the storey, band, corner radius, bays, lobby front, roof module height and street base. Keep them in step with the app's numbers in `web/src/office/`. |
| `common.py` | Shared helpers: scene reset, named materials, boxes with rounded vertical edges, and the glTF export. |
| `tower.py` | `storey.glb`, `lobby.glb` and `roof.glb`: the modules the tower is built from. |

`build.sh` also runs `base.py`, `props.py` and `windows.py` when they exist.

## Conventions

- **Units** are tiles, the app's world units.
- **Axes.** The scripts take app coordinates: x, tile y (south is +y) and height. App point (x, y, h) goes at Blender
  (x, −y, h), so the exporter's +Y-up conversion lands it at glTF (x, h, y), the app's three.js space.
- **Origin.** Each tower module's origin is the storey's north-west corner at floor level.
- **One mesh per model.** The export applies every modifier and transform and joins the model into one object, so the
  app gets one draw call per material.
- **Material names** are what the app looks parts up by (for example `band`, `glass`, `recess`, `glow_warm`), so keep
  them when changing a script. Colours are flat, with no textures. Glowing parts are emissive, for the app's bloom.
- **Window pictures** are not in the models. The app hangs them behind the south and east glass, in front of the dark
  `recess`.
