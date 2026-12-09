/**
 * The breeze the trees sway in. Pure maths, no three.js: scene/sway.ts puts the same formula in the tree materials'
 * vertex shader, and swayAt is its mirror, so the unit tests can check what the shader draws.
 */

/**
 * amp: the slow sway at a twig tip (its two waves add up to at most 1.35 amp, about 0.12 tiles); slow and fast: those
 * waves' rates (radians per second); flutter and rate: the leaf cards' flutter, its size and rate; dir: the world
 * direction (three x, z) every tree sways along, a unit vector.
 */
export const BREEZE = { amp: 0.0888, flutter: 0.03, slow: 1.3, fast: 2.9, rate: 7, dir: [0.8, 0.6] } as const;

/**
 * The breeze repeats every 20π seconds (slow, fast and rate times 20π are whole turns), so the shader's float32 clock
 * is wrapped to it and stays precise however long the page is open.
 */
export const BREEZE_PERIOD = 20 * Math.PI;

/** How a tree's phase grows with where it stands: per tile of x and of app y (three's z). */
export const PHASE = { x: 0.37, y: 0.61 } as const;

/** Each tree's phase, from where it stands, so neighbours don't sway in step. */
export const phaseOf = (x: number, y: number): number => PHASE.x * x + PHASE.y * y;

/**
 * How far a vertex moves along BREEZE.dir at street time `t`, in tiles. `weight` is its sway weight (uv1.x: 0 at the
 * foot of the trunk, 1 at the highest twig tip), `phase` its tree's phaseOf, `flutterPhase` its leaf card's (uv1.y).
 * Only leaves flutter.
 */
export function swayAt(weight: number, t: number, phase: number, flutterPhase: number, leaf: boolean): number {
  const { amp, slow, fast, flutter, rate } = BREEZE;
  const sway = weight * weight * amp * (Math.sin(slow * t + phase) + 0.35 * Math.sin(fast * t + 1.7 * phase));
  return leaf ? sway + weight * flutter * Math.sin(rate * t + 2 * Math.PI * flutterPhase + phase) : sway;
}
