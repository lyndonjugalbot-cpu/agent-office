/**
 * Leaving out the street trees that cannot show. Every tree drawn costs its triangles twice (the view and the shadow
 * map), on screen or not, and in the building view about half the trees stand off screen. A tree is left out only
 * when it, and everything it could shade, is outside the camera's view, so nothing that shows changes.
 */
import { Euler, Matrix4, Quaternion, Vector3, type Frustum, type Sphere } from 'three';
import type { Spot } from './streetModels';

/** A sphere in the world: its centre and radius. */
export interface Ball { x: number; y: number; z: number; r: number }

/**
 * Added to every tree's radius, in tiles: the breeze moves a twig tip at most 0.15 (0.12, plus 0.03 of leaf flutter:
 * breeze.ts), the same in the world at every scale, and the rest covers the shadow's soft edge and bias.
 */
export const SPOT_MARGIN = 0.5;

/**
 * Whether a ball, or anything it can shade, may be inside the frustum. It can shade only what lies down the light's
 * path from it (`toLight` points up at the light, so the light travels along minus it), down to height `floor`. That
 * is all within the ball's radius of the path of its centre, followed until the ball's top would reach `floor`, so the
 * test is on that capsule. Conservative: false only when one plane has the whole capsule outside it.
 */
export function mayShow(frustum: Frustum, b: Ball, toLight: readonly [number, number, number], floor: number): boolean {
  const k = Math.max(0, (b.y + b.r - floor) / toLight[1]);
  const lx = b.x - toLight[0] * k, ly = b.y - toLight[1] * k, lz = b.z - toLight[2] * k;
  for (const p of frustum.planes) {
    const n = p.normal;
    if (n.x * b.x + n.y * b.y + n.z * b.z + p.constant < -b.r && n.x * lx + n.y * ly + n.z * lz + p.constant < -b.r) return false;
  }
  return true;
}

/** The indices of the balls that may show (mayShow), in order, into `out` (cleared first). */
export function shownSpots(
  balls: readonly Ball[], frustum: Frustum, toLight: readonly [number, number, number], floor: number, out: number[],
): number[] {
  out.length = 0;
  balls.forEach((b, i) => { if (mayShow(frustum, b, toLight, floor)) out.push(i); });
  return out;
}

const euler = new Euler(), quaternion = new Quaternion(), position = new Vector3(), scale = new Vector3();

/** The instance matrix of a model drawn at `p`: moved to it, turned by its yaw, scaled by its scale. */
export function spotMatrix(p: Spot, into: Matrix4): Matrix4 {
  return into.compose(position.set(p.x, p.h, p.y), quaternion.setFromEuler(euler.set(0, p.yaw, 0)), scale.setScalar(p.scale ?? 1));
}

/** The model's bounding sphere drawn with the instance matrix `m`, grown by SPOT_MARGIN. */
export function spotBall(sphere: Sphere, m: Matrix4): Ball {
  const c = sphere.center.clone().applyMatrix4(m);
  return { x: c.x, y: c.y, z: c.z, r: sphere.radius * m.getMaxScaleOnAxis() + SPOT_MARGIN };
}
