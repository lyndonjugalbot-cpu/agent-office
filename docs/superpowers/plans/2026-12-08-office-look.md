# Office Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the live office the dusk look of the owner's reference render: a Blender-scripted glass tower, roof, glowing base and street props; lit-office windows that show floor status; bloom glow; an evening floor view; and a restyled interface.

**Architecture:** Blender Python scripts in `art/blender/` build `.glb` models and `.png` window pictures into `web/public/assets/office-look/`, and the output is committed. The app loads them with drei's `useGLTF` and `useTexture`. Each kind of asset sits behind its own error boundary and Suspense, and falls back to today's drawing. The new pure logic goes in `tower.ts`, `street.ts`, `lookState.ts` and `bloom.ts`, with unit tests. Bloom comes from `@react-three/postprocessing`, under a frame-rate governor.

**Tech Stack:** Blender 5.3 (headless, `bpy`), React 19, three ^0.187, @react-three/fiber 9, drei 10, @react-three/postprocessing, lucide-react, Tailwind v4, Vitest (node environment), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-office-look-design.md`

## Global Constraints

- The office stays live: the tower grows and shrinks with hiring, and traffic, agents and status keep working. Behaviour, layout, wording and accessible names do not change (spec §1, §7).
- Always dusk, in both the building view and the floor view (spec §2).
- No test, app build or dev server ever runs Blender. `pnpm art` is the only thing that runs it, and its output is committed (spec §8.1).
- `web/public/assets/office-look/` stays at 3 MB or less in total (spec §8.3).
- Each asset kind falls back to today's look on failure, and the office keeps working (spec §11).
- Under Reduce Motion, pulsing bands hold steady at emissive 1.6 (spec §5.2).
- Speed target: 60 fps on the owner's Mac with 40 agents (spec §10).
- New dependencies are only `@react-three/postprocessing` (with its `postprocessing` peer) and `lucide-react` (spec §9.1).
- The repo is public: no personal names, emails, private paths or keys in committed files. `build.sh` may name the standard macOS app path `/Applications/Blender.app`.
- Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands:
  - web unit tests: `pnpm --filter @agent-office/web test`
  - all unit tests: `pnpm test`
  - types: `pnpm typecheck`
  - browser tests: `pnpm test:e2e` (about 4 minutes)

## Plan rulings (where the spec left a gap or was inconsistent)

| # | Ruling | Why |
|---|---|---|
| P1 | Bays are 2.6 wide, spread evenly across each face. South and north have 7 at a pitch of 2.9 (centres `2.3 + 2.9k`). East and west have 5 at a pitch of 2.7 (centres `2.1 + 2.7k`). They are not centred in 3-tile segments. | With 3-tile segments, a 2.6 bay on the 15-tile face would run into the 0.6 corner rounding. The spread layout keeps every bay at least 0.8 from a corner. |
| P2 | The lobby's doors fill its middle south bay: centre x 11.0, 2.6 wide (x 9.7–12.3), which covers the entrance tile x 11–12. The canopy (3.6 wide) is centred on x 11.0. The props' doorway clear zone stays x 10–13. | The seven-bay layout puts the middle bay at 11.0, not 11.5. |
| P3 | The window pictures are not part of the `.glb`. The app draws them as planes at each south and east bay. The storey and lobby models carry a dark recess (material `recess`) behind those bays. `LOOK_PARTS` drops `interior` and adds `recess`. | Each bay needs its own picture, and each storey its own tint. Separate planes in the storey group get both, and also fade with the storey. |
| P4 | The dusk background is a full-screen `scene.background` texture (a radial gradient), not CSS behind a transparent canvas. The page's own background (body) is the same night gradient. | Bloom post-processing does not keep canvas transparency reliably. A scene background looks the same and always works. |
| P5 | There are 12 bollards, not "about 16": 4 at the lobby and 2 at each crossroads corner. | These are the spots that keep 0.8 or more from lamps, lights and trees and stay clear of walkers. |
| P6 | The dev hook `__agentOfficeLook()` also returns `bands: number[]`, each storey's current band emissive. | The browser tests need to read a band's pulse (spec §12.2). |
| P7 | The danger text colour is `#f87171`. The window wash keeps `#ef4444`. | `#ef4444` text on the glass surface is 4.0:1, under WCAG AA. Status meaning is unchanged. |
| P8 | Filled violet buttons use `accent-strong` `#7c3aed`. `accent` `#8b5cf6` is for borders, glow, rings and selection. | White on `#8b5cf6` is 4.2:1, under AA for small text. On `#7c3aed` it is 5.7:1. |
| P9 | There is no LICENSE file. The README says the building, street props and window pictures are made for this project by the scripts in `art/blender/`. | Spec §8.3 assumed a repo licence. |

## Review Focus

1. **Storey count changes while the look is loaded.** Hiring into a new department, or firing the last agent of one, adds or removes a storey module, moves the roof and updates `storeys`. Pinned by a browser test in Task 10.
2. **Only the window pictures fail.** The modules still load, the windows fall back to flat status panes, `fallback: true`, and the status colours still show. Pinned by a browser test in Task 10.
3. **Returning to a hidden tab.** The huge first frame delta must not count as slow, so bloom stays on. Pinned by a `bloom.test.ts` case in Task 9.
4. **A waiting floor at load under Reduce Motion.** The band is steady from its first frame and never pulses. Pinned by `bandGlow` cases in Task 5 and a browser test in Task 10.
5. **Glass and pictures stay inside the storey's fade.** Entering a floor fades its storey's band, glass and pictures with it, with nothing left floating. Pinned by a browser test in Task 10: in the floor view, all `bands` except the target's read 0 opacity.

---

## File map

