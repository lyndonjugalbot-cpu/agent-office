/** Turns any CSS colour into #rrggbb, or null when it is not an opaque colour the parser understands. */
export type ColourParser = (css: string) => string | null;

const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;

/** Hex colours need no parser: #rgb and #rrggbb, lower-cased. Anything else is null. */
function hexOnly(css: string): string | null {
  const c = css.trim();
  if (HEX6.test(c)) return c.toLowerCase();
  const m = HEX3.exec(c);
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase() : null;
}

const cache = new Map<string, string | null>();
let probe: CanvasRenderingContext2D | null | undefined;

/**
 * The browser's own reading of a CSS colour (named colours such as `cyan`, rgb(), hsl()): a 2D context's fillStyle
 * reads back as #rrggbb for an opaque colour. Null where there is no 2D canvas (tests run without one) or the colour
 * is invalid or translucent.
 */
export const canvasParser: ColourParser = (css) => {
  if (cache.has(css)) return cache.get(css)!;
  if (probe === undefined) {
    try {
      probe = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    } catch {
      probe = null;
    }
  }
  let out: string | null = null;
  if (probe) {
    // Two different starting colours: an invalid value leaves fillStyle unchanged, so it reads back differently.
    probe.fillStyle = '#000000';
    probe.fillStyle = css;
    const a = String(probe.fillStyle);
    probe.fillStyle = '#ffffff';
    probe.fillStyle = css;
    const b = String(probe.fillStyle);
    out = a === b ? hexOnly(a) : null;
  }
  cache.set(css, out);
  return out;
};

/** `css` as #rrggbb: hex is read directly, anything else through `parse`; `fallback` when neither works. */
export function normaliseColour(css: string, fallback: string, parse: ColourParser = canvasParser): string {
  const hex = hexOnly(css);
  if (hex) return hex;
  const parsed = parse(css.trim());
  return (parsed && hexOnly(parsed)) ?? fallback;
}

/** Neutral grey for a colour nothing can read. */
export const FALLBACK_COLOUR = '#888888';
