import { Frustum, Matrix4, OrthographicCamera, Sphere, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mayShow, shownSpots, spotBall, spotMatrix, SPOT_MARGIN, type Ball } from '../src/office/scene/cull';

/** A camera looking straight down at the origin from y = 100, seeing x and z in [-10, 10], and its frustum. */
function topDown(): Frustum {
  const cam = new OrthographicCamera(-10, 10, 10, -10, 1, 1000);
  cam.position.set(0, 100, 0);
  cam.up.set(0, 0, -1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
}

/** Light from straight overhead, a little toward +x: shadows fall toward -x. */
const LIGHT: readonly [number, number, number] = [0.5, 1, 0];
const ball = (x: number, y: number, z: number, r = 1): Ball => ({ x, y, z, r });

describe('which street trees may show', () => {
  const view = topDown();

  it('keeps a tree inside the view, or reaching into it', () => {
    expect(mayShow(view, ball(0, 2, 0), LIGHT, 0)).toBe(true);
    expect(mayShow(view, ball(10.5, 2, 0), LIGHT, 0)).toBe(true);
  });

  it('leaves out a tree whose ball and shadow are both outside the view', () => {
    expect(mayShow(view, ball(0, 2, 30), LIGHT, 0)).toBe(false);
    // Its shadow falls toward -x, away from the view.
    expect(mayShow(view, ball(-14, 2, 0), LIGHT, 0)).toBe(false);
  });

  it('keeps a tree outside the view whose shadow can fall inside it', () => {
    // At x 14, 10 up: its shadow reaches x 9 on the ground, inside the view.
    expect(mayShow(view, ball(14, 10, 0), LIGHT, 0)).toBe(true);
    // The same tree with the ground (and so its shadow's reach) cut short at 6 up stays out.
    expect(mayShow(view, ball(14, 10, 0), LIGHT, 6)).toBe(false);
  });

  it('lists the spots that may show, in order', () => {
    const balls = [ball(0, 2, 0), ball(0, 2, 30), ball(14, 10, 0), ball(5, 1, 5)];
    expect(shownSpots(balls, view, LIGHT, 0, [])).toEqual([0, 2, 3]);
  });
});

describe('a spot\'s ball', () => {
  it('is the model\'s sphere where the spot puts it, scaled, with the margin for the sway', () => {
    const sphere = new Sphere(new Vector3(1, 2, 0), 1.5);
    const m = spotMatrix({ x: 5, y: 3, h: 0.05, yaw: Math.PI / 2, scale: 2 }, new Matrix4());
    const b = spotBall(sphere, m);
    // A quarter turn takes the model's +x to three's -z.
    expect(b.x).toBeCloseTo(5);
    expect(b.y).toBeCloseTo(4.05);
    expect(b.z).toBeCloseTo(1);
    expect(b.r).toBeCloseTo(3 + SPOT_MARGIN);
  });

  it('is placed by the same matrix the instance is drawn with', () => {
    const m = spotMatrix({ x: -2, y: 7, h: -0.01, yaw: 1, scale: 1.1 }, new Matrix4());
    const p = new Vector3(0, 1, 0).applyMatrix4(m);
    expect(p.x).toBeCloseTo(-2);
    expect(p.y).toBeCloseTo(1.09);
    expect(p.z).toBeCloseTo(7);
  });
});
