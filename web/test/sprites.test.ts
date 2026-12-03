import { describe, expect, it } from 'vitest';
import { CHARACTERS, CUSTOM, INDOOR, SHEETS, sheetRect, type SpriteRef } from '../src/office/sprites';

const inSheet = (r: SpriteRef) => {
  const s = SHEETS[r.sheet];
  const { sx, sy } = sheetRect(r);
  return sx >= 0 && sy >= 0 && sx + 16 <= s.width && sy + 16 <= s.height;
};

describe('sprite index', () => {
  it('every indoor ref lies inside its sheet', () => Object.values(INDOOR).forEach((r) => expect(inSheet(r)).toBe(true)));
  it('every character layer lies inside its sheet', () => [
    ...CHARACTERS.bodies, ...CHARACTERS.hair, ...CHARACTERS.clothes.map((c) => c.ref), ...CHARACTERS.accessories,
  ].forEach((r) => expect(inSheet(r)).toBe(true)));
  it('has at least 4 bodies, 6 hair, 8 clothes', () => {
    expect(CHARACTERS.bodies.length).toBeGreaterThanOrEqual(4);
    expect(CHARACTERS.hair.length).toBeGreaterThanOrEqual(6);
    expect(CHARACTERS.clothes.length).toBeGreaterThanOrEqual(8);
  });
  it('clothes colours are #rrggbb', () => CHARACTERS.clothes.forEach((c) => expect(c.color).toMatch(/^#[0-9a-f]{6}$/)));
  it('custom grids are 16x16 and use only their palette', () => Object.values(CUSTOM).forEach((g) => {
    expect(g.rows).toHaveLength(16);
    g.rows.forEach((row) => {
      expect(row).toHaveLength(16);
      [...row].forEach((ch) => expect(ch === '.' || ch in g.palette).toBe(true));
    });
  }));
  it('sheetRect uses the spacing', () => expect(sheetRect({ sheet: 'indoors', col: 2, row: 1 }))
    .toEqual({ sx: 2 * (16 + SHEETS.indoors.spacing), sy: 16 + SHEETS.indoors.spacing, w: 16, h: 16 }));
});
