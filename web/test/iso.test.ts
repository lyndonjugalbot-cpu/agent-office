import { describe, expect, it } from 'vitest';
import { CAMERA_DIR, facingYaw, floorAt, outline, project, WALL_HIGH } from '../src/office/iso';

describe('iso', () => {
  it('a tile is a diamond √3 times as wide as tall', () => {
    const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => project({ x, y, h: 0 }));
    const [top, right, bottom, left] = c;
    expect(top.x).toBeCloseTo(0, 9); expect(top.y).toBeCloseTo(0, 9);
    expect(right.x).toBeCloseTo(Math.SQRT2 / 2, 9); expect(right.y).toBeCloseTo(1 / Math.sqrt(6), 9);
    expect(bottom.x).toBeCloseTo(0, 9); expect(bottom.y).toBeCloseTo(2 / Math.sqrt(6), 9);
    expect(left.x).toBeCloseTo(-Math.SQRT2 / 2, 9); expect(left.y).toBeCloseTo(1 / Math.sqrt(6), 9);
    expect((right.x - left.x) / (bottom.y - top.y)).toBeCloseTo(Math.sqrt(3), 9);
  });
  it('floorAt inverts project at h 0', () => {
    for (let i = 0; i < 20; i++) {
      const x = i * 1.7 - 5, y = 31 - i * 2.3;
      const f = floorAt(project({ x, y, h: 0 }));
      expect(f.x).toBeCloseTo(x, 9);
      expect(f.y).toBeCloseTo(y, 9);
    }
  });
  it('outline contains every corner of its box', () => {
    const rect = { x: 3, y: 2, w: 7, h: 4 };
    const b = outline(rect, WALL_HIGH);
    for (const x of [rect.x, rect.x + rect.w]) for (const y of [rect.y, rect.y + rect.h]) for (const h of [0, WALL_HIGH]) {
      const p = project({ x, y, h });
      expect(p.x).toBeGreaterThanOrEqual(b.minX - 1e-9); expect(p.x).toBeLessThanOrEqual(b.maxX + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(b.minY - 1e-9); expect(p.y).toBeLessThanOrEqual(b.maxY + 1e-9);
    }
    // And it is tight: the extremes are reached.
    expect(b.minX).toBeCloseTo(project({ x: rect.x, y: rect.y + rect.h, h: 0 }).x, 9);
    expect(b.maxX).toBeCloseTo(project({ x: rect.x + rect.w, y: rect.y, h: 0 }).x, 9);
    expect(b.minY).toBeCloseTo(project({ x: rect.x, y: rect.y, h: WALL_HIGH }).y, 9);
    expect(b.maxY).toBeCloseTo(project({ x: rect.x + rect.w, y: rect.y + rect.h, h: 0 }).y, 9);
  });
  it('height moves a point straight up the screen by h·√(2/3)', () => {
    const a = project({ x: 4, y: 7, h: 0 }), b = project({ x: 4, y: 7, h: 2 });
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(a.y - b.y).toBeCloseTo(2 * Math.sqrt(2 / 3), 9);
  });
  it('the camera direction is the unit diagonal', () => {
    expect(Math.hypot(...CAMERA_DIR)).toBeCloseTo(1, 9);
    expect(CAMERA_DIR[0]).toBeCloseTo(1 / Math.sqrt(3), 9);
  });
  it('facingYaw: down 0, right π/2, up π, left -π/2', () => {
    expect(facingYaw('down')).toBe(0);
    expect(facingYaw('right')).toBeCloseTo(Math.PI / 2, 9);
    expect(facingYaw('up')).toBeCloseTo(Math.PI, 9);
    expect(facingYaw('left')).toBeCloseTo(-Math.PI / 2, 9);
  });
});
