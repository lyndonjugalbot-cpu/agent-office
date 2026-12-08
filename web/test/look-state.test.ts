import { describe, expect, it } from 'vitest';
import { lookReading, newLookState } from '../src/office/lookState';

describe('look state', () => {
  it('is loaded once nothing is loading, and fallback once anything failed', () => {
    const s = newLookState();
    expect(lookReading(s).loaded).toBe(false);
    s.settled = { tower: 'loaded', windows: 'failed', base: 'loaded', props: 'loaded' };
    expect(lookReading(s)).toMatchObject({ loaded: true, fallback: true });
  });
});
