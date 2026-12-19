import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial, ShaderLib, type Material, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { makeBreeze } from '../src/office/scene/sway';

/** Runs a material's onBeforeCompile on three's own shader source, as the renderer would; no WebGL needed. */
function compile(m: Material, lib: { vertexShader: string; fragmentShader: string }): WebGLProgramParametersWithUniforms {
  const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  m.onBeforeCompile(shader as WebGLProgramParametersWithUniforms, {} as WebGLRenderer);
  return shader as WebGLProgramParametersWithUniforms;
}

// The patch replaces `#include <begin_vertex>`: if three renamed that chunk, the replace would silently do nothing and
// the trees would stand still. The sway block only gets in through that replace, so look for it.
describe('the sway patch', () => {
  for (const leaf of [false, true]) {
    const kind = leaf ? 'leaves' : 'wood';
    it(`moves the vertices of the standard material (${kind})`, () => {
      const breeze = makeBreeze();
      const m = new MeshStandardMaterial();
      breeze.patch(m, leaf);
      const out = compile(m, ShaderLib.standard);
      expect(out.vertexShader).not.toBe(ShaderLib.standard.vertexShader);
      expect(out.vertexShader).toContain('uWind');
      expect(out.vertexShader).toMatch(/#include <begin_vertex>[\s\S]*transformed \+= breezeD;/);
      expect(out.uniforms.uWind).toBe(breeze.uniform);
      // The drawn leaves also get the fading cut-out, in place of three's alpha test.
      if (leaf) expect(out.fragmentShader).toContain('alphaTest * opacity');
      else expect(out.fragmentShader).toBe(ShaderLib.standard.fragmentShader);
    });
    it(`moves the vertices of the depth material for the shadows (${kind})`, () => {
      const breeze = makeBreeze();
      const out = compile(breeze.depth(null, leaf), ShaderLib.depth);
      expect(out.vertexShader).not.toBe(ShaderLib.depth.vertexShader);
      expect(out.vertexShader).toContain('uWind');
      expect(out.vertexShader).toMatch(/#include <begin_vertex>[\s\S]*transformed \+= breezeD;/);
      expect(out.uniforms.uWind).toBe(breeze.uniform);
      breeze.dispose();
    });
  }
});
