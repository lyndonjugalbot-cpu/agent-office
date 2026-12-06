import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cameraDir, project } from '../src/office/iso';

describe('driver camera', () => {
  it.each([0, 1, 2, 3])('a three.js camera along cameraDir(%s) draws where project says', (t) => {
    const cam = new OrthographicCamera(-400, 400, 300, -300, 1, 1000);
    const target = new Vector3(10, 0, 7);
    cam.position.copy(target).addScaledVector(new Vector3(...cameraDir(t)), 200);
    cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    for (const p of [{ x: 3, h: 0, y: 2 }, { x: 15, h: 2.5, y: 9 }]) {
      const ndc = new Vector3(p.x, p.h, p.y).project(cam);
      const want = project(p, t), c = project({ x: 10, h: 0, y: 7 }, t);
      expect(ndc.x * 400).toBeCloseTo(want.x - c.x, 4);
      expect(-ndc.y * 300).toBeCloseTo(want.y - c.y, 4);
    }
  });
});
