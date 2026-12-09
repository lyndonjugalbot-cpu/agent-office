import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { boundsOf, dracoAttributes, folderBytes, materialNames, pngSize, readGlb, triangles } from './glb';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOOK = (f: string): string => join(WEB, 'public', 'assets', 'office-look', f);
const dims = JSON.parse(readFileSync(join(WEB, '..', 'art', 'blender', 'dimensions.json'), 'utf8')) as {
  roofModuleH: number;
  trees: Record<string, { h: number; crown: number; crownBase: number }>;
};

const SPECIES = ['plane', 'oak', 'birch', 'pine', 'maple'] as const;
const TREE_FILES = SPECIES.flatMap((s) => [`tree-${s}-a.glb`, `tree-${s}-b.glb`]);

const near = (a: number[], b: number[], tol = 0.06) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

describe('the tower modules', () => {
  it('storey.glb fills the storey box', () => {
    const b = boundsOf(readGlb(LOOK('storey.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true);
    expect(near(b.max, [22, 3, 15])).toBe(true);
  });
  it('lobby.glb adds the canopy over the pavement', () => {
    const b = boundsOf(readGlb(LOOK('lobby.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true);
    expect(near(b.max, [22, 3, 16.2])).toBe(true);
  });
  it('roof.glb is roofModuleH tall', () => {
    const b = boundsOf(readGlb(LOOK('roof.glb')));
    expect(near(b.min, [0, 0, 0])).toBe(true);
    expect(near(b.max, [22, dims.roofModuleH, 15], 0.02)).toBe(true);
  });
  it.each([
    ['storey.glb', ['wall', 'band', 'glass', 'frame', 'recess']],
    ['lobby.glb', ['wall', 'band', 'glass', 'frame', 'recess', 'glow_warm']],
    ['roof.glb', ['rooftop', 'glow_warm', 'skylight_glass']],
  ])('%s names its parts', (f, names) => expect(materialNames(readGlb(LOOK(f)))).toEqual(expect.arrayContaining(names)));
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
