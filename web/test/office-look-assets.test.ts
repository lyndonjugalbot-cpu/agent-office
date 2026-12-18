import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { INTERIOR, type InteriorName } from '../src/office/art';
import { boundsOf, dracoAttributes, folderBytes, type GltfJson, materialNames, meshBoundsByNode, pngSize, readGlb, triangles } from './glb';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOOK = (f: string): string => join(WEB, 'public', 'assets', 'office-look', f);
const dims = JSON.parse(readFileSync(join(WEB, '..', 'art', 'blender', 'dimensions.json'), 'utf8')) as {
  roofModuleH: number;
  trees: Record<string, { h: number; crown: number; crownBase: number }>;
  cars: { wheelR: number } & Record<string, unknown>;
};

const SPECIES = ['plane', 'oak', 'birch', 'pine', 'maple'] as const;
const TREE_FILES = SPECIES.flatMap((s) => [`tree-${s}-a.glb`, `tree-${s}-b.glb`]);

const near = (a: number[], b: number[], tol = 0.06) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

/** A car's bounds: each node's mesh bounds moved by the node's translation (the axles carry theirs), unioned. */
function carBounds(json: GltfJson): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const n of json.nodes ?? []) {
    if (n.mesh === undefined || n.name === undefined) continue;
    const b = meshBoundsByNode(json, n.name);
    const t = n.translation ?? [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b.min[i] + t[i]);
      max[i] = Math.max(max[i], b.max[i] + t[i]);
    }
  }
  return { min, max };
}

