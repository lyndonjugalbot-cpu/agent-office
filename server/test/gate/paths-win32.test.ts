import { describe, expect, it } from 'vitest';
import { isInside, UNRESOLVABLE } from '../../src/gate/paths.js';

describe('gate paths cross-platform', () => {
  it('supports case-insensitive Windows drive paths when caseInsensitive is true', () => {
    expect(isInside('C:\\Users\\Alice\\Proj\\src\\a.ts', 'c:\\users\\alice\\proj', true)).toBe(true);
    expect(isInside('C:\\Users\\Alice\\Proj2\\a.ts', 'c:\\users\\alice\\proj', true)).toBe(false);
    expect(isInside('C:/Users/Alice/Proj/a.ts', 'C:\\Users\\Alice\\Proj', true)).toBe(true);
    expect(isInside(UNRESOLVABLE, 'C:\\Users\\Alice\\Proj', true)).toBe(false);
  });
});