| File | Task | Kind |
|---|---|---|
| `web/src/styles.css` | 1 | Theme tokens (§7.1) |
| `web/src/panels/TopBar.tsx`, `TeamList.tsx`, `web/src/office/FloorBar.tsx`, `web/src/office/Labels.tsx`, `web/src/App.tsx` | 1 | Restyle and icons |
| `web/test/contrast.test.ts` | 1 | New |
| every other `web/src/panels/*.tsx` | 2 | Restyle only |
| `art/blender/{dimensions.json,common.py,tower.py,build.sh,README.md}`, root `package.json` (`art` script) | 3 | New |
| `web/public/assets/office-look/{storey,lobby,roof}.glb` | 3 | Generated, committed |
| `web/test/glb.ts`, `web/test/office-look-assets.test.ts` | 3 (extended in 4) | New |
| `art/blender/{base.py,props.py,windows.py}`, the rest of `office-look/` | 4 | New and generated |
| `web/src/office/tower.ts`, `art.ts`, `lookState.ts`, `web/test/tower.test.ts`, `web/test/look-state.test.ts`, `web/test/dimensions.test.ts` | 5 | Pure |
| `web/src/office/scene/Tower.tsx` | 6 | Modules, pictures, status and fallback |
| `web/src/office/street.ts`, `web/test/street.test.ts`, `web/src/office/scene/Street.tsx` | 7 | Base, props and lamps |
| `web/src/office/scene/Lights.tsx`, `scene/Floor.tsx`, `scene/parts.ts`, `scene/Screens.tsx`, `models.tsx`, `scene/Backdrop.tsx` | 8 | Dusk and the floor mood |
| `web/src/office/bloom.ts`, `scene/Effects.tsx`, `web/test/bloom.test.ts` | 9 | Bloom |
| `web/src/office/OfficeMap.tsx`, `web/e2e/office.spec.ts`, `web/e2e/helpers.ts` | 10 | Dev hook and browser tests |
| `README.md` | 11 | Credits and the art command |

---

### Task 1: Shared style, icons, top bar, team list, floor bar and signs

**Files:**
- Modify: `web/src/styles.css`, `web/src/panels/TopBar.tsx`, `web/src/panels/TeamList.tsx`, `web/src/office/FloorBar.tsx`, `web/src/office/Labels.tsx` (the building-mode sign only), `web/src/App.tsx` (shell background only), `web/package.json`
- Test: `web/test/contrast.test.ts`

**Interfaces:**
- Produces: Tailwind theme colours `night`, `night-2`, `surface`, `line`, `ink`, `muted`, `accent`, `accent-strong`, `money`, `money-bg`, `warn`, `danger`, `sign`. Task 2 uses them as `bg-surface`, `border-line`, `text-muted` and so on.

- [ ] **Step 1: Add the dependency.** Run `pnpm --filter @agent-office/web add lucide-react`.

- [ ] **Step 2: Write the failing test** `web/test/contrast.test.ts`.
  - It reads `src/styles.css`, takes every `--color-<name>: <value>;` inside `@theme { … }`, and parses `#rrggbb` and `rgb(r g b / a)` values.
  - It composites alpha colours over `night`, then computes WCAG contrast.

  ```ts
  const pairs: Array<[fg: string, bg: string, min: number]> = [
    ['ink', 'night', 4.5], ['ink', 'surface', 4.5], ['muted', 'surface', 4.5],
    ['ink', 'accent-strong', 4.5], ['money', 'money-bg', 4.5],
    ['warn', 'surface', 4.5], ['danger', 'surface', 4.5], ['ink', 'sign', 4.5],
  ];
  it.each(pairs)('%s on %s meets %d:1', (fg, bg, min) => expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(min));
  it('defines every token', () => expect(Object.keys(tokens)).toEqual(expect.arrayContaining(
    ['night', 'night-2', 'surface', 'line', 'ink', 'muted', 'accent', 'accent-strong', 'money', 'money-bg', 'warn', 'danger', 'sign'])));
  ```

  Here `surface`, `line` and `money-bg` count as composited over `night`.

- [ ] **Step 3: Run it.** `pnpm --filter @agent-office/web test contrast`. Expected: FAIL (there are no tokens yet).

- [ ] **Step 4: Add the `@theme` block to `styles.css`** with exactly these values:
  - `night #0e0e1f`
  - `night-2 #17163a`
  - `surface rgb(255 255 255 / 0.06)`
  - `line rgb(255 255 255 / 0.10)`
  - `ink #f4f4fb`
  - `muted #a3a6c4`
  - `accent #8b5cf6`
  - `accent-strong #7c3aed`
  - `money #4ade80`
  - `money-bg rgb(20 83 45 / 0.6)`
  - `warn #f59e0b`
  - `danger #f87171`
  - `sign rgb(21 21 48 / 0.85)`

  The body background becomes `linear-gradient(160deg, #0e0e1f, #17163a)` and its text colour `ink`.

- [ ] **Step 5: Run it.** Expected: PASS.

- [ ] **Step 6: Restyle the components.**
  - **Pills.** Every top-bar and floor-bar control becomes a pill: `rounded-full border border-line bg-surface backdrop-blur-md px-3 py-1.5`, with a 16 px Lucide icon (`aria-hidden`).
  - **Top-bar icons:** Overview `LayoutGrid`, project select `Layers`, working count `Users`, approvals `Flag`, Projects `Folder`, Hire `UserPlus`, Settings `Settings`.
  - **Current view.** The current view (Overview while on the office screen) is `bg-accent-strong` with `shadow-[0_0_16px_rgba(139,92,246,0.55)]`.
  - **Cost.** The cost shows as a pill in `text-money bg-money-bg`.
  - **Floor-bar icons:** Building `Building2`, rotate `RotateCcw` and `RotateCw`, floor up and down `ChevronUp` and `ChevronDown`.
  - **Team rows** become cards: `rounded-xl border border-line bg-surface`, with the emoji in a 28 px circle, and the selected row `border-accent`.
  - **Building-mode floor signs:** `bg-sign rounded-full border-2` in the department colour, with `box-shadow: 0 0 12px <colour>` and white semibold text. When hovered, the glow grows to 20 px at full colour.
  - **Keep everything else.** Keep every `data-testid`, `aria-label`, text node and handler unchanged.

- [ ] **Step 7: Run the checks.** `pnpm test && pnpm typecheck && pnpm test:e2e`. Expected: all pass. The e2e count is unchanged.

- [ ] **Step 8: Commit.** `git commit -m "feat(web): dusk interface style, icons and glowing floor signs"`

### Task 2: Restyle the remaining panels

**Files:**
- Modify: `ActivityTab`, `AgentPanel`, `ApprovalCard`, `ApprovalsList`, `FolderBrowser`, `HiringScreen`, `HistoryTab`, `ProfileTab`, `ProjectsScreen`, `ReconnectingBanner`, `RosterCardView`, `SettingsPanel`, `SetupScreen`, `TaskTab` (all in `web/src/panels/`)

**Interfaces:**
- Consumes: Task 1's tokens.

- [ ] **Step 1: Swap the classes** in each file:
  - `slate` backgrounds become `bg-surface` / `bg-night-2`;
  - borders become `border-line`;
  - secondary text becomes `text-muted`;
  - primary buttons become `bg-accent-strong`, other buttons get the Task 1 pill style;
  - panels become `rounded-xl backdrop-blur-md`;
  - focus rings become `focus-visible:ring-2 ring-accent`;
  - red text becomes `text-danger`, amber text `text-warn`.

  Only `className` and `style` values may change. `git diff` must show no change to text, test ids, aria attributes, element types or handlers.

