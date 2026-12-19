# Realistic Trees and Cars Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the street's 44 Kenney trees and 7 Kenney cars with about 100 realistic, swaying Blender trees and six modern, detailed Blender cars, falling back to today's Kenney models if their files fail.

**Architecture:**
- Two new Blender scripts (`trees.py`, `cars.py`) write Draco-compressed `.glb` files with WebP textures into `web/public/assets/office-look/`.
- Pure data and maths go into `street.ts` (species, sizes, spots, paint, wheel turn) and a new `breeze.ts`.
- The street scene gains `LookTrees` (instanced, with a vertex-shader breeze) and `LookCars` (own copies, with paint, turning axles, headlight pools and a dusk environment map).
- A small Vite plugin serves three's own Draco decoder at `/draco/`.

**Tech Stack:** Blender 5.3 (headless Python), three 0.187, React Three Fiber 9, drei 10 (`useGLTF`), Vite, Vitest (node), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-street-detail-design.md` (the spec the plan argues from).

## Global Constraints

- **Worktree.** Build in the `feature/street-detail` worktree your dispatch names.
  - Never switch branches in the main checkout.
  - Install with `pnpm install --offline` (from the local store, no network).
- **Shared port lock.** The app's ports 7420 and 7421 are fixed, and other work on this machine uses them.
  - Before ANY `pnpm test:e2e`, `pnpm dev`, `vite` dev server or anything else that binds 7420/7421, take the shared lock: `until mkdir "$LOCK" 2>/dev/null; do sleep 20; done`, where `$LOCK` is the main checkout's `.superpowers/e2e.lock` (your dispatch gives the absolute path).
  - Release it with `rmdir "$LOCK"` as soon as the run ends, including when it fails.
  - Kill only processes you started.
- **No downloads.** No new npm dependencies.
- **Never run** `pnpm spike`, `pnpm test:smoke` or anything that calls the real API.
- **Public repo.** No personal names, emails, private paths or keys in committed files.
- **Commits.** Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Blender.**
  - Blender is `/Applications/Blender.app/Contents/MacOS/Blender` (5.3).
  - Run only the script you changed: `"$BLENDER" -b --factory-startup --python-exit-code 1 --python art/blender/<script> -- web/public/assets/office-look`.
  - Don't commit regenerated output of other scripts. A full `pnpm art` may rewrite unrelated files byte-for-byte.
- **Units and axes.** Sizes are in tiles. A storey is 3 tall and a person 0.9.
  - App point (x, y, h) is Blender (x, −y, h), which is glTF/three (x, h, y), as in `art/blender/README.md`.
  - Heading 0 faces app +y (three +z).
- **Budgets:**
  - at most 8,000 triangles per tree model and 20,000 per car model;
  - `web/public/assets/office-look/` at most 6 MB;
  - building view at most 600 draw calls and 2.5 million triangles a frame (shadow pass included);
  - 60 fps on the owner's M4.
- **Fixed names.**
  - Tree materials: `bark` and `leaves`.
  - Car materials: `paint`, `glass`, `trim`, `lights` and `wheel`.
  - Car nodes: `axle_front` and `axle_rear`.
- **Draco.** Every new model is Draco-compressed (level 6). The decoder comes only from `/draco/`, never a CDN.
- **Reduce Motion.** The breeze and the wheels run on `streetTime`, so they freeze under Reduce Motion.
- **Fallbacks.** Trees fall back to today's Kenney trees at the new spots, sized as today (`TREE_H`). Cars fall back to today's Kenney cars, exactly as today.
- **Existing tests keep their assertions.** The plan names the few that change because the spec changes what they cover. No other existing test is edited.

## Decisions this plan makes beyond the spec

- **Textures.** Each tree model embeds its own species' textures, a 512 × 512 leaf texture and a 256 × 512 bark texture, instead of shared atlases. A `.glb` embeds every image it uses, so a shared atlas would be copied whole into all 10 files.
- **Car parts.** Each car's `trim`, `lights` and `wheel` materials share one small palette texture: base colour, metal/roughness and emissive, with UVs pointing at single texels. This is the spec's "small texture" that tells black from chrome, head lens from tail lens, and tyre from rim.
- **The plane tree's crown** is 2.8 wide, not 3.0, so that at +10% scale (3.08) it stays under the 3.2 limit and clears the tower front.
- **Counts.** The rules give 29 avenue trees. Groves aim for 71 (§Task 4), about 100 in all.
- **Trees leave `streetProps()`.** They move to `treeSpots()`. `TREE_CLUSTERS` is removed. The street tests that read trees through those switch to `treeSpots()`. In the props test, the non-light count becomes exactly the 20 lamps, and its `p.kind === 'tree'` line goes.
- **One existing browser test changes.** "a street model that fails to load leaves the office working" also blocks the look's tree and car files, so it still means "no car model loads" and keeps its `cars === 0` assertion.
- **Dev-only render counter.** A new hook, `__agentOfficeRenderInfo()`, gives the draw calls and triangles of the last whole frame, counting every pass, so the speed check can measure §7's budgets.

## Review Focus

1. **The production build has to serve the decoder.** With `pnpm start`, the server serves `web/dist`, and trees and cars must still load. Task 1 checks that the build emits `dist/draco/*`.
2. **Reduce Motion switched on mid-session** must freeze the breeze and the wheels at once, and `wind` must read `FROZEN_T`. This is a Task 9 browser test.
3. **A car crossing the lane's wrap point.** `travelled` and the wheel angle stay finite and in range over a whole loop, and a slot's paint never changes. This is a Task 7 unit test.
4. **Avenue crowns near the lobby.** No avenue tree's crown overlaps the lobby canopy (x 9.7–13.3, y 15–16.2) or the doorway. This is a Task 4 unit test.
5. **Trees and cars failed, the rest of the street fine.** With the look's files blocked, `wind` is `null` (no breeze is drawn), and `cars` still counts the Kenney cars driving. This is a Task 9 browser test.

---

### Task 1: The Draco pipeline

**Files:**
- Create: `web/draco.ts` (the Vite plugin)
- Create: `web/test/draco.test.ts`
- Modify: `web/vite.config.ts`, `web/src/office/models.tsx` (decoder path), `art/blender/common.py`, `web/test/glb.ts`, `web/test/office-look-assets.test.ts:48`
- Modify: `web/tsconfig*.json` only if `web/draco.ts` isn't already type-checked with `vite.config.ts`

**Interfaces:**
- Produces:
  - `dracoFiles(): { name: string; path: string }[]` and `dracoPlugin(): Plugin` in `web/draco.ts`.
  - `glb.ts`:
    - `triangles(json: GltfJson, mesh?: number): number`;
    - `meshBoundsByNode(json: GltfJson, nodeName: string)`, with the same shape as `boundsOf`;
    - `dracoAttributes(json: GltfJson): string[]`, the attribute names inside `KHR_draco_mesh_compression`;
    - `GltfJson` gains `extensionsRequired`, `accessors[].count`, `primitives[].indices`, `primitives[].extensions`, `nodes[].mesh` and `images[].mimeType`.
  - `common.py`:
    - `export(path, draco=False, textures=False, colours=False)`, whose defaults keep today's output byte-identical;
    - `export_parts(path, keep, draco=True, textures=True, colours=False)`, which joins every mesh object except those named in `keep`. Those keep their location but have rotation and scale applied.

- [ ] **Step 1: Write the failing tests**

```ts
// web/test/draco.test.ts
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dracoFiles } from '../draco';

describe('the Draco decoder', () => {
  it('serves three\'s own glTF decoder files', () => {
    const files = dracoFiles();
    expect(files.map((f) => f.name).sort()).toEqual(['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js']);
    for (const f of files) {
      expect(existsSync(f.path)).toBe(true);
      expect(f.path).toMatch(/three\/examples\/jsm\/libs\/draco\/gltf\//);
    }
  });
});
```

In `office-look-assets.test.ts`, change only the size test, to `it('the folder is at most 6 MB', … toBeLessThanOrEqual(6 * 1024 * 1024))`. The spec raises the limit.

- [ ] **Step 2: Run them and check they fail**

Run: `pnpm --filter @agent-office/web exec vitest run test/draco.test.ts`
Expected: FAIL, because it can't find `../draco`.

- [ ] **Step 3: Implement**
  - **`web/draco.ts`:**
    - Resolve three's folder from `web/node_modules/three` (`fileURLToPath(new URL('./node_modules/three/examples/jsm/libs/draco/gltf/', import.meta.url))`).
    - `dracoPlugin()` serves `/draco/<name>` in `configureServer`. Use `application/wasm` for `.wasm` and `text/javascript` for `.js`.
    - It emits `draco/<name>` assets in `generateBundle`, so `web/dist/draco/` holds all three files.
  - **`vite.config.ts`:** add `dracoPlugin()` to `plugins`.
  - **`models.tsx`:** at module top, call `useGLTF.setDecoderPath('/draco/')` once, with a one-line comment: "never the CDN default".
  - **`common.py`:**
    - Keep `export`'s current arguments as the defaults.
    - When `draco` is set, add `export_draco_mesh_compression_enable=True` and `export_draco_mesh_compression_level=6`.
    - When `textures` is set, add `export_texcoords=True` and `export_image_format="WEBP"`.
    - When `colours` is set, add `export_vertex_color="ACTIVE"`.
    - Add `export_parts` as in Interfaces.
  - **`glb.ts`:** add the helpers in Interfaces. With Draco, the JSON keeps each accessor's `count` and the POSITION `min`/`max`; this was checked with a test export. So `triangles` is the sum of the index accessors' `count` divided by 3.

- [ ] **Step 4: Run the tests and check the build**

Run: `pnpm --filter @agent-office/web exec vitest run test/draco.test.ts test/office-look-assets.test.ts`, then `pnpm --filter @agent-office/web build && ls web/dist/draco`
Expected: PASS, and the listing shows `draco_decoder.js`, `draco_decoder.wasm` and `draco_wasm_wrapper.js`.

Then, holding the port lock, start `pnpm --filter @agent-office/web dev` and run `curl -s -o /dev/null -w '%{http_code} %{content_type}\n' http://localhost:7421/draco/draco_decoder.wasm`.
Expected: `200 application/wasm`. Stop the dev server and release the lock.

Re-run one existing script, for example `props.py`, into a temp folder, and check its `.glb` files are byte-identical to the committed ones. This proves the export defaults didn't change.

- [ ] **Step 5: Commit** — `feat(web): serve three's Draco decoder at /draco/ and export Draco from Blender`

---

### Task 2: Shared tree and car sizes

**Files:**
- Modify: `art/blender/dimensions.json`, `web/src/office/street.ts`, `web/test/dimensions.test.ts`

**Interfaces:**
- Produces, in `street.ts`:
  - `type TreeSpecies = 'plane' | 'oak' | 'birch' | 'pine' | 'maple'` and `TREE_SPECIES: Record<TreeSpecies, { h: number; crown: number; crownBase: number }>`.
  - `CAR_KINDS = ['hatchback', 'saloon', 'taxi', 'suv', 'pickup', 'van'] as const`, `type CarKind`, and `carKindOf(slot: number): CarKind`, which is `CAR_KINDS[slot % 6]`.
  - `CAR_SIZES: Record<CarKind, { l: number; h: number; w: number; front: number; rear: number }>`. Here `front` and `rear` are the axle lines' distances along the car from its centre: + is forward, − is back.
  - `WHEEL_R = 0.17`.

| Species | h | crown | crownBase |
|---|---|---|---|
| plane | 5 | 2.8 | 2.4 |
| oak | 5.5 | 5.5 | 1.6 |
| birch | 5.5 | 2.8 | 1.8 |
| pine | 6.5 | 3.0 | 1.2 |
| maple | 4.8 | 4.0 | 1.6 |

| Car | l | h | w | front | rear |
|---|---|---|---|---|---|
| hatchback | 2.2 | 0.8 | 0.95 | 0.7 | −0.68 |
| saloon | 2.5 | 0.75 | 0.95 | 0.8 | −0.76 |
| taxi | 2.5 | 0.88 (with the sign) | 0.95 | 0.8 | −0.76 |
| suv | 2.5 | 0.9 | 1.0 | 0.79 | −0.76 |
| pickup | 2.8 | 0.95 | 1.0 | 0.95 | −0.9 |
| van | 2.9 | 1.3 | 1.05 | 0.98 | −0.92 |

- [ ] **Step 1: Write the failing test.** Add to `dimensions.test.ts`:

```ts
it('the tree and car sizes match the app', () => {
  expect(dims.trees).toEqual(TREE_SPECIES);
  expect(dims.cars).toEqual({ wheelR: WHEEL_R, ...CAR_SIZES });
  expect(Object.keys(CAR_SIZES)).toEqual([...CAR_KINDS]);
  expect([0, 1, 2, 3, 4, 5, 6, 11].map(carKindOf)).toEqual(['hatchback', 'saloon', 'taxi', 'suv', 'pickup', 'van', 'hatchback', 'van']);
  expect(TREE_SPECIES.plane.crown * 1.1).toBeLessThanOrEqual(3.2);
});
```

- [ ] **Step 2: Run it and check it fails.** Run `pnpm --filter @agent-office/web exec vitest run test/dimensions.test.ts`. Expected: FAIL, because the exports are missing.
- [ ] **Step 3: Implement.** Add the tables above to `street.ts`. Add `"trees"` and `"cars"` to `dimensions.json` with the same values (`"cars"` also holds `"wheelR": 0.17`). Keep `CAR_LEN`, which is the fallback cars' length.
- [ ] **Step 4: Run it and check it passes.** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(web): tree species and car sizes shared with Blender`

---

### Task 3: `trees.py`, ten realistic trees

**Files:**
- Create: `art/blender/trees.py`
- Modify: `art/blender/build.sh` (add `trees.py` to the loop), `art/blender/README.md` (script table and conventions), `web/test/office-look-assets.test.ts` (a new `describe('the trees')`)
- Output: `web/public/assets/office-look/tree-{plane,oak,birch,pine,maple}-{a,b}.glb`

**Interfaces:**
- Consumes: `dimensions.json` `trees` (Task 2), and `common.export(path, draco=True, textures=True, colours=True)` (Task 1).
- Produces, per file:
  - one mesh with exactly two materials, `bark` and `leaves`;
  - origin at the centre of the trunk's base, at ground level, with no node transforms;
  - **`leaves`:** alpha mode `MASK` (cutoff 0.5), double-sided, base colour from its WebP texture times `COLOR_0`;
  - **`bark`:** base colour from its WebP texture;
  - **`TEXCOORD_1`** on both: u is the sway weight (0 to 1), and v is the flutter phase (leaves 0 to 1, wood 0).

- [ ] **Step 1: Write the failing asset tests**

```ts
const SPECIES = ['plane', 'oak', 'birch', 'pine', 'maple'] as const;
const TREE_FILES = SPECIES.flatMap((s) => [`tree-${s}-a.glb`, `tree-${s}-b.glb`]);
describe('the trees', () => {
  it.each(TREE_FILES)('%s is its species\' size, under budget, Draco, with sway data', (f) => {
    const s = dims.trees[f.split('-')[1]] as { h: number; crown: number };
    const json = readGlb(LOOK(f));
    const b = boundsOf(json);
    expect(b.min[1]).toBeCloseTo(0, 1);
    expect(Math.abs(b.max[1] - s.h) / s.h).toBeLessThanOrEqual(0.05);
    const width = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
    expect(Math.abs(width - s.crown) / s.crown).toBeLessThanOrEqual(0.1);
    expect(Math.abs((b.max[0] + b.min[0]) / 2)).toBeLessThan(s.crown * 0.15); // centred on the trunk
    expect(triangles(json)).toBeLessThanOrEqual(8000);
    expect(materialNames(json).sort()).toEqual(['bark', 'leaves']);
    expect(json.extensionsRequired).toContain('KHR_draco_mesh_compression');
    expect(dracoAttributes(json)).toEqual(expect.arrayContaining(['POSITION', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0']));
    expect((json.images ?? []).every((i) => i.mimeType === 'image/webp')).toBe(true);
  });
});
```

Also add the tree files to the existing "every model has every transform applied" `it.each` list. Extend `GltfJson.materials` with `alphaMode`/`doubleSided`, and assert that `leaves` is `MASK` and double-sided.

- [ ] **Step 2: Run them and check they fail.** Run `pnpm --filter @agent-office/web exec vitest run test/office-look-assets.test.ts`. Expected: FAIL, because the files are missing.
- [ ] **Step 3: Implement `trees.py`.** The module docstring follows `props.py`'s. The script reads sizes from `dimensions.json`, uses one seeded `random.Random` per model (seeds 1 and 2 for a and b), and writes 10 files.
  - **Wood.** Grow it as a path tree.
    - The trunk is a polyline up to the crown base and on through the crown (broadleaf to about 70% of h; the pine to h), with a lean of 4° or less and a gentle seeded bend. It has a root flare (radius ×1.4 over its first 0.3).
    - Base radius: plane 0.16, oak 0.22, birch 0.10, pine 0.16, maple 0.15.
    - **Broadleaf species:** 4 to 6 limbs leave the trunk from the crown base up, at 35° to 60° from vertical on a 137.5° spiral. Each limb has 3 to 5 branches, and each branch 2 to 4 twigs. Lengths are scaled so the crown fills `crown` wide and `h` tall.
    - **Pine:** whorls every 0.45 from the crown base, each of 5 to 7 near-level branches (10° droop), shrinking linearly towards the top.
    - Every segment is a tapered tube, with 8, 6, 4 and 3 sides for trunk, limb, branch and twig.
  - **Leaves.**
    - Cards are quads 0.3 to 0.6 across: 4 to 8 per twig end (the pine has needle-tuft cards along each branch). They face outwards from the crown centre, give or take 40°.
    - Aim for about 2,500 cards, keeping the whole model within 8,000 triangles.
  - **Per-card colour (`COLOR_0`).** The species leaf colour, with lightness ±8% and hue ±3°. Cards in the inner or lower third of the crown are ×0.75 darker.
  - **Sway data (`TEXCOORD_1`).**
    - u: wood below the crown base is 0, rising to 1 at the top, measured as height above the crown base over (h − crown base). Twigs and leaves take their tip's value.
    - v: a random flutter phase on each leaf card, and 0 on wood.
  - **Textures.** These are rendered, not drawn, like `windows.py`: EEVEE, an orthographic camera, and transparent film for the leaves. Save them as PNG to a temporary folder, then use them through Image Texture nodes; the exporter writes WebP.
    - **Leaves, 512 × 512:** a cluster of 12 to 20 species-shaped leaves with darker midribs:
      - plane: five-lobed and palmate;
      - oak: rounded lobes;
      - birch: small, oval and toothed;
      - maple: five pointed lobes;
      - pine: a fan of needles.
    - **Bark, 256 × 512, tiling vertically:**
      - plane: mottled grey-green patches;
      - oak: dark furrows;
      - birch: white with dark horizontal marks;
      - pine: red-brown plates;
      - maple: grey ridges.
  - **Materials.**
    - `bark`: roughness 0.9.
    - `leaves`: roughness 0.8 and alpha clip. The alpha is wired through a Math node into Alpha, so the exporter writes `alphaMode: MASK` with cutoff 0.5.
  - **Export.** `export(path, draco=True, textures=True, colours=True)`, keeping both UV sets, so `TEXCOORD_1` is exported. Check this with the test, and fix the UV-map names or the exporter options if it is missing.
  - **Render check.** Render a still of the 10 trees side by side (EEVEE, dusk-ish light) to the workspace's `previews/` (not committed) and look at it. They should read as five clearly different real species.
- [ ] **Step 4: Run `trees.py` and the tests.** Run `"$BLENDER" -b --factory-startup --python-exit-code 1 --python art/blender/trees.py -- web/public/assets/office-look`, then the asset tests. Expected: PASS. The folder stays at 6 MB or less.
- [ ] **Step 5: Commit** — `feat(art): Blender trees, five species in two variants, Draco with sway data`

---

### Task 4: Tree spots

**Files:**
- Modify: `web/src/office/street.ts`, `web/test/street.test.ts`

**Interfaces:**
- Consumes: `TreeSpecies`, `TREE_SPECIES` (Task 2), and `lookProps()`, `streetProps()`, `PAVEMENTS`, `FRONT_ROAD`, `SIDE_ROAD`, `CROSSROADS` and `GROUND` (existing).
- Produces:
  - `interface TreeSpot { species: TreeSpecies; variant: 0 | 1; x: number; y: number; yaw: number; scale: number; avenue: boolean }`;
  - `treeSpots(): readonly TreeSpot[]`, worked out once, in a fixed order with avenue trees first;
  - `GROVES`;
  - `seeded(seed: number): () => number`, a mulberry32 generator.
- Changes:
  - `StreetProp.kind` loses `'tree'`.
  - `streetProps()` no longer returns trees, but lamps and traffic lights are unchanged, at the same spots.
  - `TREE_CLUSTERS` is removed.

**Avenues.** Use the same eight strips as `buildProps`. On each, put trees at `from + 3 + 6k` while that is `≤ to`, on the strip's kerb line, with the strip's yaw. All are `plane`, and the variant alternates.
- Skip any spot in the lobby doorway rule (front strip, x 9–14).
- Skip any spot within 2 of the crossroads.
- A trunk closer than 0.8 to a lamp, bollard or traffic light moves along the kerb to the nearest clear spot within 1.5 (try −x/−y first on a tie). If none is clear, drop it.
- Scale and yaw come from `seeded(1)`: scale 0.9 to 1.1, yaw 0 to 2π.
- Expected count: 29.

**Groves.**

| Centre | r | count | mix |
|---|---|---|---|
| (−14, −12) | 5 | 9 | oak, maple, birch |
| (6, −11) | 4.5 | 7 | pine, birch |
| (17, −17) | 3.5 | 5 | maple, oak |
| (−3, −19) | 3.5 | 6 | birch, pine |
| (−13, 6) | 4 | 6 | birch, maple |
| (39, −10) | 4 | 6 | pine, oak |
| (36, −19) | 3 | 4 | pine |
| (40, 4) | 3.5 | 5 | maple, birch |
| (−14, 36) | 5 | 9 | oak, maple, birch |
| (6, 38) | 4.5 | 7 | pine, birch |
| (39, 36) | 4 | 7 | oak, maple, pine |

That's 71 trees. Each grove draws candidates from `seeded(100 + groveIndex)`: a point in its disc, a species from its mix, the variant, a scale (0.9 to 1.1) and a yaw. A candidate is kept only if every rule below holds. The grove draws until it reaches its count, giving up after 500 draws.

**Rules for a grove trunk:**
- 2 or more from every road and pavement;
- 2.5 or more inside the base's rounded edge;
- 1.5 or more from every land look prop (benches, flower beds, hedges, rocks);
- 1.4 or more from every other trunk;
- the crown (its radius is `crown / 2 × scale`) at least 0.3 clear of the tower rect.

If a grove can't fill under these rules, move its centre by the least that works. Record the move in your report and change the table above in the same commit.

- [ ] **Step 1: Write the failing tests.** In `street.test.ts`:
  - Replace the `TREE_CLUSTERS` test with the `describe('tree spots')` tests below.
  - In the land-props test, change the 1.5-from-trees line to measure against `treeSpots()`.
  - In the props test, two lines change because trees are no longer street props. `expect(props.length).toBeGreaterThan(20)` becomes `expect(props).toHaveLength(20)` (the 20 lamps), and the `if (p.kind === 'tree') …` line goes (the type no longer allows it, and the tree-spot tests cover trees).

```ts
describe('tree spots', () => {
  const spots = treeSpots();
  const avenue = spots.filter((s) => s.avenue), groves = spots.filter((s) => !s.avenue);
  const crownR = (s: TreeSpot) => (TREE_SPECIES[s.species].crown / 2) * s.scale;
  const posts = [...streetProps(), ...lookProps().filter((p) => p.kind === 'bollard')];
  test('about 100 trees: 29 avenue plane trees and 71 in groves of every species', () => {
    expect(avenue).toHaveLength(29); expect(avenue.every((s) => s.species === 'plane')).toBe(true);
    expect(groves).toHaveLength(71);
    expect(new Set(groves.map((s) => s.species))).toEqual(new Set(['oak', 'birch', 'pine', 'maple']));
  });
  test('avenue trees stand on the kerb lines, 3 from the lamps, clear of the doorway, crossroads and posts', () => {
    for (const s of avenue) {
      expect(dist(s.x, s.y, CROSSROADS)).toBeGreaterThanOrEqual(2);
      expect(s.x >= 9 && s.x <= 14 && s.y > 15 && s.y < 17).toBe(false);
      expect(Math.min(...posts.map((p) => Math.hypot(p.x - s.x, p.y - s.y)))).toBeGreaterThanOrEqual(0.8);
    }
    expect(streetProps().filter((p) => p.kind === 'lamp')).toHaveLength(20); // the lamps don't move
  });
  test('grove trunks keep the spacing rules', () => { /* §Task 4 rules, each as an expect, with JSON.stringify(s) as the message */ });
  test('no crown reaches the tower, the lobby canopy or the doorway', () => {
    for (const s of spots) {
      expect(dist(s.x, s.y, TOWER)).toBeGreaterThanOrEqual(crownR(s) + 0.05);
      expect(dist(s.x, s.y, { x: 9.7, y: 15, w: 3.6, h: 1.2 })).toBeGreaterThanOrEqual(crownR(s)); // canopy (Review Focus 4)
    }
  });
  test('yaw and scale are fixed and within range', () => {
    expect(treeSpots()).toEqual(spots);
    for (const s of spots) { expect(s.scale).toBeGreaterThanOrEqual(0.9); expect(s.scale).toBeLessThanOrEqual(1.1); expect(s.yaw).toBeGreaterThanOrEqual(0); expect(s.yaw).toBeLessThan(2 * Math.PI); }
  });
});
```

Write out the "grove trunks" test with real assertions: roads and pavements 2 or more, `insideBase(s, 2.5)`, land props 1.5 or more, other trunks 1.4 or more. Use the file's existing `dist` and `insideBase` helpers.

- [ ] **Step 2: Run them and check they fail.** Run `pnpm --filter @agent-office/web exec vitest run test/street.test.ts`. Expected: FAIL, because `treeSpots` is undefined.
- [ ] **Step 3: Implement** `seeded`, `GROVES` and `treeSpots` as above, and remove trees from `buildProps`. `Street.tsx` still compiles: Task 5 replaces its tree drawing. Until then, point its `TREE_SPOTS` at `treeSpots()`, mapping species to Kenney names (plane, birch and maple to `treeA`; pine to `treeB`; oak to `treeC`), so the app keeps drawing today's trees at the new spots.
- [ ] **Step 4: Run the street tests and typecheck.** Run `pnpm --filter @agent-office/web exec vitest run test/street.test.ts && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(web): about 100 tree spots, in avenues and groves`

---

### Task 5: `LookTrees`, with the breeze and the fallback

**Files:**
- Create: `web/src/office/breeze.ts` (pure), `web/test/breeze.test.ts`, `web/src/office/scene/sway.ts`, `web/src/office/scene/Trees.tsx`, `web/src/office/scene/streetModels.tsx`
- Modify: `web/src/office/scene/Street.tsx`, `web/src/office/lookState.ts`, `web/test/look-state.test.ts`, `web/src/office/art.ts`, `web/e2e/helpers.ts` (the `LookKind` type only)

**Interfaces:**
- Consumes: `treeSpots()`, `TREE_SPECIES` and `streetTime` (Task 4 and existing), and the tree files (Task 3).
- Produces:
  - **`breeze.ts`:**
    - `BREEZE = { amp: 0.0888, flutter: 0.03, slow: 1.3, fast: 2.9, rate: 7, dir: [0.8, 0.6] }`;
    - `phaseOf(x: number, y: number): number`, which is `0.37x + 0.61y`;
    - `swayAt(weight: number, t: number, phase: number, flutterPhase: number, leaf: boolean): number`, the pure mirror of the shader's offset length.
  - **`sway.ts`:** `makeBreeze(): Breeze`, where `interface Breeze { uniform: { value: number }; patch(m: Material, leaf: boolean): void; depth(map: Texture | null, leaf: boolean): MeshDepthMaterial; dispose(): void }`.
  - **`streetModels.tsx`:** moved unchanged from `Street.tsx`: `Spot` (gains an optional `scale`, default 1), `spot`, `Instanced`, `InstancedPart` (applies the scale and takes optional `customDepth`), `prepareProp`, `usePreparedProp`, `bakeLook`, `ownLook`, `useBakedLook`, `ownMaterials`, `standOn`, the types `Frame`, `FrameRef` and `LiveRef`, and the constants `GRASS_Y`, `ROAD_Y` and `PAVEMENT_H`.
  - **`Trees.tsx`:** `LookTrees({ frame, drawn }: { frame: FrameRef; drawn: DrawnRef })` and `KenneyTrees()`.
  - **Drawn state:** `type DrawnRef = { current: { wind: number | null; wheels: number[] } }`, exported from `streetModels.tsx`.
  - **`lookState.ts`:** `LookKind` gains `'trees' | 'cars'`.
  - **`art.ts`:** `lookTree(s: TreeSpecies, v: 0 | 1): string` and `lookCar(k: CarKind): string` (paths), using `import type` from `./street`. `LOOK_PARTS` gains `bark`, `leaves`, `paint`, `trim`, `lights` and `wheel`. `AXLES = { front: 'axle_front', rear: 'axle_rear' }`.

**The breeze, an algorithm the signatures don't fix.**

The offset length is:

- `w² · amp · (sin(slow·t + φ) + 0.35·sin(fast·t + 1.7φ))` for every vertex, where w is `uv1.x`;
- plus, on leaves only, `w · flutter · sin(rate·t + 2π·uv1.y + φ)`.

φ is `phaseOf` of the instance's world x and z.

The offset points along the world direction `dir` (x, z). In the vertex shader it goes into object space as `transpose(mat3(instanceMatrix)) * d / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz)`, so every tree sways the same world way whatever its yaw and scale. It is added to `transformed` after `#include <begin_vertex>`.

