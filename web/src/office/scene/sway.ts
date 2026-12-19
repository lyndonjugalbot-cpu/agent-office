/**
 * The breeze in the tree materials: a small vertex-shader patch that moves each vertex along the breeze's world
 * direction, and a matching depth material so the trees' shadows are leaf-shaped and sway with them.
 */
import { MeshDepthMaterial, RGBADepthPacking, type Material, type Texture } from 'three';
import { BREEZE, PHASE } from '../breeze';

export interface Breeze {
  /** The street clock (`streetTime`, wrapped to BREEZE_PERIOD), shared by every material the breeze patched. */
  uniform: { value: number };
  /**
   * Makes `m` sway; `leaf` adds the leaf cards' flutter, and keeps the leaves cut out by their texture alone while the
   * street fades. Call it before `m` is first drawn.
   */
  patch(m: Material, leaf: boolean): void;
  /** A depth material for a patched mesh's shadow (its customDepthMaterial), cut out by `map` for leaves. */
  depth(map: Texture | null, leaf: boolean): MeshDepthMaterial;
  /** Frees the depth materials it made. The materials it patched belong to their owner. */
  dispose(): void;
}

/** A GLSL float literal. */
const float = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

const DECLARE = /* glsl */ `
#ifndef USE_UV1
attribute vec2 uv1;
#endif
uniform float uWind;
`;

/**
 * The offset, added to `transformed` once three has set it. Its length is swayAt in breeze.ts, line for line: keep the
 * two in step (breeze.test.ts checks swayAt). uv1.x is the sway weight and uv1.y a leaf card's flutter phase; the
 * phase comes from where the instance stands. The world direction goes into the instance's own space through the
 * inverse of its rotation and scale (rotation times uniform scale s: transpose / s²), so every tree sways the same
 * world way, whatever its yaw and scale.
 */
const offset = (leaf: boolean): string => /* glsl */ `
#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec3 breezeAt = instanceMatrix[3].xyz;
  #else
    vec3 breezeAt = vec3(0.0);
  #endif
  float breezePhase = ${float(PHASE.x)} * breezeAt.x + ${float(PHASE.y)} * breezeAt.z;
  float breezeW = uv1.x;
  float breezeLen = breezeW * breezeW * ${float(BREEZE.amp)}
    * (sin(${float(BREEZE.slow)} * uWind + breezePhase) + 0.35 * sin(${float(BREEZE.fast)} * uWind + 1.7 * breezePhase));
  ${leaf ? `breezeLen += breezeW * ${float(BREEZE.flutter)} * sin(${float(BREEZE.rate)} * uWind + 6.283185307 * uv1.y + breezePhase);` : ''}
  vec3 breezeD = vec3(${float(BREEZE.dir[0])}, 0.0, ${float(BREEZE.dir[1])}) * breezeLen;
  #ifdef USE_INSTANCING
    breezeD = transpose(mat3(instanceMatrix)) * breezeD / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
  #endif
  transformed += breezeD;
}
`;

/**
 * three tests the alpha after the opacity is multiplied in, so while the street fades (setOpacity) every leaf would
 * drop out at once at half opacity. Testing against alphaTest times the opacity cuts the leaves by their texture alone.
 */
const FADING_CUTOUT = /* glsl */ `
#ifdef USE_ALPHATEST
  if ( diffuseColor.a < alphaTest * opacity ) discard;
#endif
`;

export function makeBreeze(): Breeze {
  const uniform = { value: 0 };
  const made: MeshDepthMaterial[] = [];
  const sway = (m: Material, leaf: boolean, fading: boolean): void => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = uniform;
      shader.vertexShader = DECLARE + shader.vertexShader.replace('#include <begin_vertex>', offset(leaf));
      if (fading) shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', FADING_CUTOUT);
    };
    // Patched and plain materials of the same kind must not share a program, nor wood and leaves.
    m.customProgramCacheKey = () => (leaf ? 'breeze-leaf' : 'breeze-wood');
  };
  return {
    uniform,
    // A drawn leaf material also gets the fading cut-out; a depth material has no opacity to fade.
    patch: (m, leaf) => sway(m, leaf, leaf),
    depth(map, leaf) {
      // three's shadow pass copies the mesh material's map, alphaTest and side onto this each frame; set the same here.
      const d = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: leaf ? map : null, alphaTest: leaf ? 0.5 : 0 });
      sway(d, leaf, false);
      made.push(d);
      return d;
    },
    // Kept after disposing: under StrictMode an effect's cleanup runs and the same materials are drawn again.
    dispose() {
      made.forEach((d) => d.dispose());
    },
  };
}
