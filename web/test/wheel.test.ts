import { describe, expect, it } from 'vitest';
import { wheelState, wheelStep, type WheelInput } from '../src/office/wheel';

const wheel = (deltaY: number, extra: Partial<WheelInput> = {}): WheelInput => ({ deltaY, deltaMode: 0, ctrlKey: false, ...extra });

describe('wheelStep', () => {
  it('a mouse wheel notch is one step: up zooms in, down zooms out', () => {
    expect(wheelStep(wheelState(), wheel(-100), 0)).toBe(1);
    expect(wheelStep(wheelState(), wheel(100), 0)).toBe(-1);
  });
  it('ignores a horizontal swipe (no vertical delta)', () => {
    const s = wheelState();
    expect(wheelStep(s, wheel(0), 0)).toBe(0);
    expect(wheelStep(s, wheel(-0), 10)).toBe(0);
    expect(s.acc).toBe(0);
  });
  it('adds small trackpad deltas up to a step', () => {
    const s = wheelState();
    const steps = [-20, -20, -20, -20].map((d, i) => wheelStep(s, wheel(d), i * 16));
    expect(steps).toEqual([0, 0, 0, 1]);
  });
  it('a pinch (ctrlKey) steps on far smaller deltas', () => {
    const s = wheelState();
    expect(wheelStep(s, wheel(-6, { ctrlKey: true }), 0)).toBe(0);
    expect(wheelStep(s, wheel(-6, { ctrlKey: true }), 16)).toBe(1);
    expect(wheelStep(wheelState(), wheel(-6), 0)).toBe(0);
  });
  it('a pause drops what was added up', () => {
    const s = wheelState();
    expect(wheelStep(s, wheel(-60), 0)).toBe(0);
    expect(wheelStep(s, wheel(-60), 200)).toBe(0);
    expect(wheelStep(s, wheel(-60), 260)).toBe(1);
  });
  it('a turn the other way starts over', () => {
    const s = wheelState();
    wheelStep(s, wheel(-70), 0);
    expect(wheelStep(s, wheel(30), 16)).toBe(0);
    expect(s.acc).toBe(30);
  });
  it('trackpad inertia steps at most once per 120 ms and cannot bank steps', () => {
    const s = wheelState();
    const out: number[] = [];
    // A long flick: 60 events of 100 px, one per 16 ms (about 1 s).
    for (let i = 0; i < 60; i++) { const d = wheelStep(s, wheel(-100), i * 16); if (d) out.push(i * 16); }
    for (let i = 1; i < out.length; i++) expect(out[i] - out[i - 1]).toBeGreaterThanOrEqual(120);
    expect(out.length).toBeLessThanOrEqual(8);
    // When the flick ends nothing banked fires late.
    expect(wheelStep(s, wheel(-1), 60 * 16 + 400)).toBe(0);
  });
  it('line-mode deltas (Firefox) count as pixels', () => {
    expect(wheelStep(wheelState(), wheel(3, { deltaMode: 1 }), 0)).toBe(-1);
  });
});
