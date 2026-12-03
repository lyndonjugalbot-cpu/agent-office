import { describe, expect, it } from 'vitest';
import { wheelState, wheelStep, type WheelInput } from '../src/office/wheel';

const wheel = (deltaY: number, extra: Partial<WheelInput> = {}): WheelInput => ({ deltaY, deltaMode: 0, ctrlKey: false, ...extra });
/** Steps from events of `deltas`, `gapMs` apart, starting at `t0`. */
const play = (deltas: number[], gapMs: number, s = wheelState(), t0 = 0, extra: Partial<WheelInput> = {}) =>
  deltas.map((d, i) => wheelStep(s, wheel(d, extra), t0 + i * gapMs));

describe('wheelStep', () => {
  it('a mouse wheel notch is one step: up zooms in, down zooms out', () => {
    expect(wheelStep(wheelState(), wheel(-100), 0)).toBe(1);
    expect(wheelStep(wheelState(), wheel(100), 0)).toBe(-1);
  });
  it('a slow notch of only 4 px steps at once (the first event of a gesture)', () => {
    expect(wheelStep(wheelState(), wheel(4), 0)).toBe(-1);
    // Ten slow notches, 300 ms apart: ten steps.
    expect(play(Array(10).fill(-4), 300)).toEqual(Array(10).fill(1));
  });
  it('ignores a horizontal swipe (no vertical delta)', () => {
    const s = wheelState();
    expect(wheelStep(s, wheel(0), 0)).toBe(0);
    expect(wheelStep(s, wheel(-0), 10)).toBe(0);
    expect(s.acc).toBe(0);
  });
  it('after the first event, small trackpad deltas add up to a step', () => {
    // 0 steps at once; 16..64 add up to 80 px but the 120 ms limit holds; 128 is the next step.
    const steps = play(Array(9).fill(-20), 16);
    expect(steps).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 1]);
  });
  it('a pinch (ctrlKey) steps on far smaller deltas', () => {
    const s = wheelState();
    expect(wheelStep(s, wheel(-6, { ctrlKey: true }), 0)).toBe(1);
    expect(wheelStep(s, wheel(-6, { ctrlKey: true }), 130)).toBe(0);
    expect(wheelStep(s, wheel(-6, { ctrlKey: true }), 140)).toBe(1);
    // The same deltas without ctrlKey do not reach the wheel threshold.
    const t = wheelState();
    expect(play([-6, -6, -6], 60, t)).toEqual([1, 0, 0]);
  });
  it('a pause starts a new gesture and drops what was added up', () => {
    const s = wheelState();
    expect(play([-60, -60], 130, s)).toEqual([1, 0]);
    expect(s.acc).toBe(-60);
    expect(wheelStep(s, wheel(-1), 130 + 150)).toBe(1);
    expect(s.acc).toBe(0);
  });
  it('a turn the other way starts adding up over', () => {
    const s = wheelState();
    play([-10, -70], 130, s);
    expect(wheelStep(s, wheel(30), 260)).toBe(0);
    expect(s.acc).toBe(30);
  });
  it('trackpad inertia steps at most once per 120 ms and cannot bank steps', () => {
    const s = wheelState();
    const out: number[] = [];
    // A long flick: 60 events of 100 px, one per 16 ms (about 1 s).
    for (let i = 0; i < 60; i++) { const d = wheelStep(s, wheel(-100), i * 16); if (d) out.push(i * 16); }
    for (let i = 1; i < out.length; i++) expect(out[i] - out[i - 1]).toBeGreaterThanOrEqual(120);
    expect(out.length).toBeLessThanOrEqual(9);
    // Nothing banked: after a pause the next notch is one step and starts from nothing.
    expect(wheelStep(s, wheel(-1), 59 * 16 + 400)).toBe(1);
    expect(s.acc).toBe(0);
    expect(wheelStep(s, wheel(-1), 59 * 16 + 416)).toBe(0);
  });
  it('a 580 px trackpad swipe in small events gives a bounded number of steps', () => {
    // 58 events of 10 px, 16 ms apart: one step at once, then one per 80 px (570 / 80 = 7).
    const steps = play(Array(58).fill(-10), 16).filter((d) => d !== 0);
    expect(steps.length).toBe(8);
    expect(steps.every((d) => d === 1)).toBe(true);
  });
  it('line-mode deltas (Firefox) count as pixels', () => {
    const s = wheelState();
    expect(play([3, 3], 130, s, 0, { deltaMode: 1 })).toEqual([-1, -1]);
  });
});