Declare `attribute vec2 uv1;` inside `#ifndef USE_UV1`, because three declares it only when a map uses the second UV set. `uWind` is the shared `uniform.value`.

`depth()` builds a `MeshDepthMaterial` with `depthPacking: RGBADepthPacking`, the leaf map with `alphaTest` 0.5 for leaves, and the same patch. Each instanced mesh takes it as `customDepthMaterial`, so shadows are leaf-shaped and sway.

- [ ] **Step 1: Write the failing tests**

```ts
// web/test/breeze.test.ts
describe('the breeze', () => {
  it('leaves the foot of the trunk still', () => expect(swayAt(0, 3.3, 1, 0.5, true)).toBe(0));
  it('sways the crown top at most 0.12, plus at most 0.03 flutter on leaves', () => {
    for (let t = 0; t < 20; t += 0.05) {
      expect(Math.abs(swayAt(1, t, 0.7, 0, false))).toBeLessThanOrEqual(0.12 + 1e-9);
      expect(Math.abs(swayAt(1, t, 0.7, 0.3, true))).toBeLessThanOrEqual(0.15 + 1e-9);
    }
  });
  it('flutters only the leaves', () => {
    expect(swayAt(1, 3.3, 0.7, 0.1, false)).toBe(swayAt(1, 3.3, 0.7, 0.9, false));
    expect(swayAt(1, 3.3, 0.7, 0.1, true)).not.toBeCloseTo(swayAt(1, 3.3, 0.7, 0.6, true), 3);
  });
  it('puts neighbours out of step', () => expect(phaseOf(0, 0)).not.toBeCloseTo(phaseOf(6, 0), 1));
});
```

