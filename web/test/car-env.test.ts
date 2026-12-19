import { describe, expect, it } from 'vitest';
import { ENV_STOPS, envColourAt } from '../src/office/scene/carEnv';

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe('the cars\' dusk environment', () => {
  it('has four stops: dark ground below the horizon, a warm band on it, violet just above, navy at the top', () => {
    expect(ENV_STOPS.map((s) => s.colour)).toEqual(['#1d1b33', '#ff9e6b', '#8b5cf6', '#12122a']);
    const [ground, warm, violet, navy] = ENV_STOPS;
    expect(ground.v).toBeLessThan(0);
    expect(warm.v).toBe(0);
    expect(violet.v).toBeGreaterThan(0);
    expect(violet.v).toBeLessThan(0.5);
    expect(navy.v).toBeGreaterThan(violet.v);
    for (const s of ENV_STOPS) expect(envColourAt(s.v)).toBe(s.colour);
  });

  it('is the ground all the way down and navy all the way up', () => {
    expect(envColourAt(-1)).toBe('#1d1b33');
    expect(envColourAt(-0.5)).toBe('#1d1b33');
    expect(envColourAt(1)).toBe('#12122a');
    expect(envColourAt(-2)).toBe('#1d1b33');
    expect(envColourAt(2)).toBe('#12122a');
  });

  it('is monotonic in each channel between neighbouring stops', () => {
    for (let i = 0; i + 1 < ENV_STOPS.length; i++) {
      const a = ENV_STOPS[i], b = ENV_STOPS[i + 1];
      const from = rgb(a.colour), to = rgb(b.colour);
      let last = from;
      for (let k = 1; k <= 50; k++) {
        const here = rgb(envColourAt(a.v + ((b.v - a.v) * k) / 50));
        here.forEach((c, ch) => {
          const up = to[ch] >= from[ch];
          expect(c).toBeGreaterThanOrEqual(Math.min(from[ch], to[ch]));
          expect(c).toBeLessThanOrEqual(Math.max(from[ch], to[ch]));
          if (up) expect(c).toBeGreaterThanOrEqual(last[ch]);
          else expect(c).toBeLessThanOrEqual(last[ch]);
        });
        last = here;
      }
      expect(last).toEqual(to);
    }
  });

  it('gives lower-case #rrggbb colours', () => {
    for (let v = -1; v <= 1; v += 0.01) expect(envColourAt(v)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
