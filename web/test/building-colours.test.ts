import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { SLAB_TOP_COLOUR, WALL_COLOUR } from '../src/office/scene/Tower';
import { readGlb } from './glb';

const STOREY = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'office-look', 'storey.glb');

/** A material's base colour in the GLB, as #rrggbb (glTF stores it linear). */
function colourOf(name: string): string {
  const json = readGlb(STOREY) as { materials?: Array<{ name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }> };
  const f = json.materials?.find((m) => m.name === name)?.pbrMetallicRoughness?.baseColorFactor ?? [0, 0, 0];
  return `#${new Color().setRGB(f[0], f[1], f[2], 'srgb-linear').getHexString()}`;
}
const lum = (hex: string): number => { const c = new Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };

describe('the building in the sunset', () => {
  it('has walls and slab tops clearly lighter than the old graphite', () => {
    expect(lum(colourOf('wall'))).toBeGreaterThan(lum('#2b2c45') * 2.5);
    expect(lum(colourOf('slab_top'))).toBeGreaterThan(lum('#494b64') * 2);
  });
  it('draws the plain stand-in tower in the same colours as the model', () => {
    expect(colourOf('wall')).toBe(WALL_COLOUR);
    expect(colourOf('slab_top')).toBe(SLAB_TOP_COLOUR);
  });
});