In `look-state.test.ts`, add `trees` and `cars` to the full `settled` objects. Add one test: `newLookState().settled` has `trees: 'loading'` and `cars: 'loading'`, and `lookReading` is not `loaded` until both settle.

- [ ] **Step 2: Run them and check they fail.** Run `pnpm --filter @agent-office/web exec vitest run test/breeze.test.ts test/look-state.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Move the shared helpers** into `streetModels.tsx`. `Street.tsx` imports them back; behaviour is unchanged.
  - **`LookTrees`:**
    - Loads the 10 files with `useGLTF` and bakes each with `bakeLook`.
    - Patches its two materials: `leaves` gets `alphaTest` 0.5, `transparent` false, `side` DoubleSide and `patch(m, true)`; `bark` gets `patch(m, false)`.
    - Draws each model's two meshes instanced at that model's spots, with scale and with `customDepthMaterial`. The spots' height comes from `standOn`.
    - Its `useFrame` sets `uniform.value` to the street frame's `t` and writes `drawn.current.wind = t`.
    - When it unmounts, it disposes its materials, depth materials and geometry, and sets `drawn.current.wind = null`.
  - **`Street.tsx`:**
    - Replace `<Kind name="trees"><Trees /></Kind>` with today's lamps' pattern: a `treesFailed` state. Use `<Kind key="look" name="trees" warning="The street's trees failed to load; today's trees stand in:" onSettle={onTrees}><LookTrees …/></Kind>`, or, when it has failed, `<Kind key="today" name="trees"><KenneyTrees /></Kind>`.
    - `onTrees` sets `lookRef.current.settled.trees`.
    - Pass `LookTrees` the street's frame ref (for `t`) and a new `drawn` ref created in `Street`.
  - **`KenneyTrees`** draws today's three Kenney models at `treeSpots()`, mapped as in Task 4 and sized by `TREE_H`.
- [ ] **Step 4: Run the tests, typecheck, and look at it.**
  - Run `pnpm --filter @agent-office/web test && pnpm typecheck`. Expected: PASS.
  - Holding the port lock, start the stack the way `web/playwright.config.ts`'s `webServer` entries do (a temporary HOME, `AGENT_OFFICE_DEV=1`). Take a GPU screenshot of the building view with Playwright, `--use-angle=metal`, to the workspace's `previews/task5-trees.png`. Stop what you started.
  - Check visually: the trees show, the leaves are cut out (no square cards), the shadows are leaf-shaped, and there are no black trees.
  - Release the lock.
- [ ] **Step 5: Commit** — `feat(web): realistic trees sway in the breeze, with today's trees as the fallback`