describe('the tower modules (Garden stack)', () => {
  it('storey.glb fills the storey box: walls, slab and hanging plants', () => {
    const b = boundsOf(readGlb(LOOK('storey.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true);
    expect(near(b.max, [22, 3, 15])).toBe(true);
  });
  it('lobby.glb keeps inside the storey box', () => {
    const b = boundsOf(readGlb(LOOK('lobby.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true);
    expect(near(b.max, [22, 3, 15])).toBe(true);
  });
  it('roof.glb stands on the slab, inside the outline, its sign posts at most 3 up', () => {
    const b = boundsOf(readGlb(LOOK('roof.glb')));
    expect(b.min[1]).toBeCloseTo(0, 2);
    expect(b.max[1]).toBeLessThanOrEqual(dims.roofModuleH + 1.5 + 0.01);
    expect(b.min[0]).toBeGreaterThanOrEqual(0);
    expect(b.min[2]).toBeGreaterThanOrEqual(0);
    expect(b.max[0]).toBeLessThanOrEqual(22);
    expect(b.max[2]).toBeLessThanOrEqual(15);
  });
  it.each([
    ['storey.glb', ['wall', 'trim', 'slab_top', 'glass', 'frame', 'recess', 'plants']],
    ['lobby.glb', ['wall', 'trim', 'slab_top', 'glass', 'frame', 'recess', 'plants', 'pillar', 'glow_warm']],
    ['roof.glb', ['glow_warm', 'helipad', 'lawn']],
  ])('%s names its parts, with no band', (f, names) => {
    const m = materialNames(readGlb(LOOK(f)));
    expect(m).toEqual(expect.arrayContaining(names));
    expect(m).not.toContain('band');
  });
  it.each(['storey.glb', 'lobby.glb', 'roof.glb'])('%s is at most 400 KB and 20,000 triangles', (f) => {
    expect(statSync(LOOK(f)).size).toBeLessThanOrEqual(400 * 1024);
    expect(triangles(readGlb(LOOK(f)))).toBeLessThanOrEqual(20_000);
  });
});

describe('the base, street props and window pictures', () => {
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
  it('the folder is at most 6 MB', () => expect(folderBytes(LOOK(''))).toBeLessThanOrEqual(6 * 1024 * 1024));
});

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
  it.each(TREE_FILES)('%s has alpha-masked, two-sided leaves', (f) => {
    const leaves = readGlb(LOOK(f)).materials?.find((m) => m.name === 'leaves');
    expect(leaves?.alphaMode).toBe('MASK');
    expect(leaves?.alphaCutoff ?? 0.5).toBe(0.5);
    expect(leaves?.doubleSided).toBe(true);
  });
});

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

describe('every model', () => {
  // The bounds above are only a model's true extent if no node moves, turns or scales its mesh.
  it.each([
    'storey.glb', 'lobby.glb', 'roof.glb', 'base.glb', 'bench.glb', 'bollard.glb', 'flower-bed-round.glb', 'flower-bed-long.glb',
    'hedge.glb', 'rock-a.glb', 'rock-b.glb', 'lamp.glb', 'crossing.glb', ...TREE_FILES,
  ])('%s has every transform applied', (f) => {
    for (const n of readGlb(LOOK(f)).nodes ?? []) {
      expect(n.translation ?? [0, 0, 0], n.name).toEqual([0, 0, 0]);
      expect(n.rotation ?? [0, 0, 0, 1], n.name).toEqual([0, 0, 0, 1]);
      expect(n.scale ?? [1, 1, 1], n.name).toEqual([1, 1, 1]);
      expect(n.matrix, n.name).toBeUndefined();
    }
  });
});

describe('the interior prop kit', () => {
  const file = (name: InteriorName): string => join(WEB, 'public', INTERIOR[name].replace(/^\//, ''));
  const NAMES = Object.keys(INTERIOR) as InteriorName[];
  /** Pieces that hang on a wall or from the ceiling, or rest on another piece. */
  const HUNG: InteriorName[] = ['pendant', 'chandelier', 'clock', 'neon-sign', 'art-frame', 'key-board', 'big-tv',
    'window-wide', 'feature-wall', 'project-board', 'fruit-bowl', 'rope', 'desk-divider', 'wall-blackboard', 'wall-swatch-wall',
    'wall-pin-board', 'wall-build-wall', 'wall-sprint-board', 'wall-screen',
    // PR B: wall pieces, a ceiling-rail curtain, and a lamp that rests on a desk top.
    'wall-ticker-tape', 'wall-vault-door', 'wall-first-aid-sign', 'wall-cabinet',
    'neon-gamepad', 'neon-star', 'neon-heart', 'neon-play', 'neon-bolt', 'curtain', 'desk-lamp',
    // PR C: wall pieces and neon arrow.
    'wall-backdrop', 'neon-arrow', 'wall-foam-panel', 'wall-on-air-sign'];

  it('lists the kit the redesigned floors use', () => {
    expect(NAMES).toEqual(expect.arrayContaining(['low-shelf', 'round-rug', 'island', 'tv-unit', 'arcade-cabinet', 'pinball-table',
      'planter-box', 'credenza', 'standing-table', 'side-cabinet', 'team-table', 'window-wide', 'feature-wall', 'project-board']));
    for (const gone of ['meeting-table', 'toolbox', 'wall-panel', 'wall-shelf', 'hanging-plant', 'desk-mat']) expect(NAMES).not.toContain(gone);
    for (const n of NAMES) expect(INTERIOR[n]).toBe(`/assets/office-look/interior-${n}.glb`);
  });

  it.each(NAMES)('interior-%s.glb exists and is under 120 KB', (n) => {
    expect(statSync(file(n)).size).toBeLessThan(120 * 1024);
  });

  it.each(NAMES.filter((n) => !HUNG.includes(n)))('interior-%s.glb stands on the floor', (n) => {
    expect(Math.abs(boundsOf(readGlb(file(n))).min[1])).toBeLessThan(0.02);
  });

  it.each([
    ['sofa', ['main', 'accent']],
    ['chair', ['main']],
    ['desk', ['main', 'accent2']],
    ['island', ['main', 'accent2']],
    ['coffee-counter', ['main']],
    ['rug', ['rug', 'rug_border']],
    ['round-rug', ['rug', 'rug_border']],
    ['feature-wall', ['rug_border']],
  ] as Array<[InteriorName, string[]]>)('interior-%s.glb carries its tinted materials', (n, mats) => {
    expect(materialNames(readGlb(file(n)))).toEqual(expect.arrayContaining(mats));
  });

  // The app tints `main` only on the pieces whose colour role says so; anywhere else it would show the kit's
  // default purple, so these pieces are built in fixed materials as the boards draw them.
  it.each(['credenza', 'feature-wall', 'key-board', 'low-shelf', 'reception', 'side-cabinet', 'tv-unit', 'fridge'] as InteriorName[])(
    'interior-%s.glb has no untinted main material', (n) => {
      expect(materialNames(readGlb(file(n)))).not.toContain('main');
    });

  // Floors redesign 2: each desk model fills its floor file's desk area (w x d, before the station turns it).
  it.each([['reading-desk', 1.92, 0.92], ['bench-desk', 1.92, 0.92]] as Array<[InteriorName, number, number]>)(
    'interior-%s.glb fills a %s x %s desk area', (n, w, d) => {
      const b = boundsOf(readGlb(file(n)));
      expect(Math.abs(b.max[0] - b.min[0] - w)).toBeLessThan(0.08);
      expect(Math.abs(b.max[2] - b.min[2] - d)).toBeLessThan(0.08);
    });

  // Floors redesign 2, PR B.
  const PR_B: InteriorName[] = ['trading-desk', 'battle-desk', 'clinic-desk', 'lab-bench', 'gaming-chair', 'desk-corner',
    'brass-bull', 'wall-ticker-tape', 'wall-vault-door', 'foosball-table', 'vr-pad', 'neon-gamepad', 'neon-star', 'neon-heart',
    'neon-play', 'neon-bolt', 'partition-panel', 'exam-bed', 'curtain', 'iv-stand', 'sink-counter', 'pharmacy-shelf',
    'filing-cabinet', 'nurses-counter', 'counter-ledge', 'waiting-bench', 'desk-lamp', 'wall-first-aid-sign', 'wall-cabinet'];

  it('lists the PR B models', () => expect(NAMES).toEqual(expect.arrayContaining(PR_B)));

  it.each([['trading-desk', 1.92, 0.92], ['battle-desk', 1.92, 0.92], ['clinic-desk', 1.92, 0.92], ['lab-bench', 1.92, 0.92],
    ['desk-corner', 1.0, 1.0], ['nurses-counter', 8.8, 0.54]] as Array<[InteriorName, number, number]>)(
    'interior-%s.glb fills its %s x %s area', (n, w, d) => {
      const b = boundsOf(readGlb(file(n)));
      expect(Math.abs(b.max[0] - b.min[0] - w)).toBeLessThan(0.08);
      // The battle desk's glow disc lies on the floor under the chair (+y), past the desk's front edge: check its back edge.
      if (n === 'battle-desk') expect(b.min[2]).toBeCloseTo(-d / 2, 1);
      else expect(Math.abs(b.max[2] - b.min[2] - d)).toBeLessThan(0.08);
    });

  it('the VR pad is 2.2 across and flat', () => {
    const b = boundsOf(readGlb(file('vr-pad')));
    expect(Math.abs(b.max[0] - b.min[0] - 2.2)).toBeLessThan(0.1);
    expect(b.max[1]).toBeLessThan(0.08);
  });

  it.each(['trading-desk', 'battle-desk', 'clinic-desk', 'lab-bench'] as InteriorName[])(
    'draws the %s monitors dark and has no main material', (n) => {
      const names = materialNames(readGlb(file(n)));
      expect(names).toContain('screen_off');
      expect(names).not.toContain('main');
    });

  it.each([
    ['beanbag', ['main']], ['vr-pad', ['main']], ['waiting-bench', ['main']], ['gaming-chair', ['accent', 'accent2']],
    ['battle-desk', ['accent']], ['clinic-desk', ['accent']], ['lab-bench', ['accent']], ['foosball-table', ['accent', 'accent2']],
    ['brass-bull', ['accent']], ['wall-vault-door', ['accent']], ['partition-panel', ['accent']], ['curtain', ['accent']],
    ['nurses-counter', ['accent']], ['counter-ledge', ['accent']], ['desk-lamp', ['accent']], ['exam-bed', ['accent']],
    ['wall-first-aid-sign', ['accent2']],
  ] as Array<[InteriorName, string[]]>)('interior-%s.glb carries its PR B tint slots', (n, mats) => {
    expect(materialNames(readGlb(file(n)))).toEqual(expect.arrayContaining(mats));
  });

  // Every PR B model with a `main` slot is tinted by its kind; the rest are built in fixed materials.
  it.each(PR_B.filter((n) => !['vr-pad', 'waiting-bench'].includes(n)))('interior-%s.glb has no untinted main', (n) => {
    expect(materialNames(readGlb(file(n)))).not.toContain('main');
  });

  // Floors redesign 2, PR C: Marketing, Paid Media and Support.
  const PR_C: InteriorName[] = [
    'stage', 'mic-stand', 'photo-sweep', 'softbox', 'camera-tripod', 'prop-stand', 'brainstorm-board', 'pouf',
    'wall-backdrop', 'neon-arrow',
    'console-desk', 'console-end', 'broadcast-desk', 'vending-fridge', 'light-box', 'supervisor-rail',
    'wall-foam-panel', 'wall-on-air-sign',
    'cubicle-panel', 'status-light', 'quiet-booth', 'gong', 'help-bar',
  ];

  it('lists the PR C models', () => expect(NAMES).toEqual(expect.arrayContaining(PR_C)));

  it.each([
    ['console-desk', 1.92, 0.92], ['stage', 6.0, 2.0], ['supervisor-rail', 6.0, 0.7],
    ['help-bar', 4.4, 0.87], ['cubicle-panel', 1.0, 0.05],
  ] as Array<[InteriorName, number, number]>)('interior-%s.glb fills its %s x %s PR C area', (n, w, d) => {
    const b = boundsOf(readGlb(file(n)));
    expect(Math.abs(b.max[0] - b.min[0] - w)).toBeLessThan(0.08);
    expect(Math.abs(b.max[2] - b.min[2] - d)).toBeLessThan(0.08);
  });

  it('draws the console-desk monitors dark and has no main material', () => {
    const names = materialNames(readGlb(file('console-desk')));
    expect(names).toContain('screen_off');
    expect(names).toContain('accent');
    expect(names).not.toContain('main');
  });

  it.each([
    ['pouf', ['main']], ['stage', ['rug']], ['photo-sweep', ['accent2']], ['wall-backdrop', ['accent2']],
    ['console-desk', ['accent']], ['console-end', ['accent']], ['light-box', ['accent', 'accent2']],
    ['cubicle-panel', ['rug']], ['quiet-booth', ['rug', 'accent2']], ['gong', ['accent']],
    ['help-bar', ['accent', 'accent2']], ['wall-on-air-sign', ['accent2']],
  ] as Array<[InteriorName, string[]]>)('interior-%s.glb carries its PR C tint slots', (n, mats) => {
    expect(materialNames(readGlb(file(n)))).toEqual(expect.arrayContaining(mats));
  });

  it.each(PR_C.filter((n) => n !== 'pouf'))('interior-%s.glb has no untinted main (PR C)', (n) => {
    expect(materialNames(readGlb(file(n)))).not.toContain('main');
  });

  it('the curtain stays see-through', () => {
    const m = readGlb(file('curtain')).materials?.find((x) => x.name === 'accent');
    expect(m?.alphaMode).toBe('BLEND');
    expect(m?.pbrMetallicRoughness?.baseColorFactor?.[3] ?? 1).toBeLessThan(1);
  });

  it('the glass wall is one tile long, for the app to stretch along its run', () => {
    const b = boundsOf(readGlb(file('glass-wall')));
    expect(b.max[0] - b.min[0]).toBeCloseTo(1, 2);
  });

  it.each(['reading-desk', 'bench-desk'] as InteriorName[])('draws the %s monitors dark (the app lights an owned one)', (n) => {
    const names = materialNames(readGlb(file(n)));
    expect(names).toContain('screen_off');
    expect(names).not.toContain('main');
  });

  it('builds the fridge in steel, not a theme colour', () => {
    const names = materialNames(readGlb(file('fridge')));
    expect(names).toContain('steel');
    expect(names).not.toContain('accent');
  });

  it('draws the desk monitor dark (the app lights an owned one)', () => {
    const names = materialNames(readGlb(file('desk')));
    expect(names).toContain('screen_off');
    expect(names).not.toContain('screen');
  });
});

describe('Island 5 models (spec 2026-12-14, section 8)', () => {
  const ISLETS = ['islet-1.glb', 'islet-2.glb', 'islet-3.glb', 'islet-4.glb'];
  it('the underside stays within 6,000 triangles, hangs under the outline and falls about 21 tiles', () => {
    const json = readGlb(LOOK('island-under.glb'));
    expect(triangles(json)).toBeLessThanOrEqual(6000);
    const b = boundsOf(json);
    expect(b.max[1]).toBeLessThanOrEqual(0); // its top is just under the painted ground
    expect(b.min[1]).toBeLessThan(-20);
    expect(b.min[1]).toBeGreaterThan(-27);
    expect(b.min[0]).toBeGreaterThan(-16.5); expect(b.max[0]).toBeLessThan(37.5); // the outline's x span (and the strands)
    expect(materialNames(json)).toEqual(['island_vc']);
  });
  it.each(ISLETS)('%s stays within 2,500 triangles, with its grass top at 0', (f) => {
    const json = readGlb(LOOK(f));
    expect(triangles(json)).toBeLessThanOrEqual(2500);
    expect(boundsOf(json).max[1]).toBeCloseTo(0, 3);
    expect(materialNames(json)).toEqual(['island_vc']); // one material, the colours per vertex: one draw
  });
  it.each(['lighthouse.glb', 'sailboat.glb'])('%s stays within 1,500 triangles', (f) => {
    expect(triangles(readGlb(LOOK(f)))).toBeLessThanOrEqual(1500);
  });
  it('the lighthouse is about 4 tall with a glowing lamp room', () => {
    const json = readGlb(LOOK('lighthouse.glb'));
    expect(boundsOf(json).max[1]).toBeGreaterThan(3.6);
    expect(boundsOf(json).max[1]).toBeLessThan(4.3);
    expect(materialNames(json)).toContain('glow_warm');
  });
  it.each(['island-under.glb', ...ISLETS, 'lighthouse.glb', 'sailboat.glb'])('%s has every transform applied', (f) => {
    for (const n of readGlb(LOOK(f)).nodes ?? []) {
      expect(n.translation ?? [0, 0, 0], n.name).toEqual([0, 0, 0]);
      expect(n.scale ?? [1, 1, 1], n.name).toEqual([1, 1, 1]);
    }
  });
  it('the rock and islets carry their colours per vertex (one white material would draw them white without)', () => {
    for (const f of ['island-under.glb', 'islet-1.glb', 'islet-2.glb', 'islet-3.glb', 'islet-4.glb']) {
      const json = readGlb(LOOK(f)) as { meshes: { primitives: { attributes: Record<string, number> }[] }[] };
      for (const m of json.meshes) for (const p of m.primitives) expect(Object.keys(p.attributes), f).toContain('COLOR_0');
    }
  });
});
