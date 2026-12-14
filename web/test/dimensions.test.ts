import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAR_KINDS, CAR_SIZES, GROUND, TREE_SPECIES, WHEEL_R, carKindOf } from '../src/office/street';
import { FLOOR_D, FLOOR_W } from '../src/office/tiles';
import { BAND_H, BAY, NAME_PANEL, ROOF_MODULE_H, SLAB_H, STAGGER_SPAN, STOREY_H, towerBays, WALL_INSET } from '../src/office/tower';

const dims = JSON.parse(readFileSync(new URL('../../art/blender/dimensions.json', import.meta.url), 'utf8'));

describe('dimensions', () => {
  it('the Blender dimensions match the app', () => {
    expect(dims.storey).toEqual({ w: FLOOR_W, h: STOREY_H, d: FLOOR_D }); expect(dims.bandH).toBe(BAND_H);
    expect(dims.roofModuleH).toBe(ROOF_MODULE_H); expect(dims.base).toMatchObject(GROUND);
    expect([dims.bay.w, dims.bay.h, dims.bay.sill, dims.bay.setback]).toEqual([BAY.w, BAY.h, BAY.sill, BAY.setback]);
    expect(dims.garden).toEqual({ wallInset: WALL_INSET, slabH: SLAB_H, namePanel: NAME_PANEL, lobbySetback: 1.5,
      ribbon: { sill: 0.55, top: 2.55 }, stagger: STAGGER_SPAN });
  });
  it('the tree and car sizes match the app', () => {
    expect(dims.trees).toEqual(TREE_SPECIES);
    expect(dims.cars).toEqual({ wheelR: WHEEL_R, ...CAR_SIZES });
    expect(Object.keys(CAR_SIZES)).toEqual([...CAR_KINDS]);
    expect([0, 1, 2, 3, 4, 5, 6, 11].map(carKindOf)).toEqual(['hatchback', 'saloon', 'taxi', 'suv', 'pickup', 'van', 'hatchback', 'van']);
    expect(TREE_SPECIES.plane.crown * 1.1).toBeLessThanOrEqual(3.2);
  });
  it('towerBays follows the dimensions and keeps clear of the corners', () => {
    const b = towerBays();
    expect(b.filter((x) => x.face === 'south').map((x) => x.along)).toEqual([2.3, 5.2, 8.1, 11, 13.9, 16.8, 19.7].map((n) => expect.closeTo(n)));
    expect(b.filter((x) => x.face === 'east').map((x) => x.along)).toEqual([2.1, 4.8, 7.5].map((n) => expect.closeTo(n)));
    expect(b.filter((x) => x.face === 'west').map((x) => x.along)).toEqual([2.1, 4.8, 7.5, 10.2, 12.9].map((n) => expect.closeTo(n)));
    for (const x of b) {
      const len = x.face === 'south' || x.face === 'north' ? 22 : 15;
      expect(x.along - BAY.w / 2).toBeGreaterThanOrEqual(dims.cornerR + 0.2);
      expect(x.along + BAY.w / 2).toBeLessThanOrEqual(len - dims.cornerR - 0.2);
    }
  });
});
