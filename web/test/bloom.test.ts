import { describe, expect, it } from 'vitest';
import { newGovernor, tickGovernor, type Governor } from '../src/office/bloom';

const run = (g: Governor, fps: number, ms: number, t0: number, skip = false) => {
  let t = t0;
  for (const dt = 1000 / fps; t < t0 + ms; t += dt) g = tickGovernor(g, t, dt, skip);
  return [g, t] as const;
};

describe('bloom governor', () => {
  it('switches off after two low windows in a row', () => {
    let [g, t] = run(newGovernor(), 40, 2100, 0);
    expect(g.on).toBe(true);
    [g] = run(g, 40, 2100, t);
    expect(g.on).toBe(false);
  });
  it('a good window resets the streak', () => {
    let [g, t] = run(newGovernor(), 40, 2100, 0);
    [g, t] = run(g, 60, 2100, t);
    [g] = run(g, 40, 2100, t);
    expect(g.on).toBe(true);
  });
  it('ignores glides', () => {
    const [g] = run(newGovernor(), 20, 8000, 0, true);
    expect(g.on).toBe(true);
  });
  it('ignores the gap after a hidden tab', () => {
    let g = newGovernor();
    let t: number;
    [g, t] = run(g, 60, 1000, 0);
    g = tickGovernor(g, t + 30000, 30000, false);
    [g] = run(g, 60, 4200, t + 30000);
    expect(g.on).toBe(true);
  });
  it('a hidden-tab gap after a low window does not switch bloom off', () => {
    let [g, t] = run(newGovernor(), 40, 2100, 0);
    expect(g.low).toBe(1);
    g = tickGovernor(g, t + 30000, 30000, false);
    expect(g.on).toBe(true);
    expect(g.start).toBeNull();
  });
  it('a long wall-clock gap with a small delta discards the window', () => {
    // A panel sets the frameloop to 'never'; on return R3F restarts its clock, so the first delta is small.
    let [g, t] = run(newGovernor(), 60, 5000, 0);
    t += 4000;
    g = tickGovernor(g, t, 16, false);
    [g, t] = run(g, 60, 1500, t);
    t += 4000;
    g = tickGovernor(g, t, 16, false);
    [g] = run(g, 60, 1000, t);
    expect(g.on).toBe(true);
    expect(g.low).toBe(0);
  });
  it('never turns back on', () => {
    let [g, t] = run(newGovernor(), 30, 4300, 0);
    [g] = run(g, 120, 10000, t);
    expect(g.on).toBe(false);
  });
});
