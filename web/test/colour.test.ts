import { describe, expect, it } from 'vitest';
import { canvasParser, normaliseColour } from '../src/office/colour';
import { lookFor } from '../src/office/look2d';
import { mixHex } from '../src/office/render';
import { CHARACTERS } from '../src/office/sprites';

// What a browser canvas reads these back as.
const NAMED: Record<string, string> = { cyan: '#00ffff', red: '#ff0000', purple: '#800080', blue: '#0000ff' };
const fakeParser = (css: string): string | null => NAMED[css] ?? null;

describe('normaliseColour', () => {
  it('passes #rrggbb through, lower-cased, without the parser', () => {
    const never = (): string | null => { throw new Error('not called'); };
    expect(normaliseColour('#8B5CF6', '#888888', never)).toBe('#8b5cf6');
    expect(normaliseColour(' #123456 ', '#888888', never)).toBe('#123456');
  });
  it('expands #rgb', () => expect(normaliseColour('#0aF', '#888888', fakeParser)).toBe('#00aaff'));
  it('reads named colours through the parser', () => {
    expect(normaliseColour('cyan', '#888888', fakeParser)).toBe('#00ffff');
    expect(normaliseColour('purple', '#888888', fakeParser)).toBe('#800080');
  });
  it('falls back when the parser cannot read it', () => {
    expect(normaliseColour('not-a-colour', '#3b82f6', fakeParser)).toBe('#3b82f6');
    expect(normaliseColour('rgba(1, 2, 3, 0.5)', '#888888', () => 'rgba(1, 2, 3, 0.5)')).toBe('#888888');
  });
  it('falls back without a canvas (no DOM here)', () => {
    expect(canvasParser('cyan')).toBeNull();
    expect(normaliseColour('cyan', '#123456')).toBe('#123456');
  });
  it('a named roster colour no longer dresses everyone in charcoal', () => {
    const charcoal = CHARACTERS.clothes.find((c) => c.color === '#4f4f4f')!.ref;
    const teal = CHARACTERS.clothes.find((c) => c.color === '#37aaa5')!.ref;
    expect(lookFor(1, normaliseColour('cyan', '#888888', fakeParser)).clothes).toBe(teal);
    expect(lookFor(1, normaliseColour('red', '#888888', fakeParser)).clothes).not.toBe(charcoal);
    // The floor tint mixes a normalised colour, not NaN.
    expect(mixHex(normaliseColour('blue', '#888888', fakeParser), '#1e2230', 0.7)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
