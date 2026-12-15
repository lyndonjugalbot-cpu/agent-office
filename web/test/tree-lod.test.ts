import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { shouldUseFarTreeLod, thinLeafCards } from '../src/office/scene/treeLod';

/** Builds `n` disconnected 2-triangle quad leaf cards of size `size` along x. */
function makeQuadCards(n: number, size = 1): BufferGeometry {
  const positions = new Float32Array(n * 4 * 3);
  const indices: number[] = [];
  for (let c = 0; c < n; c++) {
    const ox = c * 10;
    const base = c * 4;
    const pts: Array<[number, number, number]> = [
      [ox, 0, 0],
      [ox + size, 0, 0],
      [ox + size, size, 0],
      [ox, size, 0],
    ];
    pts.forEach(([x, y, z], k) => {
      positions[(base + k) * 3] = x;
      positions[(base + k) * 3 + 1] = y;
      positions[(base + k) * 3 + 2] = z;
    });
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setIndex(indices);
  return g;
}

describe('thinLeafCards', () => {
  it('keeps every stride-th card and scales each kept card by sqrt(stride) about its centroid', () => {
    const src = makeQuadCards(9, 1);
    const origPos = Float32Array.from(src.attributes.position.array as Float32Array);
    const origIdxLen = src.index!.count;

    const thin = thinLeafCards(src, 3);
    // 9 cards / stride 3 => 3 kept cards => 6 triangles => 18 indices
    expect(thin.index!.count).toBe(18);
    // Original geometry is untouched
    expect(src.index!.count).toBe(origIdxLen);
    expect(Array.from(src.attributes.position.array as Float32Array)).toEqual(Array.from(origPos));

    // Card 0 centroid is (0.5, 0.5, 0); scaled by sqrt(3) its width is sqrt(3)
    const p = thin.attributes.position as BufferAttribute;
    const x0 = p.getX(0), x1 = p.getX(1), y0 = p.getY(0), y2 = p.getY(2);
    expect(x1 - x0).toBeCloseTo(Math.sqrt(3), 5);
    expect(y2 - y0).toBeCloseTo(Math.sqrt(3), 5);
    expect((x0 + x1) / 2).toBeCloseTo(0.5, 5);
    expect((y0 + y2) / 2).toBeCloseTo(0.5, 5);

    src.dispose();
    thin.dispose();
  });

  it('returns an equivalent clone when stride <= 1 or geometry is non-indexed', () => {
    const src = makeQuadCards(3, 1);
    const same = thinLeafCards(src, 1);
    expect(same.index!.count).toBe(src.index!.count);
    expect(same).not.toBe(src);
    src.dispose();
    same.dispose();

    const nonIndexed = new BufferGeometry();
    nonIndexed.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    const copy = thinLeafCards(nonIndexed, 3);
    expect(copy.attributes.position.count).toBe(3);
    nonIndexed.dispose();
    copy.dispose();
  });
});

describe('shouldUseFarTreeLod', () => {
  it('uses far LOD at building overview zooms and full detail when zoomed in close', () => {
    expect(shouldUseFarTreeLod(5, false)).toBe(true);
    expect(shouldUseFarTreeLod(16, false)).toBe(true);
    expect(shouldUseFarTreeLod(24, false)).toBe(true);
    expect(shouldUseFarTreeLod(36, false)).toBe(true);
    expect(shouldUseFarTreeLod(42, false)).toBe(true);

    expect(shouldUseFarTreeLod(50, true)).toBe(false);
    expect(shouldUseFarTreeLod(54, true)).toBe(false);
    expect(shouldUseFarTreeLod(80, true)).toBe(false);
    expect(shouldUseFarTreeLod(180, true)).toBe(false);
  });

  it('holds the current LOD inside the hysteresis band to prevent popping', () => {
    expect(shouldUseFarTreeLod(46, true)).toBe(true);
    expect(shouldUseFarTreeLod(46, false)).toBe(false);
  });
});
