import { describe, expect, it } from 'vitest';
import { storeyOffset, storeyPlace } from '../src/office/tower';
import { stagingAt } from '../src/office/transition';

describe('storeyPlace', () => {
  it('stands each storey at its stagger in the building view', () => {
    const rest = stagingAt(null, false, 0);
    expect(storeyPlace(1, null, rest)).toEqual(storeyOffset(1));
    expect(storeyPlace(2, null, rest)).toEqual(storeyOffset(2));
  });
  it('eases the entered storey back into line as it fades, leaving the others', () => {
    const mid = stagingAt({ kind: 'enter', storey: 1, start: 0 }, false, 300);
    const p = storeyPlace(1, 1, mid);
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(0.6);
    expect(storeyPlace(2, 1, mid)).toEqual(storeyOffset(2));
    const done = stagingAt({ kind: 'enter', storey: 1, start: 0 }, false, 600);
    expect(storeyPlace(1, 1, done).x).toBeCloseTo(0);
    expect(storeyPlace(1, 1, done).y).toBeCloseTo(0);
  });
});