---

### Task 6: `cars.py`, six modern cars

**Files:**
- Create: `art/blender/cars.py`
- Modify: `art/blender/build.sh`, `art/blender/README.md`, `web/test/office-look-assets.test.ts` (a new `describe('the cars')`)
- Output: `web/public/assets/office-look/car-{hatchback,saloon,taxi,suv,pickup,van}.glb`

**Interfaces:**
- Consumes: `dimensions.json` `cars` (Task 2), and `common.export_parts(path, keep=['axle_front', 'axle_rear'])` (Task 1).
- Produces, per file:
  - **Body node:** the body, joined, with no transforms. Its materials are `paint`, `glass`, `trim` and `lights`.
  - **Axle nodes:** `axle_front` and `axle_rear`, each holding a pair of wheels with material `wheel`. Each node's translation is `[0, WHEEL_R, front|rear]`, with no rotation or scale.
  - **Origin:** the centre of the footprint, on the ground. The front faces glTF +z, which is heading 0. In Blender that is −Y (README conventions).
  - **`paint`:** white base colour (the app tints it), metalness 0.5, roughness 0.35, and coat (clear coat) 1 with coat roughness 0.08, so it exports `KHR_materials_clearcoat`.
  - **`glass`:** opaque, near-black blue (`#0d1420`), roughness 0.05.
  - **`trim`, `lights` and `wheel`:** each uses one shared 16 × 16 palette set: base colour, metal/roughness (G roughness, B metal) and emissive. UVs point at texel centres:
    - black plastic: base colour `#16171a`, roughness 0.6;
    - chrome: `#d8dade`, metal 1, roughness 0.15;
    - tyre: `#1b1b1d`, roughness 0.9;
    - rim: `#c9ccd1`, metal 1, roughness 0.3;
    - headlight: emissive `#fff1d6`;
    - tail light: emissive `#ff2a2a`;
    - plate: `#eceae4`;
    - taxi sign: emissive `#ffcf3a`.
  - **Emissive strength** is high enough that the lit texels exceed bloom's 0.9 luminance threshold.

