import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dracoFiles } from '../draco';

describe('the Draco decoder', () => {
  it('serves three\'s own glTF decoder files', () => {
    const files = dracoFiles();
    expect(files.map((f) => f.name).sort()).toEqual(['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js']);
    for (const f of files) {
      expect(existsSync(f.path)).toBe(true);
      expect(f.path).toMatch(/three\/examples\/jsm\/libs\/draco\/gltf\//);
    }
  });
});
