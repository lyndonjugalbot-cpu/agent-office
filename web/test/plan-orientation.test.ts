import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { facingYaw } from '../src/office/iso';
import { PLANS } from '../src/office/plans';
import { pieceModel, STRETCHED } from '../src/office/scene/parts';
import { boundsOf, readGlb } from './glb';

const LOOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'office-look');
/** A footprint counts as long one way when its sides differ by half again. */
const LONG = 1.5;

describe('plan pieces turn their models the way their areas run', () => {
  for (const [division, plan] of Object.entries(PLANS)) {
    it(`on the ${division} floor`, () => {
      const wrong: string[] = [];
      for (const p of plan.pieces) {
        if (p.kind === 'feature' || STRETCHED.has(p.kind)) continue;
        const { w, h } = p.area;
        if (Math.max(w, h) / Math.min(w, h) < LONG) continue;
        const b = boundsOf(readGlb(join(LOOK, `interior-${pieceModel(p.kind)}.glb`)));
        const mx = b.max[0] - b.min[0], mz = b.max[2] - b.min[2];
        if (Math.max(mx, mz) / Math.min(mx, mz) < LONG) continue;
        // A quarter turn swaps the model's x and depth on the floor.
        const quarter = Math.abs(Math.sin(facingYaw(p.facing))) > 0.5;
        const modelAlongX = quarter ? mz > mx : mx > mz;
        if (modelAlongX !== w > h) wrong.push(`${p.kind} at ${p.area.x},${p.area.y} facing ${p.facing}`);
      }
      expect(wrong).toEqual([]);
    });
  }
});

describe('stretched pieces', () => {
  it('are built running along x, the way the app stretches them', () => {
    const across: string[] = [];
    for (const kind of STRETCHED) {
      const b = boundsOf(readGlb(join(LOOK, `interior-${pieceModel(kind)}.glb`)));
      if (b.max[2] - b.min[2] > b.max[0] - b.min[0]) across.push(kind);
    }
    expect(across).toEqual([]);
  });
});