- [ ] **Step 1: Write the failing asset tests**

```ts
const KINDS = ['hatchback', 'saloon', 'taxi', 'suv', 'pickup', 'van'] as const;
describe('the cars', () => {
  it.each(KINDS)('car-%s.glb is its true size, under budget, Draco, with turning axles', (k) => {
    const c = dims.cars[k] as { l: number; h: number; w: number; front: number; rear: number };
    const json = readGlb(LOOK(`car-${k}.glb`));
    // bounds come from every node: the body's own, the axles' meshes moved by their translations
    const b = carBounds(json);
    expect(b.min[1]).toBeCloseTo(0, 1);
    for (const [got, want] of [[b.max[2] - b.min[2], c.l], [b.max[1], c.h], [b.max[0] - b.min[0], c.w]]) expect(Math.abs(got - want) / want).toBeLessThanOrEqual(0.05);
    expect(triangles(json)).toBeLessThanOrEqual(20000);
    expect(materialNames(json)).toEqual(expect.arrayContaining(['paint', 'glass', 'trim', 'lights', 'wheel']));
    expect(json.extensionsRequired).toContain('KHR_draco_mesh_compression');
    const axle = (n: string) => json.nodes!.find((x) => x.name === n)!;
    expect(axle('axle_front').translation).toEqual([0, dims.cars.wheelR, c.front].map((v) => expect.closeTo(v, 2)));
    expect(axle('axle_rear').translation).toEqual([0, dims.cars.wheelR, c.rear].map((v) => expect.closeTo(v, 2)));
    for (const n of json.nodes!) { expect(n.rotation ?? [0, 0, 0, 1]).toEqual([0, 0, 0, 1]); expect(n.scale ?? [1, 1, 1]).toEqual([1, 1, 1]); }
  });
  it('paint has a clear coat', () => KINDS.forEach((k) => expect(JSON.stringify(readGlb(LOOK(`car-${k}.glb`)).materials)).toContain('KHR_materials_clearcoat')));
});
```

