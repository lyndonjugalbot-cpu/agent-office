import { DirectionalLight, HemisphereLight } from 'three';
import { describe, expect, it } from 'vitest';
import { duskLight, setDusk } from '../src/office/scene/Lights';
import { stagingAt } from '../src/office/transition';

const hex = (h: HemisphereLight, m: DirectionalLight) => ({
  sky: `#${h.color.getHexString()}`, ground: `#${h.groundColor.getHexString()}`, fill: h.intensity,
  sun: `#${m.color.getHexString()}`, sunIntensity: m.intensity,
});

describe('sunset lights', () => {
  it('are the building values at 0 and the floor values at 1', () => {
    const h = new HemisphereLight(), m = new DirectionalLight();
    setDusk(h, m, 0);
    expect(hex(h, m)).toEqual({ sky: '#a99be6', ground: '#ffb08a', fill: 1.4, sun: '#ffd2a1', sunIntensity: 1.8 });
    setDusk(h, m, 1);
    expect(hex(h, m)).toMatchObject({ sky: '#e6d9ff', ground: '#ffd2a8', sun: '#ffe2c2' });
    expect(h.intensity).toBeCloseTo(1.3);
    expect(m.intensity).toBeCloseTo(1.8);
  });
  it('blend between them', () => {
    const h = new HemisphereLight(), m = new DirectionalLight();
    setDusk(h, m, 0.5);
    expect(h.intensity).toBeCloseTo(1.35);
    expect(m.intensity).toBeCloseTo(1.8);
  });
  it('follow the floor contents through an enter and a leave, and stay the floor\'s through a change of floor', () => {
    expect(duskLight(stagingAt(null, false, 0))).toBe(0);
    expect(duskLight(stagingAt(null, true, 0))).toBe(1);
    const enter = stagingAt({ kind: 'enter', storey: 1, start: 0 }, true, 300);
    expect(duskLight(enter)).toBe(enter.contents);
    expect(enter.contents).toBeGreaterThan(0);
    expect(enter.contents).toBeLessThan(1);
    const leave = stagingAt({ kind: 'leave', storey: 1, start: 0 }, true, 150);
    expect(duskLight(leave)).toBe(leave.contents);
    const change = stagingAt({ kind: 'change', dir: 1, start: 0 }, true, 300);
    expect(change.contents).toBeLessThan(0.5);
    expect(duskLight(change)).toBe(1);
  });
});

describe('the sunset is brighter than the old dusk', () => {
  it('lights the building about half again as much, and a floor about a fifth more', () => {
    const h = new HemisphereLight(), m = new DirectionalLight();
    setDusk(h, m, 0);
    expect((h.intensity + m.intensity) / (0.9 + 1.2)).toBeGreaterThanOrEqual(1.45);
    setDusk(h, m, 1);
    const floor = (h.intensity + m.intensity) / (1.1 + 1.5);
    expect(floor).toBeGreaterThanOrEqual(1.15);
    expect(floor).toBeLessThanOrEqual(1.3);
  });
});