- [ ] **Step 2: Run the checks.** `pnpm test && pnpm typecheck && pnpm test:e2e`. Expected: all pass.

- [ ] **Step 3: Commit.** `git commit -m "feat(web): every panel in the dusk style"`

### Task 3: Blender pipeline and the tower modules

**Files:**
- Create:
  - `art/blender/dimensions.json`, `common.py`, `tower.py`, `build.sh`, `README.md`
  - `web/public/assets/office-look/storey.glb`, `lobby.glb`, `roof.glb`
  - `web/test/glb.ts`, `web/test/office-look-assets.test.ts`
- Modify: root `package.json` (`"art": "bash art/blender/build.sh"`)

**Interfaces:**
- Produces:
  - **The model files**, in glTF space: x is tile x, y is up, z is tile y. In Blender that is (x, −y, z) = app (x, z, y), and the exporter's +Y-up conversion does the rest.
  - **Origin.** Each model's origin is the storey's north-west corner at floor level. Every transform is applied before export.
  - **Material names** (exact):
    - `wall` (`#cfc9de`), `band`, `glass` (`#1e2a4a` at 35%), `frame` (`#2a2840`), `recess` (`#1a1830`);
    - `glow_warm` (emissive `#ffc27a`, strength 4);
    - roof: also `rooftop` (`#b9b3cc`) and `skylight_glass` (emissive `#ffd9a0`, strength 3).
  - **Test helpers** in `web/test/glb.ts`:
    - `readGlb(path: string): GltfJson` parses the JSON chunk;
    - `boundsOf(json): { min: [number, number, number]; max: [number, number, number] }` is the union of the `POSITION` accessors' min and max;
    - `materialNames(json): string[]`.

- [ ] **Step 1: Write `dimensions.json`:**

  ```json
  { "storey": { "w": 22, "h": 3, "d": 15 }, "bandH": 0.4, "bandProud": 0.05, "cornerR": 0.6,
    "bay": { "w": 2.6, "h": 2.0, "sill": 0.55, "setback": 0.35,
             "southNorth": { "count": 7, "pitch": 2.9, "first": 2.3 }, "eastWest": { "count": 5, "pitch": 2.7, "first": 2.1 } },
    "lobby": { "doorBay": 3, "canopy": { "w": 3.6, "out": 1.2, "h": 2.6 },
               "planters": [{ "x0": 8.6, "x1": 9.6 }, { "x0": 13.4, "x1": 14.4 }], "planterDepth": 0.6 },
    "roofModuleH": 1.5,
    "base": { "x": -24, "y": -24, "w": 70, "h": 70, "r": 3, "depth": 1.2 } }
  ```

- [ ] **Step 2: Write the failing test** `office-look-assets.test.ts` (tower part):

  ```ts
  const near = (a: number[], b: number[], tol = 0.06) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
  it('storey.glb fills the storey box', () => { const b = boundsOf(readGlb(LOOK('storey.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true); expect(near(b.max, [22, 3, 15])).toBe(true); });
  it('lobby.glb adds the canopy over the pavement', () => { const b = boundsOf(readGlb(LOOK('lobby.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true); expect(near(b.max, [22, 3, 16.2])).toBe(true); });
  it('roof.glb is roofModuleH tall', () => { const b = boundsOf(readGlb(LOOK('roof.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true); expect(near(b.max, [22, dims.roofModuleH, 15], 0.02)).toBe(true); });
  it.each([['storey.glb', ['wall', 'band', 'glass', 'frame', 'recess']], ['lobby.glb', ['wall', 'band', 'glass', 'frame', 'recess', 'glow_warm']],
           ['roof.glb', ['rooftop', 'glow_warm', 'skylight_glass']]])('%s names its parts', (f, names) =>
    expect(materialNames(readGlb(LOOK(f)))).toEqual(expect.arrayContaining(names)));
  ```

  `LOOK(f)` resolves `public/assets/office-look/<f>`. `dims` is the JSON.

- [ ] **Step 3: Run it.** Expected: FAIL (the files are missing).

- [ ] **Step 4: Write `common.py`.** It provides:
  - `reset()`;
  - `material(name, colour, emission=None, strength=0, alpha=1)`;
  - `rounded_box(...)`, using a bevel modifier with 4 segments on the vertical edges only;
  - `tile(x, y, h)`, which converts app coordinates to Blender (x, −y, h);
  - `export(path)`: select all, apply transforms and modifiers, then glTF GLB export with `export_apply=True`, `export_yup=True`, materials kept and no cameras or lights.

  It reads `dimensions.json` from its own directory. The output directory comes from the argument after `--`.

- [ ] **Step 5: Write `tower.py`.** It builds and exports three models.
  - **`storey.glb`:**
    - a rounded wall shell, 22 × 3 × 15 with `cornerR`;
    - the band slab round the base, `bandH` tall and `bandProud` out;
    - at each south and east bay (P1): a recess 2.6 × 2.0 × 0.4 deep cut into the wall, a frame 0.06 thick, and glass flush with the face;
    - at north and west bays: glass and a frame on the face, with no recess.
  - **`lobby.glb`:** the storey, plus:
    - glass doors (2.6 × 2.4 tall) in south bay 3 (P2);
    - a canopy 3.6 wide and 1.2 out at height 2.6, with a `glow_warm` strip underneath;
    - two `glow_warm` wall lights at x 9.4 and 12.6, height 2.0;
    - two planters (`dims.lobby.planters`, 0.6 deep, 0.5 tall, with shrub spheres in `#4f8a4a`).
  - **`roof.glb`:** the roof slab (0.4) and a rim (0.3 tall, 0.2 thick) with a `glow_warm` strip on its inner top edge. On the slab, from x 0 to 22 and z 0 to 15:
    - a skylight pyramid 5 × 3 at (11, 7);
    - three AC units 1.4 × 0.9 × 1.4 with dark fan discs, at (16, 3.5), (18, 3.5) and (17, 11);
    - two vent pipes at (4, 3) and (6, 12);
    - two planter boxes 2.5 × 0.8 with shrubs, at (3.5, 11) and (14, 12.5).

    The top of the tallest part is exactly `roofModuleH`.

- [ ] **Step 6: Write `build.sh`.**
  - It uses `BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}`.
  - If that is not executable, it exits 1 with `Blender not found: set BLENDER to the Blender executable`.
  - For each script in `tower.py base.py props.py windows.py` that exists, it runs `"$BLENDER" -b --factory-startup --python "$s" -- web/public/assets/office-look`.
  - It runs `set -euo pipefail` and works from the repo root.
