import { describe, expect, it } from 'vitest';
import { SUNSET_STOPS } from '../src/office/scene/Backdrop';

/** Relative luminance of a #rrggbb colour, 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('the sunset sky', () => {
  it('runs from a lavender top to a warm peach horizon', () => {
    const top = SUNSET_STOPS[0][1], bottom = SUNSET_STOPS[SUNSET_STOPS.length - 1][1];
    expect(parseInt(top.slice(5, 7), 16)).toBeGreaterThan(parseInt(top.slice(1, 3), 16)); // more blue than red
    expect(parseInt(bottom.slice(1, 3), 16)).toBeGreaterThan(parseInt(bottom.slice(5, 7), 16)); // more red than blue
    expect(SUNSET_STOPS.map(([at]) => at)).toEqual([...SUNSET_STOPS.map(([at]) => at)].sort((a, b) => a - b));
  });
  it('is lighter everywhere than the old night', () => {
    const night = luminance('#2a1f5c');
    for (const [, colour] of SUNSET_STOPS) expect(luminance(colour)).toBeGreaterThan(night * 3);
  });
});
