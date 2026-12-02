import { describe, expect, it } from 'vitest';
import {
  AGENT_PANEL_PX, cameraPosition, clampYaw, clampZoom, coveredWidth, easeInOutCubic, framedPose, frameDistance, lerpPose, MAX_YAW,
  ZOOM_MAX, ZOOM_MIN,
} from '../src/office3d/camera-math';

const rect = (width: number, depth: number) => ({ x: 0, z: 0, width, depth });

describe('frameDistance', () => {
  it('grows with the area to frame', () => expect(frameDistance(rect(20, 30), 45, 1.5)).toBeGreaterThan(frameDistance(rect(10, 6), 45, 1.5)));
  it('backs off on a narrow viewport', () => expect(frameDistance(rect(20, 10), 45, 0.5)).toBeGreaterThan(frameDistance(rect(20, 10), 45, 2)));
  it('keeps every corner of the rect inside the view', () => {
    // Camera at yaw 0 and 45° pitch, looking at the rect centre (the origin here) from `d` away.
    for (const [w, depth, aspect] of [[20, 10, 1], [20.5, 30, 1.6], [10, 5.5, 0.6]]) {
      const d = frameDistance(rect(w, depth), 45, aspect);
      const tanV = Math.tan((22.5 * Math.PI) / 180);
      const s = Math.SQRT1_2;
      for (const x of [-w / 2, w / 2]) for (const z of [-depth / 2, depth / 2]) for (const y of [0, 2]) {
        const forward = d - (y * s + z * s);
        const up = y * s - z * s;
        expect(Math.abs(up) / forward).toBeLessThanOrEqual(tanV);
        expect(Math.abs(x) / forward).toBeLessThanOrEqual(tanV * aspect);
      }
    }
  });
  it('is not far looser than needed', () => {
    // A square seen at 45°: the fit is tight to within the margin, not a bounding-sphere overestimate.
    expect(frameDistance(rect(20, 10), 45, 1.5)).toBeLessThan(35);
  });
});

describe('camera limits', () => {
  it('yaw is limited to ±45°', () => {
    expect(MAX_YAW).toBeCloseTo(Math.PI / 4);
    expect(clampYaw(2)).toBeCloseTo(Math.PI / 4);
    expect(clampYaw(-2)).toBeCloseTo(-Math.PI / 4);
    expect(clampYaw(0.1)).toBe(0.1);
  });
  it('zoom is limited to 0.6–2×', () => {
    expect([ZOOM_MIN, ZOOM_MAX]).toEqual([0.6, 2]);
    expect(clampZoom(0.1)).toBe(0.6);
    expect(clampZoom(5)).toBe(2);
    expect(clampZoom(1.2)).toBe(1.2);
  });
  it('eases from 0 to 1', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
    expect(easeInOutCubic(2)).toBe(1);
  });
});

describe('camera pose', () => {
  it('a framed pose is straight on at zoom 1', () =>
    expect(framedPose(3, 4, 20)).toEqual({ x: 3, z: 4, dist: 20, yaw: 0, zoom: 1 }));

  it('blends every part of the pose, yaw and zoom included', () => {
    const from = { x: 0, z: 0, dist: 10, yaw: MAX_YAW, zoom: 2 };
    const to = framedPose(10, 20, 30);
    const out = { x: 0, z: 0, dist: 0, yaw: 0, zoom: 0 };
    expect(lerpPose(from, to, 0.5, out)).toEqual({ x: 5, z: 10, dist: 20, yaw: MAX_YAW / 2, zoom: 1.5 });
    expect(lerpPose(from, to, 1, out)).toEqual(to);
    expect(lerpPose(from, to, 0, out)).toEqual(from);
  });

  it('at yaw 0 the camera sits in front of the target at a 45° pitch', () => {
    const [x, y, z] = cameraPosition(framedPose(5, 10, 20), [0, 0, 0]);
    expect(x).toBeCloseTo(5);
    expect(y).toBeCloseTo(20 * Math.SQRT1_2);
    expect(z).toBeCloseTo(-10 + 20 * Math.SQRT1_2);
  });

  it('zoom scales the distance and yaw turns around the target', () => {
    const [x, y, z] = cameraPosition({ x: 0, z: 0, dist: 10, yaw: Math.PI / 4, zoom: 2 }, [0, 0, 0]);
    expect(Math.hypot(x, y, z)).toBeCloseTo(20);
    expect(x).toBeCloseTo(z);
    expect(x).toBeGreaterThan(0);
  });
});

describe('coveredWidth', () => {
  it('is the panel width while the panel is open on a wide canvas', () => expect(coveredWidth(1056, true)).toBe(AGENT_PANEL_PX));
  it('is 0 when the panel is closed or would leave too little to frame', () => {
    expect(coveredWidth(1056, false)).toBe(0);
    expect(coveredWidth(600, true)).toBe(0);
  });
});