- [ ] **Step 6b: Write `README.md`.** It says what each script makes, the Blender version (5.3), and how to re-run.

- [ ] **Step 7: Generate and test.** `pnpm art`, then the test. Expected: PASS.

- [ ] **Step 8: Look at the output.** Render a quick preview PNG of each model with a throwaway Blender call into the scratch or workspace folder, not the repo. Check:
  - the corners are rounded;
  - the bays sit evenly;
  - the canopy is over the door;
  - the roof plant is there.

- [ ] **Step 9: Commit.** `git commit -m "feat(art): Blender pipeline and the tower modules"` (the scripts, JSON, models, test and the root script).

### Task 4: Blender base, street props and window pictures

**Files:**
- Create:
  - `art/blender/base.py`, `props.py`, `windows.py`
  - `office-look/` outputs: `base.glb`, `bench.glb`, `bollard.glb`, `flower-bed-round.glb`, `flower-bed-long.glb`, `hedge.glb`, `rock-a.glb`, `rock-b.glb`, `lamp.glb`, `crossing.glb`, `office-a.png` to `office-d.png`, `reception-a.png`, `reception-b.png`
- Modify: `web/test/office-look-assets.test.ts`

**Interfaces:**
- Produces:
  - **Base.** `base.glb`'s origin is the world origin. Its top face is material `grass` (`#a9c8a0`), its sides `base_side` (`#1d1b33`), and its rim strip `glow_edge` (emissive `#8b5cf6`, strength 4, 0.15 tall, just under the top edge).
  - **Props** have their origin at the footprint centre on the ground. Their front faces +z (heading 0 = facing tile +y).
  - **Lamp.** `lamp.glb`'s arm reaches +z, and its head is `glow_warm`.
  - **Bollard.** `bollard.glb` has a `glow_warm` ring at the top.
  - **Crossing.** `crossing.glb` lies flat (y ≤ 0.01) over x −3..3 and z −1..1, with six white (`#f4f1e8`) bars 0.5 wide running along z, spaced 0.5 apart along x.

- [ ] **Step 1: Write the failing tests** (added to the asset test):

  ```ts
  it('base.glb is the rounded ground slab', () => { const b = boundsOf(readGlb(LOOK('base.glb')));
    expect(near(b.min, [-24, -1.2, -24])).toBe(true); expect(near(b.max, [46, 0, 46])).toBe(true);
    expect(materialNames(readGlb(LOOK('base.glb')))).toEqual(expect.arrayContaining(['grass', 'base_side', 'glow_edge'])); });
  it.each([['bench.glb', 0.8], ['bollard.glb', 0.7], ['lamp.glb', 2.6], ['hedge.glb', 0.7], ['flower-bed-round.glb', 0.5],
           ['flower-bed-long.glb', 0.5], ['rock-a.glb', 0.6], ['rock-b.glb', 0.6]])('%s stands on the ground, %d tall', (f, h) => {
    const b = boundsOf(readGlb(LOOK(f))); expect(b.min[1]).toBeCloseTo(0, 2); expect(b.max[1]).toBeCloseTo(h, 1); });
  it('crossing.glb is flat paint 6 x 2', () => { const b = boundsOf(readGlb(LOOK('crossing.glb')));
    expect(b.max[1]).toBeLessThanOrEqual(0.01); expect(near([b.min[0], b.max[0], b.min[2], b.max[2]], [-3, 3, -1, 1])).toBe(true); });
  it('lamp and bollard glow', () => ['lamp.glb', 'bollard.glb'].forEach((f) => expect(materialNames(readGlb(LOOK(f)))).toContain('glow_warm')));
  it.each(['office-a', 'office-b', 'office-c', 'office-d', 'reception-a', 'reception-b'])('%s.png is 512 x 384', (n) =>
    expect(pngSize(LOOK(`${n}.png`))).toEqual({ w: 512, h: 384 }));
  it('the folder is at most 3 MB', () => expect(folderBytes(LOOK(''))).toBeLessThanOrEqual(3 * 1024 * 1024));
  ```

  Add `pngSize(path)` to `glb.ts`: it reads the IHDR width and height at bytes 16–23. Add `folderBytes(dir)` too.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Write `base.py`** from `dims.base`: a rounded slab with `r`, from depth 0 down to −`depth`, plus the rim strip.

- [ ] **Step 4: Write `props.py`.** Low-poly, bevelled and stylised like the reference:
  - **bench:** 1.6 × 0.6, with wood seat and back on dark legs;
  - **bollard:** radius 0.09, 0.7 tall, dark, with a glowing ring;
  - **flower beds:** a round one (radius 0.9) and a long one (2.4 × 0.8), each a 0.25 stone kerb with a leafy fill and pink (`#e879b8`) and purple (`#a78bfa`) flower dots;
  - **hedge:** 1 × 0.6 × 0.7, rounded;
  - **rocks:** two variants, about 0.6, grey;
  - **lamp:** 2.6 tall, curved arm, warm head;
  - **crossing:** as above.

- [ ] **Step 5: Write `windows.py`.** It uses EEVEE at 512 × 384 and saves an 8-bit RGB PNG with compression 90.
  - **The room.** A small room 3.0 × 2.3 × 2.0 deep, with a dark navy back wall (`#22203f`) and a warm ceiling light pool. The camera looks in through the front, the bay's aspect is 2.6:2.0, and the scene is cropped to it.
  - **Furniture** comes from `web/public/assets/kenney/furniture-kit/*.glb`, imported with `bpy.ops.import_scene.gltf`. Variants:
    - **a:** desk, chair, screen (emissive), plant;
    - **b:** two desks side by side, chairs, two screens;
    - **c:** corner desk, chair, screen, plant;
    - **d:** sofa, plant, screen on the back wall.
  - **Receptions:** **reception-a** is the corner desk with a plant pair; **reception-b** is the sofa with a coffee machine on a counter.
  - **Colour.** Warm key light `#ffcf99`; the screens glow cyan-white.

- [ ] **Step 6: Generate and test.** `pnpm art`, then the tests. Expected: PASS, and the folder is at most 3 MB. If it is over, lower the PNG size first.

- [ ] **Step 7: Look at the output.** Preview each model and picture. The pictures must read as lit offices at small size.

- [ ] **Step 8: Commit.** `git commit -m "feat(art): street base, props and lit-office window pictures"`

### Task 5: Pure look logic

**Files:**
- Create: `web/src/office/lookState.ts`; tests `web/test/look-state.test.ts` and `web/test/dimensions.test.ts`
- Modify: `web/src/office/tower.ts`, `web/src/office/art.ts`, `web/test/tower.test.ts`, and any `camera.test.ts` / `hit.test.ts` numbers that depend on `towerHeight`