`carBounds` is a small helper in the test file. It unions each node's mesh bounds offset by that node's `translation`.

- [ ] **Step 2: Run them and check they fail.** Run `pnpm --filter @agent-office/web exec vitest run test/office-look-assets.test.ts`. Expected: FAIL, because the files are missing.
- [ ] **Step 3: Implement `cars.py`.** The docstring follows `props.py`'s.
  - **Body.** Build each body from a low-poly cage: a side profile of (z, height) points per model, extruded across the width, with the sides tucked in at the top (tumblehome).
    - Cut or shape the wheel arches.
    - Mark panel creases (bonnet line, door lines, sills) with edge creases.
    - Add a Subdivision Surface modifier (level 2) and a light bevel.
  - **Glass.** Assign `glass` to the windscreen, side windows and rear window faces.
  - **Trim.** Add these as separate small meshes, joined into the body by `export_parts`: grille, mirror caps, door handles, bumpers' lower trim, window surrounds and blank plates.
  - **Lights.** Headlight and tail-light lenses go on `lights`, pointing at their palette texels.
  - **Model-specific parts:**
    - electric hatchback: closed grille panel, full-width light bars front and back, flush handles, aero wheel discs;
    - saloon: chrome window line and a boot step;
    - taxi: the saloon plus a lit roof sign;
    - SUV: taller body, roof rails, black wheel-arch trims;
    - pickup: crew cab and an open load bed with an inner floor;
    - van: tall panel body, cargo box, sliding-door line.
  - **Wheels.** A tyre (a lathed profile with a sidewall bulge, 24 segments) and a rim (five spokes; aero discs on the hatchback), radius `WHEEL_R`. Each axle object holds its two wheels at x = ±(w/2 − 0.12).
  - **Budget.** Keep it within 20,000 triangles: drop subdivision to level 1 where it is flat.
  - **Render check.** Render a still of the six cars side by side to `previews/task6-cars.png` (not committed) and look at it. They should read as six distinct modern cars with glossy paint.
