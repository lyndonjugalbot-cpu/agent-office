import { describe, expect, it } from 'vitest';
import { phaseOf, swayAt } from '../src/office/breeze';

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