**Interfaces:**
- Produces, in `tower.ts`:
  - `ROOF_MODULE_H = 1.5`
  - `towerHeight(count) = count * STOREY_H + ROOF_MODULE_H` (replaces the `ROOF_H + EDGE_H` form)
  - `BAY = { w: 2.6, h: 2.0, sill: 0.55, setback: 0.35 }`
  - `type BayFace = 'south' | 'east' | 'north' | 'west'`
  - `interface Bay { face: BayFace; index: number; along: number }`
  - `towerBays(): Bay[]` gives one storey's 24 bays (P1). `along` runs from the west end (south and north faces) or the north end (east and west faces).
  - `type Picture = 'office-a' | 'office-b' | 'office-c' | 'office-d' | 'reception-a' | 'reception-b'`
  - `bayPicture(storey: number, face: 'south' | 'east', index: number): Picture`
  - `interface WindowLook { brightness: number; wash: string | null; washAmount: number }`
  - `windowLook(state: WindowState): WindowLook`
  - `bandGlow(state: WindowState, tMs: number, reduced: boolean): number`
  - `BAND_HOVER = 1.5`
- Produces, in `art.ts`:
  - `LOOK`: a record from file stem to `/assets/office-look/<file>`, covering every Task 3 and Task 4 file;
  - `LOOK_PARTS = { wall: 'wall', band: 'band', glass: 'glass', frame: 'frame', recess: 'recess', glowWarm: 'glow_warm', glowEdge: 'glow_edge', grass: 'grass' } as const`.
- Produces, in `lookState.ts`:
  - `type LookKind = 'tower' | 'windows' | 'base' | 'props'`
  - `type Settle = 'loading' | 'loaded' | 'failed'`
  - `interface LookState { settled: Record<LookKind, Settle>; bloom: boolean; storeys: number; bands: number[] }`
  - `newLookState(): LookState` (all `loading`, bloom true, 0, [])
  - `lookReading(s: LookState): { loaded: boolean; fallback: boolean; bloom: boolean; storeys: number; bands: number[] }`, where `loaded` = no kind is `loading`, and `fallback` = some kind `failed`.

- [ ] **Step 1: Write the failing tests:**

  ```ts
  // dimensions.test.ts
  it('the Blender dimensions match the app', () => {
    expect(dims.storey).toEqual({ w: FLOOR_W, h: STOREY_H, d: FLOOR_D }); expect(dims.bandH).toBe(BAND_H);
    expect(dims.roofModuleH).toBe(ROOF_MODULE_H); expect(dims.base).toMatchObject(GROUND);
    expect([dims.bay.w, dims.bay.h, dims.bay.sill, dims.bay.setback]).toEqual([BAY.w, BAY.h, BAY.sill, BAY.setback]); });
  it('towerBays follows the dimensions and keeps clear of the corners', () => { const b = towerBays();
    expect(b.filter((x) => x.face === 'south').map((x) => x.along)).toEqual([2.3, 5.2, 8.1, 11, 13.9, 16.8, 19.7].map(expect.closeTo));
    expect(b.filter((x) => x.face === 'east').map((x) => x.along)).toEqual([2.1, 4.8, 7.5, 10.2, 12.9].map(expect.closeTo));
    for (const x of b) { const len = x.face === 'south' || x.face === 'north' ? 22 : 15;
      expect(x.along - BAY.w / 2).toBeGreaterThanOrEqual(dims.cornerR + 0.2); expect(x.along + BAY.w / 2).toBeLessThanOrEqual(len - dims.cornerR - 0.2); } });
  // tower.test.ts
  it('towerHeight includes the roof module', () => expect(towerHeight(6)).toBeCloseTo(19.5));
  it('bayPicture is fixed, differs from its neighbour, and receptions only on the lobby', () => {
    for (let s = 0; s < 14; s++) for (const f of ['south', 'east'] as const) for (let i = 0; i < 7; i++) {
      const p = bayPicture(s, f, i); expect(bayPicture(s, f, i)).toBe(p);
      if (i > 0) expect(bayPicture(s, f, i - 1)).not.toBe(p);
      expect(p.startsWith('reception')).toBe(s === 0); } });
  it('windowLook matches the spec', () => {
    expect(windowLook('idle')).toEqual({ brightness: 0.35, wash: null, washAmount: 0 });
    expect(windowLook('working')).toEqual({ brightness: 1, wash: null, washAmount: 0 });
    expect(windowLook('waiting')).toEqual({ brightness: 1, wash: '#f59e0b', washAmount: 0.45 });
    expect(windowLook('alert')).toEqual({ brightness: 1, wash: '#ef4444', washAmount: 0.45 }); });
  it('bandGlow pulses 1.0 to 2.2 over 2 s, steady otherwise', () => {
    expect(bandGlow('working', 500, false)).toBe(1); expect(bandGlow('idle', 500, false)).toBe(1);
    expect(bandGlow('waiting', 0, false)).toBeCloseTo(1); expect(bandGlow('waiting', 1000, false)).toBeCloseTo(2.2);
    expect(bandGlow('alert', 2000, false)).toBeCloseTo(1);
    for (const t of [0, 300, 1000, 1700]) { expect(bandGlow('waiting', t, true)).toBe(1.6); expect(bandGlow('alert', t, true)).toBe(1.6); } });
  it('every LOOK file exists', () => Object.values(LOOK).forEach((url) => expect(existsSync(`public${url}`)).toBe(true)));
  // look-state.test.ts
  it('is loaded once nothing is loading, and fallback once anything failed', () => { const s = newLookState();
    expect(lookReading(s).loaded).toBe(false);
    s.settled = { tower: 'loaded', windows: 'failed', base: 'loaded', props: 'loaded' };
    expect(lookReading(s)).toMatchObject({ loaded: true, fallback: true }); });
  ```

  `dims` is read with `fs` from `../../art/blender/dimensions.json`. The pulse is `1 + 1.2 * (0.5 - 0.5 * cos(2π t / 2000))`.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement it** in `tower.ts`, `art.ts` and `lookState.ts` with the interfaces above. `bayPicture` works like this:
  - **Lobby (storey 0):** `index % 2 ? 'reception-b' : 'reception-a'`.
  - **Other storeys:** the offices `['office-a', 'office-b', 'office-c', 'office-d'][(index + 2 * storey + (face === 'east' ? 1 : 0)) % 4]`.

  Keep `towerWindows`, `WINDOW_W/H/SILL` and `WINDOW_COLOURS` for the fallback.