- [ ] **Step 4: Run `cars.py` and the tests.** Expected: PASS, and the folder stays at 6 MB or less.
- [ ] **Step 5: Commit** — `feat(art): Blender cars, six modern models with turning axles`

---

### Task 7: Paint, wheel turn and distance driven

**Files:**
- Modify: `web/src/office/street.ts`, `web/test/street.test.ts`

**Interfaces:**
- Consumes: `CAR_KINDS`, `carKindOf`, `CAR_SIZES` and `WHEEL_R` (Task 2).
- Produces:
  - `Mover` gains `travelled: number`. For cars it is the lane distance `s`; for people it is the route distance `d`.
  - `carsAt` sets `model` to the `CAR_KINDS` index, `slot % 6`.
  - `PAINT: Record<'white' | 'black' | 'silver' | 'graphite' | 'deepBlue' | 'red' | 'darkGreen' | 'champagne' | 'taxiYellow', string>`, with the spec §4.3 values.
  - `carPaint(slot: number): string`, a hex value.
  - `wheelTurn(travelled: number, radius: number): number`, which is `(travelled / radius) mod 2π`, in [0, 2π).

The paint table, by slot 0 to 11: deepBlue, white, taxiYellow, graphite, red, white, champagne, black, taxiYellow, darkGreen, silver, white. Taxis are slots 2 and 8, and vans 5 and 11.

- [ ] **Step 1: Write the failing tests**
  - In the existing car tests, `inCrossroads` uses `CAR_SIZES[carKindOf(slot)].l / 2` in place of `CAR_LEN / 2`. It needs the slot: pass the index from `carsAt(t)`. The two crossroads tests keep their assertions.
  - The "each slot keeps its model" test's `CAR_MODELS.length` bound becomes `CAR_KINDS.length`. This is the spec's six kinds; the assertion is otherwise unchanged.
  - Add:

```ts
describe('paint and wheels', () => {
  test('the taxi is yellow, the van white, a lane\'s three cars differ, and a model\'s two cars differ', () => {
    for (let s = 0; s < 12; s++) {
      if (carKindOf(s) === 'taxi') expect(carPaint(s)).toBe(PAINT.taxiYellow);
      if (carKindOf(s) === 'van') expect(carPaint(s)).toBe(PAINT.white);
    }
    for (let l = 0; l < 4; l++) expect(new Set([0, 1, 2].map((k) => carPaint(l * 3 + k))).size).toBe(3);
    for (let s = 0; s < 6; s++) if (!['taxi', 'van'].includes(carKindOf(s))) expect(carPaint(s)).not.toBe(carPaint(s + 6));
    expect(new Set(Array.from({ length: 12 }, (_, s) => carPaint(s)))).toEqual(new Set(Object.values(PAINT)));
  });
  test('wheels turn by distance over radius', () => {
    expect(wheelTurn(0, WHEEL_R)).toBe(0);
    expect(wheelTurn(Math.PI * WHEEL_R, WHEEL_R)).toBeCloseTo(Math.PI, 9);
    expect(wheelTurn(2 * Math.PI * WHEEL_R + 0.1, WHEEL_R)).toBeCloseTo(0.1 / WHEEL_R, 9);
  });
  test('over a whole loop, travelled stays in the lane and the wheels stay in range (Review Focus 3)', () => {
    for (let t = 0; t <= LANE_LOOP / CAR_SPEED + 1; t += 0.05) for (const c of carsAt(t)) {
      expect(c.travelled).toBeGreaterThanOrEqual(0); expect(c.travelled).toBeLessThan(LANE_LOOP);
      const a = wheelTurn(c.travelled, WHEEL_R); expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(2 * Math.PI);
    }
  });
});
```

- [ ] **Step 2: Run them and check they fail.** Run `pnpm --filter @agent-office/web exec vitest run test/street.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Today's `Cars` in `Street.tsx` picks its Kenney model by `mover.model`. Change it to pick by `mover.slot % CAR_MODELS.length`, so the fallback keeps using all 7 Kenney cars exactly as today now that `model` counts six kinds.
- [ ] **Step 4: Run the tests and typecheck.** Run `pnpm --filter @agent-office/web test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(web): car paint, wheel turn and distance driven`

---

### Task 8: `LookCars`

**Files:**
- Create: `web/src/office/scene/Cars.tsx`, `web/src/office/scene/carEnv.ts`
- Modify: `web/src/office/scene/Street.tsx`, `web/src/office/scene/streetModels.tsx` (only if a shared helper is needed)

**Interfaces:**
- Consumes:
  - `carsAt` with `travelled` and `model`, `carKindOf`, `carPaint`, `wheelTurn` and `WHEEL_R` (Task 7);
  - `lookCar`, `LOOK_PARTS` and `AXLES` (Task 5), and the car files (Task 6);
  - `ownMaterials`, `setOpacity`, `DrawnRef`, `ROAD_Y` and the street `FrameRef`/`LiveRef` (moved to `streetModels.tsx` in Task 5).
- Produces:
  - `makeCarEnv(gl: WebGLRenderer): { texture: Texture; dispose(): void }`;
  - `LookCars({ frame, live, drawn })` and `KenneyCars({ frame, live })`. `KenneyCars` is today's `Cars`, moved and renamed.

**What `LookCars` does:**
- **The pool.** It builds the pool in an effect, StrictMode-safe like today's `Cars`.
- **Per slot:**
  - a `Group` holding the body meshes and two axle `Group`s, positioned at each axle node's translation and holding the wheel meshes;
  - its own materials (`ownMaterials`);
  - `paint.color.set(carPaint(slot))`;
  - `lights.toneMapped = false`;
  - `envMap` set on `paint`, `glass`, `trim` and `wheel`, with `envMapIntensity` starting at 1, tuned by eye.
- **The headlight pool:**
  - a `PlaneGeometry(1.2, 1.6)` laid flat at y 0.01, centred 0.8 ahead of the bumper (z = l/2 + 0.8);
  - `MeshBasicMaterial`: additive, `depthWrite` false, opacity 0.25, colour `#fff1d6`, `toneMapped` false;
  - a radial-gradient `CanvasTexture`, as in `Floor.tsx`'s `LightPools`;
  - it casts no shadow, and its material fades with the car.
- **Each frame:**
  - position at (x, `ROAD_Y`, y) with `rotation.y = heading`, and opacity through `setOpacity`, both as today;
  - `axle.rotation.x = wheelTurn(m.travelled, WHEEL_R)` for both axles;
  - `drawn.current.wheels[slot]` gets the angle it set;
  - `live.current.cars = true` while mounted.
