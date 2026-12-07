import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAR_FORWARD_YAW, CAR_MODELS, CHARACTERS, CLIPS, CLOTHES_MATERIAL, FURNITURE, STREET_PROPS } from '../src/office/art';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const file = (url: string): string => join(PUBLIC, url);

interface Gltf {
  images?: { uri?: string }[];
  buffers?: { uri?: string }[];
  materials?: { name?: string }[];
  animations?: { name?: string }[];
}

function readGlb(path: string): Gltf {
  const b = readFileSync(path);
  expect(b.toString('ascii', 0, 4)).toBe('glTF');
  const len = b.readUInt32LE(12);
  return JSON.parse(b.toString('utf8', 20, 20 + len)) as Gltf;
}

const STREET = [...CAR_MODELS, ...Object.values(STREET_PROPS).filter((u): u is string => u !== null)];
const ALL = [...Object.values(FURNITURE), ...CHARACTERS, ...STREET];

describe('art index', () => {
  it('every model path exists under web/public', () => {
    for (const url of ALL) expect(existsSync(file(url)), url).toBe(true);
  });

  it('every external uri a model references exists', () => {
    for (const url of ALL) {
      const g = readGlb(file(url));
      for (const ref of [...(g.images ?? []), ...(g.buffers ?? [])]) {
        if (!ref.uri || ref.uri.startsWith('data:')) continue;
        expect(existsSync(join(dirname(file(url)), ref.uri)), `${url} -> ${ref.uri}`).toBe(true);
      }
    }
  });

  it('has at least 10 human characters', () => {
    expect(CHARACTERS.length).toBeGreaterThanOrEqual(10);
    for (const c of CHARACTERS) expect(c).not.toMatch(/robot|zombie|skeleton|alien|ghost|orc|monster/i);
  });

  it('every character has the walk and idle clips, and sit when CLIPS.sit is set', () => {
    for (const c of CHARACTERS) {
      const names = (readGlb(file(c)).animations ?? []).map((a) => a.name);
      expect(names, c).toContain(CLIPS.walk);
      expect(names, c).toContain(CLIPS.idle);
      if (CLIPS.sit) expect(names, c).toContain(CLIPS.sit);
    }
  });

  it('every character has CLOTHES_MATERIAL when it is set', () => {
    if (!CLOTHES_MATERIAL) return;
    for (const c of CHARACTERS) {
      const names = (readGlb(file(c)).materials ?? []).map((m) => m.name);
      expect(names, c).toContain(CLOTHES_MATERIAL);
    }
  });

  it('every street model path exists under web/public', () => {
    for (const url of STREET) expect(existsSync(file(url)), url).toBe(true);
  });

  it('there are at least 6 different car models', () => {
    expect(new Set(CAR_MODELS).size).toBeGreaterThanOrEqual(6);
  });

  it('has all street props, and a finite car yaw', () => {
    for (const k of ['lamp', 'trafficLight', 'treeA', 'treeB', 'treeC'] as const) expect(k in STREET_PROPS, k).toBe(true);
    expect(Number.isFinite(CAR_FORWARD_YAW)).toBe(true);
  });
});