- [ ] **Step 4: Update dependent numbers.** Update every existing test number that depends on `towerHeight`: `tower.test.ts` 18.7 becomes 19.5, and the `towerHeight(1)` case. Do not loosen any framing assertion: the camera tests must still pass for 1 to 12 storeys.

- [ ] **Step 5: Run the checks.** `pnpm --filter @agent-office/web test && pnpm typecheck`. Expected: PASS.

- [ ] **Step 6: Commit.** `git commit -m "feat(web): bays, window looks, band glow and look state"`

### Task 6: The tower on the modules

**Files:**
- Modify: `web/src/office/scene/Tower.tsx`, `web/src/office/OfficeMap.tsx` (pass `lookRef`)

**Interfaces:**
- Consumes: Task 5's `towerBays`, `bayPicture`, `windowLook`, `bandGlow`, `BAND_HOVER`, `BAY`, `ROOF_MODULE_H`, `LOOK`, `LOOK_PARTS`, `LookState`.
- Produces: `TowerProps` gains `lookRef: { current: LookState }`. `OfficeMap` creates it with `newLookState()` in a ref and passes the same ref to `Street` (Task 7) and `Effects` (Task 9).

- [ ] **Step 1: Keep today's drawing.** Move today's `Storey` and roof drawing, unchanged, into `PlainTower` in the same file. It becomes the fallback.

- [ ] **Step 2: Build `LookTower`.** It loads `storey`, `lobby` and `roof` with `useGLTF`.
  - **Storeys.** Each storey clones the lobby (index 0) or storey scene. The clone shares geometry.
  - **Band.** The clone's `band` mesh gets its own `MeshStandardMaterial`: colour and emissive set to the department colour (via `normaliseColour`), `toneMapped: false`.
  - **Glow and edge.** `glow_warm` and `glow_edge` materials get `toneMapped = false`.
  - **Every frame**, the storey does what `Storey` does today (position, raise, fade with `setOpacity`). It also sets the band's `emissiveIntensity` to `bandGlow(state, now, prefersReducedMotion()) * (hovered ? BAND_HOVER : 1)`, and writes that value to `lookRef.current.bands[index]`.
  - **Roof.** `roof.glb` sits at `storeyBase(count)`, raised and faded as today.

- [ ] **Step 3: Draw `WindowPictures`.** Do this inside each storey group, in its own boundary and Suspense (kind `windows`).
  - **Planes.** One `PlaneGeometry(BAY.w, BAY.h)` per south and east bay. Each sits at the bay centre: height `BAY.sill + BAY.h / 2`, and `BAY.setback` inside the face. South planes face +z; east planes face +x (yaw π/2).
  - **Textures.** They come from `useTexture` (`LOOK` pngs, sRGB). The storey has one `MeshBasicMaterial` per picture it uses, with `toneMapped: false`.
  - **Status.** Each frame, the material's colour moves toward `white × brightness` mixed with `wash` at `washAmount`, fading over `WINDOW_FADE_MS` as today's fade does.
  - **Fallback.** If the pictures fail, draw flat `WINDOW_COLOURS` panes at the same bay positions and sizes. Set `settled.windows` to `failed`.

- [ ] **Step 4: Wire the tower boundaries.** `Tower` renders `LookTower` inside a boundary and Suspense (kind `tower`), with `PlainTower` as both the Suspense fallback and the error fallback.
  - On success, set `settled.tower = 'loaded'`; on failure, `'failed'`.
  - Set `lookRef.current.storeys = floors.length` each render.
  - The boundary pattern is spec 2's `Kind` in `Street.tsx`. Move it to `scene/Kind.tsx` and import it from both files.

- [ ] **Step 5: Run the checks.** `pnpm test && pnpm typecheck && pnpm test:e2e`. Expected: all pass. The existing status browser test still reads `data-windows`.

- [ ] **Step 6: Look at it.** Run the throwaway stack (see the Task 11 note), screenshot the building view, and compare it with the reference description: glass bays with offices, bands in department colours, the canopy, and the roof plant.

- [ ] **Step 7: Commit.** `git commit -m "feat(web): the tower is built from the Blender modules, with lit-office windows"`

### Task 7: Base and street props

**Files:**
- Modify: `web/src/office/street.ts`, `web/test/street.test.ts`, `web/src/office/scene/Street.tsx`

**Interfaces:**
- Produces, in `street.ts`:
  - `type LookPropKind = 'bench' | 'bollard' | 'flowerBedRound' | 'flowerBedLong' | 'hedge' | 'rockA' | 'rockB' | 'crossing'`
  - `interface LookProp { kind: LookPropKind; x: number; y: number; yaw: number }`
  - `lookProps(): readonly LookProp[]`, with exactly the positions below (heading 0 faces +y; −π/2 faces west).

  | Kind | Positions (x, y, yaw) |
  |---|---|
  | bench | (−6, 12.5, 0), (−18, 12.5, 0), (−8, 27.5, π), (12, 27.5, π), (34.5, 0, −π/2), (34.5, 31, −π/2) |
  | flowerBedRound | (−3, 11, 0), (2, 28, 0), (36, 10, 0) |
  | flowerBedLong | (−12, 12.5, 0), (−18, 28, 0), (38, 27.5, 0) |
  | hedge | y 13 at x −22.5, −21.5 (yaw 0); y 27 at x 16.5, 17.5, 18.5, 19.5 (yaw 0); x 34 at y −16.5, −15.5, −14.5 (yaw π/2); x 44 at y 28.5, 29.5, 30.5, 31.5 (yaw π/2) |
  | rockA | (−20, 2, 0), (10, −6, 0), (−4, 40, 0) |
  | rockB | (−19.2, 2.7, 0), (35, −20, 0), (43, 40, 0) |
  | bollard | (6, 16.85), (9.3, 16.85), (13.7, 16.85), (17, 16.85), (22.2, 16.85), (23.85, 15.2), (31.8, 16.85), (30.15, 15.2), (22.2, 23.15), (23.85, 24.8), (31.8, 23.15), (30.15, 24.8), all yaw 0 |
  | crossing | (27, 16, 0), (27, 24, 0), (23, 20, π/2), (31, 20, π/2) |

