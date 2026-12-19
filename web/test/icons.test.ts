import { describe, expect, it } from 'vitest';
import { ICONS } from '../src/office/icons';

describe('status icons', () => {
  it('are 16x16 grids that use only their palette', () => {
    expect(Object.keys(ICONS).sort()).toEqual(['iconAlert', 'iconClock', 'iconFlag', 'iconTick']);
    Object.values(ICONS).forEach((g) => {
      expect(g.rows).toHaveLength(16);
      g.rows.forEach((row) => {
        expect(row).toHaveLength(16);
        [...row].forEach((ch) => expect(ch === '.' || ch in g.palette).toBe(true));
      });
    });
  });
});