- **`carEnv.ts`:**
  - It renders a large inverted sphere once, with a vertical gradient: ground `#1d1b33` below the horizon, a warm band `#ff9e6b` at the horizon, violet `#8b5cf6` just above, and navy `#12122a` at the top.
  - It runs `new PMREMGenerator(gl).fromScene(…)`.
  - `dispose()` frees the render target and the generator.
  - `LookCars` makes it once with `useThree((s) => s.gl)` and disposes it on unmount. The scene's own `environment` stays unset.
- **In `Street.tsx`:** use a `carsFailed` state and `onCars`, which sets `settled.cars`, in the same pattern as the trees. When it has failed, `<Kind key="today" name="cars"><KenneyCars …/></Kind>` stands in. Pass `drawn`.

- [ ] **Step 1: Write the failing test.** `carEnv`'s gradient is a pure function. Export `envColourAt(v: number): string` (v from −1, the bottom, to 1, the top) from `carEnv.ts`, and test its four stops and that it's monotonic between them, in `web/test/car-env.test.ts`.
- [ ] **Step 2: Run it and check it fails.** Expected: FAIL.
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4: Run the tests, typecheck, and look at it.**
  - Run `pnpm --filter @agent-office/web test && pnpm typecheck`. Expected: PASS.
  - Holding the port lock, take a GPU screenshot of the building view to `previews/task8-cars.png`.
  - Check visually: the cars face their direction of travel, paint reflects warm and violet light, headlights and tail lights glow, the pools sit on the road ahead, and the wheels turn (two screenshots 0.2 s apart differ at the rims).
  - Release the lock.
- [ ] **Step 5: Commit** — `feat(web): modern cars with paint, dusk reflections, turning wheels and headlight pools`

---

### Task 9: Dev hooks and browser tests

**Files:**
- Modify: `web/src/office/scene/Street.tsx` (`StreetState`), `web/src/office/OfficeMap.tsx`, `web/e2e/helpers.ts`, `web/e2e/office.spec.ts`

**Interfaces:**
- **`StreetState` gains `wind: number | null` and `wheels: number[]`.** `Street`'s frame step copies them from `drawn` (one frame late, which is fine). When the trees fall back, `wind` is `null`.
- **`__agentOfficeRenderInfo(): { calls: number; triangles: number }`.** This is dev-only, next to the other hooks in `OfficeMap.tsx`.
  - Set `gl.info.autoReset = false` once.
  - In a `useFrame` at priority −2, copy `gl.info.render.calls` and `.triangles` into a ref, then call `gl.info.reset()`. The hook returns the last whole frame, every pass included.
  - Delete it on unmount with the other hooks.
- **`helpers.ts`:** `StreetReading` gains `wind` and `wheels`, and `renderInfo(page)` is added. (`LookKind` already gained `trees` and `cars` in Task 5.)

- [ ] **Step 1: Write the browser tests** in `office.spec.ts`.
  - Inside `test.describe('the office look')`, add:
    - **`the trees and cars load`:** `settled.trees` and `settled.cars` poll to `'loaded'`, and `(await street(page)).cars` polls to 1 or more.
    - **`with the Draco decoder blocked, today's trees and cars stand in`:** route `**/draco/**` to abort. Then `settled.trees` and `settled.cars` are `'failed'`, `settled.tower` and `settled.props` are `'loaded'`, street `cars` is 1 or more, and `wind` is `null` (Review Focus 5).
    - **`with every look asset blocked, today's cars still drive`:** route `**/assets/office-look/**` to abort. Then `settled.cars` is `'failed'`, street `cars` is 1 or more, and `wind` is `null`.
    - **`under Reduce Motion the trees and wheels hold still`:** with the config default (`reduce`), once loaded, two `street(page)` readings 1 s apart have the same `wind` (and it equals 2, `FROZEN_T`) and the same `wheels`.
  - Inside `test.describe('the street, with motion')`, add:
    - **`trees sway and wheels turn`:** `wind` grows by more than 0.8 over about a second, and some `wheels[i]` changes.
    - **`switching Reduce Motion on stills trees and wheels at once`:** after `page.emulateMedia({ reducedMotion: 'reduce' })`, `wind` polls to 2, and two readings 0.5 s apart have the same `wheels` (Review Focus 2).
  - Change one existing test, as the plan's decisions section says. In "a street model that fails to load leaves the office working", change the route pattern to `/\/assets\/(kenney\/(car-kit|city-kit-roads|nature-kit)|office-look\/(tree|car)-)/`. Its assertions stay.
- [ ] **Step 2: Run the new tests and check they fail.** Holding the port lock, run `pnpm --filter @agent-office/web exec playwright test -g "trees|Draco|today's cars|wheels"`, then release it. Expected: FAIL, because `wind` and `wheels` are undefined.
- [ ] **Step 3: Implement** the hook fields and `__agentOfficeRenderInfo`.
- [ ] **Step 4: Run the whole suite.** Holding the port lock, run `pnpm test && pnpm typecheck && pnpm test:e2e`, then release it. Expected: all pass. That is today's 63 browser tests plus the 6 new ones.
- [ ] **Step 5: Commit** — `test(web): browser tests for the trees, cars, decoder fallback and Reduce Motion`

---

### Task 10: Speed check, README and manual check

**Files:**
- Modify: `README.md` (credit line), `art/blender/README.md` (already updated in Tasks 3 and 6; check it)
- Measurements and screenshots go to the workspace `previews/`, not committed.

- [ ] **Step 1: Speed check.** Use the method of spec 3 §10: headless Chromium, `--use-angle=metal`, 1440 × 900 at 2×, 40 agents across 5 departments, 3 working.
  - Measure 10 s in the building view, 10 s on the busiest floor, and the worst frame over 5 enter and leave cycles.
  - Read `__agentOfficeRenderInfo()` in the building view.
  - Hold the port lock. Check `uptime` first, and if another build's e2e run is going, wait for it.
  - Report the load average alongside the numbers.
  - Expected: 60 fps building and floor, at most 600 calls and at most 2.5 M triangles.
  - If it misses, apply the spec §7 steps in order, re-measure after each, and report each result.
- [ ] **Step 2: README.** Extend the root README's office-look credit line to name the trees and cars made by `art/blender/trees.py` and `cars.py`. Check that `art/blender/README.md` lists both scripts and the Draco and WebP export.
- [ ] **Step 3: Manual check (spec §9.3)** from GPU screenshots of the building view, close-ups of a grove, an avenue and a car, and the floor view:
  - trees read as distinct real species, with gentle sway;
  - cars read as modern, with reflections and glowing lights;
  - the lobby and first floor are partly hidden as expected, the doorway is clear, and floor clicks work;
  - note anything that misses.
- [ ] **Step 4: Run everything.** Holding the port lock, run `pnpm test && pnpm typecheck && pnpm test:e2e`, then release it. Expected: all pass.
- [ ] **Step 5: Commit** — `docs: credit the Blender trees and cars`
