import { DirectionalLight, HemisphereLight } from 'three';
import { describe, expect, it } from 'vitest';
import { duskLight, setDusk } from '../src/office/scene/Lights';
import { stagingAt } from '../src/office/transition';

const hex = (h: HemisphereLight, m: DirectionalLight) => ({
  sky: `#${h.color.getHexString()}`, ground: `#${h.groundColor.getHexString()}`, fill: h.intensity,
  moon: `#${m.color.getHexString()}`, moonIntensity: m.intensity,
});

describe('dusk lights', () => {
  it('are the building values at 0 and the floor values at 1', () => {
    const h = new HemisphereLight(), m = new DirectionalLight();
    setDusk(h, m, 0);
    expect(hex(h, m)).toEqual({ sky: '#6f6fb8', ground: '#ff9e6b', fill: 0.9, moon: '#c7d2fe', moonIntensity: 1.2 });
    setDusk(h, m, 1);
    expect(hex(h, m)).toMatchObject({ sky: '#c9c6ff', ground: '#ffc89a', moon: '#e0e4ff' });
    expect(h.intensity).toBeCloseTo(1.1);
    expect(m.intensity).toBeCloseTo(1.5);
  });
  it('blend between them', () => {
    const h = new HemisphereLight(), m = new DirectionalLight();
    setDusk(h, m, 0.5);
    expect(h.intensity).toBeCloseTo(1.0);
    expect(m.intensity).toBeCloseTo(1.35);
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
