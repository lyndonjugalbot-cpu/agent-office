import { Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { pristineClone, setOpacity } from '../src/office/scene/Floor';

describe('pristineClone', () => {
  it('copies a material as it was before a fade left it part-faded', () => {
    const shared = new MeshStandardMaterial();
    setOpacity(new Mesh(undefined, shared), 0.05); // a floor faded out and stopped
    expect(shared.opacity).toBeCloseTo(0.05);
    expect(shared.transparent).toBe(true);

    const copy = pristineClone(shared);
    expect(copy).not.toBe(shared);
    expect(copy.opacity).toBe(1);
    expect(copy.transparent).toBe(false);

    // The copy fades and comes back on its own base.
    const mesh = new Mesh(undefined, copy);
    setOpacity(mesh, 0.5);
    expect(copy.opacity).toBeCloseTo(0.5);
    setOpacity(mesh, 1);
    expect(copy.opacity).toBe(1);
    expect(copy.transparent).toBe(false);
  });

  it('keeps a never-faded material as it is, its own transparency included', () => {
    const glass = new MeshStandardMaterial({ transparent: true, opacity: 0.85 });
    const copy = pristineClone(glass);
    expect(copy.opacity).toBeCloseTo(0.85);
    expect(copy.transparent).toBe(true);
  });
});
