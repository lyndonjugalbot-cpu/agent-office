import { describe, expect, it } from 'vitest';
import { hashId, lookFor } from '../src/office/look2d';
import { CHARACTERS, type CharacterLayers } from '../src/office/sprites';

const fnv1a = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
};
const ref = (col: number) => ({ sheet: 'characters' as const, col, row: 0 });

describe('lookFor', () => {
  it('same id, same look', () => expect(lookFor(7, '#ff0000')).toEqual(lookFor(7, '#ff0000')));
  it('hashId is FNV-1a', () => {
    for (const id of [0, 1, 42, 1000]) expect(hashId(id)).toBe(fnv1a(`agent:${id}`));
  });
  it('picks layers by the hash slices', () => {
    const h = hashId(3);
    const l = lookFor(3, '#888888');
    expect(l.body).toBe(CHARACTERS.bodies[h % CHARACTERS.bodies.length]);
    expect(l.hair).toBe(CHARACTERS.hair[(h >>> 8) % CHARACTERS.hair.length]);
    const a = (h >>> 16) % (CHARACTERS.accessories.length + 1);
    expect(l.accessory).toBe(a === 0 ? null : CHARACTERS.accessories[a - 1]);
  });
  it('some agents have no accessory and some have one', () => {
    const acc = Array.from({ length: 60 }, (_, i) => lookFor(i, '#888888').accessory);
    expect(acc.some((a) => a === null)).toBe(true);
    expect(acc.some((a) => a !== null)).toBe(true);
  });
  it('clothes nearest the agent colour', () => {
    const layers: CharacterLayers = { ...CHARACTERS, clothes: [{ ref: ref(1), color: '#ff0000' }, { ref: ref(2), color: '#00ff00' }] };
    expect(lookFor(1, '#ee1111', layers).clothes).toBe(layers.clothes[0].ref);
    expect(lookFor(1, '#11ee11', layers).clothes).toBe(layers.clothes[1].ref);
  });
  it('a colour tie goes to the lowest index', () => {
    const layers: CharacterLayers = { ...CHARACTERS, clothes: [{ ref: ref(1), color: '#000000' }, { ref: ref(2), color: '#000002' }] };
    expect(lookFor(1, '#000001', layers).clothes).toBe(layers.clothes[0].ref);
  });
});