- [ ] **Step 1: Write the failing tests** in `street.test.ts`:

  ```ts
  const LAND = ['bench', 'flowerBedRound', 'flowerBedLong', 'hedge', 'rockA', 'rockB'];
  it('land props keep 2+ tiles from roads and pavements, 1.5+ from trees, and out of the tower', () => {
    for (const p of lookProps().filter((p) => LAND.includes(p.kind))) {
      expect(Math.min(...[FRONT_ROAD, SIDE_ROAD, ...PAVEMENTS].map((r) => distToRect(p, r)))).toBeGreaterThanOrEqual(2);
      expect(Math.min(...TREE_CLUSTERS.map((t) => Math.hypot(p.x - t.x, p.y - t.y)))).toBeGreaterThanOrEqual(1.5);
      expect(p.x >= -1 && p.x <= 23 && p.y >= -1 && p.y <= 16).toBe(false);
      expect(insideBase(p, 1)).toBe(true); } });
  it('land props of different groups keep 1.5 apart', () => { /* every pair whose groups differ; rockA and rockB are one group, hedges are one group */ });
  it('bollards stand on a pavement, clear of the doorway, routes and other street furniture', () => {
    for (const b of lookProps().filter((p) => p.kind === 'bollard')) {
      expect(PAVEMENTS.some((r) => distToRect(b, r) === 0)).toBe(true);
      expect(b.y > 15 && b.y < 17 && b.x >= 10 && b.x <= 13).toBe(false);
      expect(minDistToRoutes(b)).toBeGreaterThanOrEqual(0.8);
      expect(Math.min(...streetProps().map((s) => Math.hypot(b.x - s.x, b.y - s.y)))).toBeGreaterThanOrEqual(0.8); } });
  it('crossings lie on road just outside the crossroads, one per arm', () => { /* each centre is inside FRONT_ROAD or SIDE_ROAD and not inside CROSSROADS */ });
  ```

  The helpers `distToRect`, `insideBase` (base rect inset by the margin, with the corner radius 3 respected) and `minDistToRoutes` (to the `PERSON_ROUTES` polylines) live in the test file.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement `lookProps()`** with the table.

- [ ] **Step 4: Run them.** Expected: PASS. If a listed position fails a rule, correct the coordinate in the table, the code and the ledger together.

- [ ] **Step 5: Update `Street.tsx`.**
  - **Base.** It draws `base.glb` (kind `base`, `glow_edge` with `toneMapped = false`). When the base is loaded, `Ground` skips its grass, because the base's top is the grass. Otherwise `Ground` draws as today.
  - **Props.** It draws each look-prop kind instanced per mesh, using today's `Instanced` pattern (kind `props`).
  - **Lamps.** Lamps use `lamp.glb` at the existing lamp spots, with the forward yaw 0. If it fails, they fall back to today's square lamp.
  - **State.** Set `lookRef.current.settled.base` and `.props`.
  - **Fading.** Everything fades with the street, as today.

- [ ] **Step 6: Run the checks.** `pnpm test && pnpm typecheck && pnpm test:e2e`. Expected: all pass.

- [ ] **Step 7: Commit.** `git commit -m "feat(web): the street stands on a glowing base with benches, beds, bollards and crossings"`

### Task 8: Dusk lighting and the evening floor

**Files:**
- Create: `web/src/office/scene/Backdrop.tsx`
- Modify: `web/src/office/scene/Lights.tsx`, `scene/parts.ts`, `scene/Floor.tsx`, `scene/Screens.tsx`, `web/src/office/models.tsx`, `web/src/office/OfficeMap.tsx`, `web/test/floor-parts.test.ts`

**Interfaces:**
- Produces: `FloorParts` gains `pools: Placed[]` and `accent: string`.
  - In department floors, `pools` holds each desk centre plus the break corner's centre.
  - In the lobby, it holds the hiring desk, the project board and each sofa centre.
  - `accent` is `normaliseColour(floor.color, FALLBACK_COLOUR)`.
- Produces: `Lights` gains `mode: 'building' | 'floor'`.

- [ ] **Step 1: Write the failing tests** in `floor-parts.test.ts`: `pools` has `desks + 1` entries on a department floor, the last at the break corner's centre. On the lobby it has `2 + sofas`. `accent` equals the normalised floor colour.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement it in `parts.ts`.** Expected: PASS.

- [ ] **Step 4: Change the lights.** The ambient light is replaced:

  | Mode | Hemisphere (sky / ground / intensity) | Moon (colour / intensity) |
  |---|---|---|
  | building | `#6f6fb8` / `#ff9e6b` / 0.9 | `#c7d2fe` / 1.2 |
  | floor | `#c9c6ff` / `#ffc89a` / 1.1 | `#e0e4ff` / 1.5 |

  - **Unchanged.** The direction and shadows stay the same.
  - **Which mode.** `OfficeMap` passes `mode = towerShown ? 'building' : 'floor'`.
  - **The limit.** The floor mode is about 82% of today's 1.2 + 2.0, which keeps within spec §6's 25% limit. If tuning lowers it, it must stay at 75% or more.

- [ ] **Step 5: Add the backdrop.** `Backdrop` sets `scene.background` to a 512² `CanvasTexture` (sRGB): a radial gradient from `#2a1f5c` at the centre through `#17163a` to `#0e0e1f`, centred 40% from the top (P4). It is disposed on unmount.

- [ ] **Step 6: The floor mood in `Floor.tsx`:**
  - **Edge glow.** Four strips, 0.08 tall and 0.05 outside the floor's outer rect at its base. They use a `MeshStandardMaterial` with emissive `accent`, intensity 1.2, `toneMapped: false`.
  - **Light pools.** One instanced plane, 2.5 × 2.5, at each of `pools`, at y 0.01. It uses a radial-gradient `CanvasTexture` (`#ffcf99` to transparent), with `AdditiveBlending`, `depthWrite: false` and opacity 0.55.
  - **Fading.** Both fade with the floor's contents.

- [ ] **Step 7: Screens and agents.**
  - **Screens.** In `Screens.tsx`, the screen material becomes `toneMapped={false}`.
  - **Agents.** In `models.tsx` `cloneCharacter`, each cloned material gets `emissiveMap = map`, `emissive = #ffffff` and `emissiveIntensity = 0.15`.

- [ ] **Step 8: Run the checks.** `pnpm test && pnpm typecheck && pnpm test:e2e`. Expected: all pass. Take screenshots of both views. In the floor screenshot, agents must be clearly visible.

- [ ] **Step 9: Commit.** `git commit -m "feat(web): dusk lights, backdrop and the evening floor"`

### Task 9: Bloom and its governor

**Files:**
- Create: `web/src/office/bloom.ts`, `web/src/office/scene/Effects.tsx`, `web/test/bloom.test.ts`
- Modify: `web/package.json`, `web/src/office/OfficeMap.tsx`

**Interfaces:**
- Produces:
  - `interface Governor { on: boolean; start: number | null; frames: number; low: number }`
  - `newGovernor(): Governor`
  - `tickGovernor(g: Governor, nowMs: number, deltaMs: number, skip: boolean): Governor`
  - `BLOOM = { threshold: 0.9, intensity: 0.8, windowMs: 2000, minFps: 50, lowWindows: 2, gapMs: 500 }`

