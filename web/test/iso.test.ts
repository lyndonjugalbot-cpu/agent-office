import { describe, expect, it } from 'vitest';
import { CAMERA_DIR, cameraDir, depth, facingYaw, floorAt, nearSides, outline, project, WALL_HIGH } from '../src/office/iso';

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
  it('turn 1 turns the floor clockwise on screen', () => {
    const p = project({ x: 1, y: 0, h: 0 }, 1);
    expect(p.x).toBeCloseTo(-1 / Math.SQRT2); expect(p.y).toBeCloseTo(1 / Math.sqrt(6));
  });
  it.each([0, 1, 2, 3, 0.5])('round-trips screen to floor to screen at turn %s', (t) => {
    const s = project({ x: 7.3, y: 4.1, h: 0 }, t);
    const f = floorAt(s, t);
    expect(f.x).toBeCloseTo(7.3); expect(f.y).toBeCloseTo(4.1);
  });
  it('names the near walls for each turn', () => {
    expect(nearSides(0)).toEqual(['south', 'east']); expect(nearSides(1)).toEqual(['east', 'north']);
    expect(nearSides(2)).toEqual(['north', 'west']); expect(nearSides(3)).toEqual(['west', 'south']);
    expect(nearSides(3.6)).toEqual(['south', 'east']);
    expect(nearSides(-1)).toEqual(['west', 'south']);
  });
  it('turn 0 is the old projection and cameraDir(0) is CAMERA_DIR', () => {
    expect(cameraDir(0)[0]).toBeCloseTo(CAMERA_DIR[0]); expect(cameraDir(0)[2]).toBeCloseTo(CAMERA_DIR[2]);
    expect(depth(3, 4)).toBe(7);
  });
  it('the nearer corner has the larger depth at every turn', () => {
    // The corner a camera at cameraDir(t) looks at first: the one whose horizontal direction matches it.
    for (const t of [0, 1, 2, 3]) {
      const [dx, , dz] = cameraDir(t);
      const near = depth(dx * 10, dz * 10, t), far = depth(-dx * 10, -dz * 10, t);
      expect(near).toBeGreaterThan(far);
    }
  });
});
