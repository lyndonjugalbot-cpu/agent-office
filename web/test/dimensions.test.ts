import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUND } from '../src/office/street';
import { FLOOR_D, FLOOR_W } from '../src/office/tiles';
import { BAND_H, BAY, ROOF_MODULE_H, STOREY_H, towerBays } from '../src/office/tower';

const dims = JSON.parse(readFileSync(new URL('../../art/blender/dimensions.json', import.meta.url), 'utf8'));

describe('dimensions', () => {
  it('the Blender dimensions match the app', () => {
    expect(dims.storey).toEqual({ w: FLOOR_W, h: STOREY_H, d: FLOOR_D }); expect(dims.bandH).toBe(BAND_H);
    expect(dims.roofModuleH).toBe(ROOF_MODULE_H); expect(dims.base).toMatchObject(GROUND);
    expect([dims.bay.w, dims.bay.h, dims.bay.sill, dims.bay.setback]).toEqual([BAY.w, BAY.h, BAY.sill, BAY.setback]);
  });
  it('towerBays follows the dimensions and keeps clear of the corners', () => {
    const b = towerBays();
    expect(b.filter((x) => x.face === 'south').map((x) => x.along)).toEqual([2.3, 5.2, 8.1, 11, 13.9, 16.8, 19.7].map((n) => expect.closeTo(n)));
    expect(b.filter((x) => x.face === 'east').map((x) => x.along)).toEqual([2.1, 4.8, 7.5, 10.2, 12.9].map((n) => expect.closeTo(n)));
    for (const x of b) {
      const len = x.face === 'south' || x.face === 'north' ? 22 : 15;
      expect(x.along - BAY.w / 2).toBeGreaterThanOrEqual(dims.cornerR + 0.2);
      expect(x.along + BAY.w / 2).toBeLessThanOrEqual(len - dims.cornerR - 0.2);
    }
  });
});