- [ ] **Step 1: Write the failing tests** `bloom.test.ts`:

  ```ts
  const run = (g: Governor, fps: number, ms: number, t0: number, skip = false) => { let t = t0;
    for (const dt = 1000 / fps; t < t0 + ms; t += dt) g = tickGovernor(g, t, dt, skip); return [g, t] as const; };
  it('switches off after two low windows in a row', () => { let [g, t] = run(newGovernor(), 40, 2100, 0); expect(g.on).toBe(true);
    [g] = run(g, 40, 2100, t); expect(g.on).toBe(false); });
  it('a good window resets the streak', () => { let [g, t] = run(newGovernor(), 40, 2100, 0); [g, t] = run(g, 60, 2100, t);
    [g] = run(g, 40, 2100, t); expect(g.on).toBe(true); });
  it('ignores glides', () => { let [g] = run(newGovernor(), 20, 8000, 0, true); expect(g.on).toBe(true); });
  it('ignores the gap after a hidden tab', () => { let g = newGovernor(); let t: number; [g, t] = run(g, 60, 1000, 0);
    g = tickGovernor(g, t + 30000, 30000, false); [g] = run(g, 60, 4200, t + 30000); expect(g.on).toBe(true); });
  it('never turns back on', () => { let [g, t] = run(newGovernor(), 30, 4300, 0); [g] = run(g, 120, 10000, t); expect(g.on).toBe(false); });
  ```

  The rules:
  - A delta over `gapMs`, or `skip`, throws away the current window (`start = null`).
  - A window closes after `windowMs`. If its average fps is under `minFps`, `low` goes up by one; otherwise `low` resets to 0.
  - When `low` reaches `lowWindows`, `on` becomes false.
  - `on` never goes back to true.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement `bloom.ts`.** Expected: PASS.

- [ ] **Step 4: Add the libraries.** Run `pnpm --filter @agent-office/web add @react-three/postprocessing postprocessing`. Use the versions whose peer ranges accept React 19, R3F 9 and three ^0.187.

- [ ] **Step 5: Write `Effects`.** Props: `lookRef` and `movingRef: { current: boolean }`.
  - **The effect.** `<EffectComposer>` with `<Bloom luminanceThreshold={0.9} intensity={0.8} mipmapBlur resolutionScale={0.5} />`, rendered only while the governor is on.
  - **The governor.** A `useFrame` ticks it with `skip = movingRef.current`, and writes `lookRef.current.bloom`.
  - **Mounting.** `OfficeMap` mounts it last inside the Canvas. `movingRef` mirrors the camera's moving flag, which is the same source as `__agentOfficeCamera().moving`.
  - **Failure.** If postprocessing fails, a boundary drops it and sets `bloom: false`.

- [ ] **Step 6: Run the checks.** `pnpm test && pnpm typecheck && pnpm test:e2e`. Expected: all pass. Screenshot both views: bands, windows, lamps, skylight and the base edge glow.

- [ ] **Step 7: Commit.** `git commit -m "feat(web): bloom glow that steps aside when frames drop"`

### Task 10: Dev hook and browser tests

**Files:**
- Modify: `web/src/office/OfficeMap.tsx`, `web/e2e/helpers.ts`, `web/e2e/office.spec.ts`

**Interfaces:**
- Produces: `window.__agentOfficeLook = () => lookReading(lookRef.current)`, removed on unmount like the other hooks. Also `look(page)` in `helpers.ts`, which polls until the hook exists.

- [ ] **Step 1: Write the browser tests:**
  - **The look loads.** In the building view, `look` reaches `{ loaded: true, fallback: false }`. `storeys` equals the number of floor signs, and `bloom` is true.
  - **Status shows.** Reuse the existing waiting-approval flow. While the sign reads `data-windows="waiting"`, two `bands` readings of that storey 500 ms apart differ, and both are within [1.0, 2.2 × 1.5].
  - **Reduce Motion.** With `page.emulateMedia({ reducedMotion: 'reduce' })` and a waiting floor, two readings 1 s apart are equal to 1.6 (or 2.4 while hovered; keep the mouse off the tower).
  - **Everything blocked.** Abort `/assets/office-look/` requests. `fallback: true`, the tower shows (a sign is visible), a floor can be entered and left, and the Team list works.
  - **Only the pictures blocked** (Review Focus 2). Abort `/assets/office-look/.*\.png`. `fallback: true`, the floor signs still show `data-windows`, and `loaded: true`.
  - **The tower grows** (Review Focus 1). Hire an agent of a department with no floor; `storeys` goes up by 1. Fire them; it goes back down.
  - **Fading with the storey** (Review Focus 5). Enter a floor; once the camera has stopped, the street opacity is 0 and the tower's other storeys are not drawn. Use the existing camera and street hooks; no new hook is needed.

- [ ] **Step 2: Run them.** `pnpm test:e2e`. Expected: every new test passes, and all 55 existing tests still pass.

- [ ] **Step 3: Commit.** `git commit -m "test(web): the office look loads, shows status and falls back"`

### Task 11: Speed, README and the look check

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Measure.** Measure as in spec 2 §8, using a throwaway Playwright script kept in the plan workspace, not the repo:
  - headless Chromium (ANGLE Metal), 1440 × 900 @2×, 40 agents across 5 departments, 3 working;
  - 10 s in the building view, 10 s on the busiest floor, and the worst frame over 5 enter/leave cycles;
  - report fps, the worst frame and whether bloom stayed on.

  If the building view misses 60 fps, apply spec §10's steps in order, one commit each, and report each result.

- [ ] **Step 2: Update the README.**
  - **Credits.** Add a line: "The building, street props and window pictures are made for this project by the Blender scripts in `art/blender/` (`pnpm art`, Blender 5.3)."
  - **Description.** In the first paragraph, mention the dusk look.

- [ ] **Step 3: The look check.** Use a throwaway stack: a temporary `AGENT_OFFICE_HOME`, the fixture roster copied into a temp git repo as `AGENT_OFFICE_ROSTER_URL=file://…`, `AGENT_OFFICE_ENGINE=fake` and `AGENT_OFFICE_FAKE_SCRIPT=web/e2e/fake-script.json`. Hire 5 agents across departments and screenshot the building view, a floor view, the hiring screen and settings. These go to the owner with the PR for comparison with their reference.

- [ ] **Step 4: Run the checks.** `pnpm test && pnpm typecheck && pnpm test:e2e`. Expected: all pass.

- [ ] **Step 5: Commit.** `git commit -m "docs: the office look and how its art is made"`
