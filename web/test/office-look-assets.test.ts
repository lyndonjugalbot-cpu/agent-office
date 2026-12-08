import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { boundsOf, materialNames, readGlb } from './glb';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOOK = (f: string): string => join(WEB, 'public', 'assets', 'office-look', f);
const dims = JSON.parse(readFileSync(join(WEB, '..', 'art', 'blender', 'dimensions.json'), 'utf8')) as { roofModuleH: number };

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
  // The bounds above are only the model's true extent if no node moves, turns or scales its mesh.
  it.each(['storey.glb', 'lobby.glb', 'roof.glb'])('%s has every transform applied', (f) => {
    for (const n of readGlb(LOOK(f)).nodes ?? []) {
      expect(n.translation ?? [0, 0, 0], n.name).toEqual([0, 0, 0]);
      expect(n.rotation ?? [0, 0, 0, 1], n.name).toEqual([0, 0, 0, 1]);
      expect(n.scale ?? [1, 1, 1], n.name).toEqual([1, 1, 1]);
      expect(n.matrix, n.name).toBeUndefined();
    }
  });
});
