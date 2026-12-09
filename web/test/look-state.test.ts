import { describe, expect, it } from 'vitest';
import { lookReading, newLookState } from '../src/office/lookState';

describe('look state', () => {
  it('is loaded once nothing is loading, and fallback once anything failed', () => {
    const s = newLookState();
    expect(lookReading(s).loaded).toBe(false);
    s.settled = { tower: 'loaded', windows: 'failed', base: 'loaded', props: 'loaded', lamps: 'loaded', trees: 'loaded', cars: 'loaded' };
    expect(lookReading(s)).toMatchObject({ loaded: true, fallback: true });
  });
  it('waits for the lamps, and falls back when they fail', () => {
    const s = newLookState();
    expect(s.settled.lamps).toBe('loading');
    s.settled = { tower: 'loaded', windows: 'loaded', base: 'loaded', props: 'loaded', lamps: 'loading', trees: 'loaded', cars: 'loaded' };
    expect(lookReading(s)).toMatchObject({ loaded: false, fallback: false });
    s.settled.lamps = 'failed';
    expect(lookReading(s)).toMatchObject({ loaded: true, fallback: true });
  });
  it('waits for the trees', () => {
    const s = newLookState();
    expect(s.settled.trees).toBe('loading');
    s.settled = { tower: 'loaded', windows: 'loaded', base: 'loaded', props: 'loaded', lamps: 'loaded', trees: 'loading', cars: 'loaded' };
    expect(lookReading(s)).toMatchObject({ loaded: false, fallback: false });
    s.settled.trees = 'loaded';
    expect(lookReading(s)).toMatchObject({ loaded: true, fallback: false });
  });
  it('waits for the cars', () => {
    const s = newLookState();
    expect(s.settled.cars).toBe('loading');
    s.settled = { tower: 'loaded', windows: 'loaded', base: 'loaded', props: 'loaded', lamps: 'loaded', trees: 'loaded', cars: 'loading' };
    expect(lookReading(s)).toMatchObject({ loaded: false, fallback: false });
    s.settled.cars = 'loaded';
    expect(lookReading(s)).toMatchObject({ loaded: true, fallback: false });
  });
  it('reports each storey\'s drawn alpha and a copy of what each kind settled as', () => {
    const s = newLookState();
    expect(lookReading(s).shown).toEqual([]);
    s.shown = [1, 0.5, 0];
    s.settled.tower = 'loaded';
    const reading = lookReading(s);
    expect(reading.shown).toEqual([1, 0.5, 0]);
    expect(reading.settled).toEqual({
      tower: 'loaded', windows: 'loading', base: 'loading', props: 'loading', lamps: 'loading', trees: 'loading', cars: 'loading',
    });
    s.settled.windows = 'failed';
    expect(reading.settled.windows).toBe('loading');
  });
});
