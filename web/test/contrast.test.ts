import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const theme = /@theme\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const raw: Record<string, string> = {};
for (const m of theme.matchAll(/--color-([\w-]+):\s*([^;]+);/g)) raw[m[1]!] = m[2]!.trim();
const tokens = raw;

type Rgba = [number, number, number, number];
function parse(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgb = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  throw new Error(`unsupported colour ${value}`);
}

/** A token's opaque colour: alpha colours are composited over `night`. */
function token(name: string): [number, number, number] {
  const [r, g, b, a] = parse(raw[name] ?? '');
  if (a === 1) return [r, g, b];
  const [nr, ng, nb] = parse(raw['night'] ?? '');
  return [r * a + nr * (1 - a), g * a + ng * (1 - a), b * a + nb * (1 - a)];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const pairs: Array<[fg: string, bg: string, min: number]> = [
  ['ink', 'night', 4.5], ['ink', 'surface', 4.5], ['muted', 'surface', 4.5],
  ['ink', 'accent-strong', 4.5], ['money', 'money-bg', 4.5],
  ['warn', 'surface', 4.5], ['danger', 'surface', 4.5], ['ink', 'sign', 4.5],
];

describe('dusk theme contrast', () => {
  it.each(pairs)('%s on %s meets %d:1', (fg, bg, min) => expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(min));
  it('defines every token', () => expect(Object.keys(tokens)).toEqual(expect.arrayContaining(
    ['night', 'night-2', 'surface', 'line', 'ink', 'muted', 'accent', 'accent-strong', 'money', 'money-bg', 'warn', 'danger', 'sign'])));
});
