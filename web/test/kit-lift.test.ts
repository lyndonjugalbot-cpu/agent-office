import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { kitLift, type Model } from '../src/office/models';
import { boundsOf, readGlb } from './glb';

const LOOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'office-look');

async function load(name: string): Promise<Model> {
  const buf = readFileSync(join(LOOK, `interior-${name}.glb`));
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return { scene: gltf.scene, animations: gltf.animations };
}

describe('pieces built above the floor keep their height (review I-2)', () => {
  it('lifts a desk lamp to the desk top it was built on', async () => {
    expect(kitLift(await load('desk-lamp'))).toBeCloseTo(0.78, 2);
  });
  it('lifts a curtain to its drop, and leaves a desk on the floor', async () => {
    expect(kitLift(await load('curtain'))).toBeCloseTo(0.15, 2);
    expect(kitLift(await load('desk'))).toBe(0);
  });
});

/** Close enough not to see: the trading desk's raised tier puts it 0.03 off. */
describe('desk models are centred on their footprint (review I-1)', () => {
  for (const name of ['desk', 'reading-desk', 'bench-desk', 'trading-desk', 'battle-desk', 'clinic-desk', 'lab-bench', 'console-desk']) {
    it(`${name} draws on its spot`, () => {
      const b = boundsOf(readGlb(join(LOOK, `interior-${name}.glb`)));
      expect(Math.abs((b.min[0] + b.max[0]) / 2)).toBeLessThan(0.05);
      expect(Math.abs((b.min[2] + b.max[2]) / 2)).toBeLessThan(0.05);
    });
  }
  it('puts the battle station glow disc under its chair', () => {
    const b = boundsOf(readGlb(join(LOOK, 'interior-gaming-chair.glb')));
    expect(b.max[0] - b.min[0]).toBeCloseTo(1.6, 1);
  });
});
