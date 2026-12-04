import { describe, expect, it } from 'vitest';
import {
  AGENT_PANEL_PX, clampCam, coveredWidth, framedBeside, frameRect, glideAt, shiftForPanel, overview, panBy, snapCam, toMap, toScreen, zoomAt, ZOOMS, type Cam,
} from '../src/office/camera2d';

const size = { w: 33 * 16, h: 18 * 16 };
const view = { width: 1100, height: 600 };
const lobby = { x: 264, y: 250 };
const cam: Cam = { cx: 264, cy: 144, zoom: 2 };
const at = { x: 700, y: 200 };

describe('camera', () => {
  it('overview picks the largest zoom that fits and centres the map', () => {
    expect(overview(size, view, lobby)).toEqual({ cx: 264, cy: 144, zoom: 2 });
    expect(overview(size, { width: 3000, height: 2000 }, lobby).zoom).toBe(4);
  });
  it('overview falls back to 0.5x on the lobby', () => {
    expect(overview({ w: 528, h: 4000 }, { width: 800, height: 600 }, { x: 264, y: 3900 })).toEqual({ cx: 264, cy: 3900, zoom: 0.5 });
  });
  it('overview clamps the fallback centre', () => {
    expect(overview({ w: 528, h: 4000 }, { width: 800, height: 600 }, { x: 264, y: 9000 }).cy).toBe(4000);
  });
  it('frameRect uses the largest zoom fitting the rect plus a tile of margin, centred', () => {
    // 240x144 rect + 32 margin = 272x176; at 3x it is 816x528 (fits 1100x600), at 4x 1088x704 (too tall).
    expect(frameRect({ x: 0, y: 0, w: 240, h: 144 }, view, size)).toEqual({ cx: 120, cy: 72, zoom: 3 });
  });
  it('frameRect clamps its centre', () => {
    const c = frameRect({ x: 500, y: 270, w: 28, h: 18 }, view, size);
    expect(c.cx).toBeLessThanOrEqual(size.w);
    expect(c.cy).toBeLessThanOrEqual(size.h);
  });
  it('zoomAt keeps the pointer point still', () => {
    const c = zoomAt(cam, view, at, 1, size);
    expect(c.zoom).toBe(3);
    const a = toMap(c, view, at), b = toMap(cam, view, at);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
    expect(zoomAt(cam, view, at, -1, size).zoom).toBe(1);
  });
  it('zoomAt steps from the nearest level when the zoom is off-grid (a glide cut short)', () => {
    const off: Cam = { ...cam, zoom: 2.148 };
    const inward = zoomAt(off, view, at, 1, size);
    expect(inward.zoom).toBe(3);
    expect(zoomAt(off, view, at, -1, size).zoom).toBe(1);
    expect(zoomAt({ ...cam, zoom: 2.7 }, view, at, -1, size).zoom).toBe(2);
    const a = toMap(inward, view, at), b = toMap(off, view, at);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
    // At the ends an off-grid zoom still lands on a level.
    expect(zoomAt({ ...cam, zoom: 4.2 }, view, at, 1, size).zoom).toBe(4);
    expect(zoomAt({ ...cam, zoom: 0.45 }, view, at, -1, size).zoom).toBe(0.5);
  });
  it('zoomAt stops at the ends', () => {
    expect(zoomAt({ ...cam, zoom: 4 }, view, at, 1, size).zoom).toBe(4);
    expect(zoomAt({ ...cam, zoom: 0.5 }, view, at, -1, size).zoom).toBe(0.5);
    expect(ZOOMS).toEqual([0.5, 1, 2, 3, 4]);
  });
  it('clamps the centre to the map', () => {
    expect(panBy(cam, 1e6, 1e6, view, size)).toMatchObject({ cx: 0, cy: 0 });
    expect(panBy(cam, -1e6, -1e6, view, size)).toMatchObject({ cx: size.w, cy: size.h });
  });
  it('panBy moves the centre against the drag', () => {
    expect(panBy(cam, 20, -10, view, size)).toEqual({ cx: 254, cy: 149, zoom: 2 });
  });
  it('toScreen and toMap round-trip', () => {
    const m = toMap(cam, view, toScreen(cam, view, { x: 37, y: 91 }));
    expect(m.x).toBeCloseTo(37, 9);
    expect(m.y).toBeCloseTo(91, 9);
    expect(toScreen(cam, view, { x: 264, y: 144 })).toEqual({ x: 550, y: 300 });
  });
  it('a glide eases and lands on the target', () => {
    const a: Cam = { cx: 0, cy: 0, zoom: 1 }, b: Cam = { cx: 100, cy: 50, zoom: 2 };
    const g = { from: a, to: b, start: 0 };
    expect(glideAt(g, 0)).toEqual({ cam: a, done: false });
    const mid = glideAt(g, 300);
    expect(mid.done).toBe(false);
    expect(mid.cam.cx).toBeCloseTo(50, 9);
    expect(glideAt(g, 150).cam.cx).toBeLessThan(25);
    expect(glideAt(g, 600)).toEqual({ cam: b, done: true });
    expect(glideAt(g, 9999)).toEqual({ cam: b, done: true });
  });
  it('snapCam lands on device pixels', () => {
    const c = snapCam({ cx: 10.37, cy: 5.11, zoom: 2 }, 2);
    expect((c.cx * 4) % 1).toBe(0);
    expect((c.cy * 4) % 1).toBe(0);
    expect(c.zoom).toBe(2);
  });
});

describe('framing beside the agent panel', () => {
  it('the panel covers its width only when enough view is left', () => {
    expect(coveredWidth(1100, false)).toBe(0);
    expect(coveredWidth(1100, true)).toBe(AGENT_PANEL_PX);
    expect(coveredWidth(448 + 320, true)).toBe(448);
    expect(coveredWidth(448 + 319, true)).toBe(0);
  });
  it('with nothing covered it is the plain framing', () => {
    const rect = { x: 0, y: 0, w: 240, h: 144 };
    expect(framedBeside(view, 0, (v) => frameRect(rect, v, size))).toEqual(frameRect(rect, view, size));
  });
  it('fits the room in the uncovered width and centres it there', () => {
    const big = { w: 2000, h: 2000 };
    const rect = { x: 400, y: 300, w: 240, h: 144 };
    const c = framedBeside(view, AGENT_PANEL_PX, (v) => frameRect(rect, v, big));
    // 652 px uncovered: 272 px of room plus margin fits at 2x (544), not 3x (816).
    expect(c.zoom).toBe(2);
    const centre = toScreen(c, view, { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
    expect(centre.x).toBeCloseTo((view.width - AGENT_PANEL_PX) / 2, 9);
    expect(centre.y).toBeCloseTo(view.height / 2, 9);
  });
  it('the overview fits the whole office in the uncovered width', () => {
    const c = framedBeside(view, AGENT_PANEL_PX, (v) => overview(size, v, lobby));
    expect(c.zoom).toBe(1); // 528 px wide: 2x (1056) no longer fits in 652 px
    expect(toScreen(c, view, { x: size.w / 2, y: size.h / 2 }).x).toBeCloseTo((view.width - AGENT_PANEL_PX) / 2, 9);
  });
  it('with the panel open the clamp allows the framing shift, so the next pan or zoom does not jump', () => {
    // The fallback overview at 0.5x on a small map: shifted 448 art px past the right edge.
    const c = framedBeside(view, AGENT_PANEL_PX, (v) => overview(size, v, lobby));
    const narrow = { width: 500, height: 600 };
    const z = framedBeside(narrow, AGENT_PANEL_PX, (v) => frameRect({ x: 480, y: 0, w: 48, h: 48 }, v, size));
    for (const cam0 of [c, z]) {
      expect(clampCam(cam0, size, AGENT_PANEL_PX)).toEqual(cam0);
      expect(panBy(cam0, 0, 0, view, size, AGENT_PANEL_PX)).toEqual(cam0);
    }
    expect(z.cx).toBeGreaterThan(size.w); // it really is past the plain clamp
    expect(clampCam(z, size).cx).toBe(size.w);
    // The bound is half the covered width, in map pixels at the camera's zoom.
    expect(clampCam({ cx: 1e6, cy: 0, zoom: 2 }, size, AGENT_PANEL_PX).cx).toBe(size.w + 112);
    // A zoom keeps the pointer point still without a jump back inside the plain clamp.
    const zoomed = zoomAt({ cx: size.w + 100, cy: 144, zoom: 1 }, view, { x: 550, y: 300 }, 1, size, AGENT_PANEL_PX);
    expect(zoomed.cx).toBeCloseTo(size.w + 100, 9);
  });
  it('a manual view moves sideways for the panel, keeping its zoom', () => {
    const c: Cam = { cx: 200, cy: 100, zoom: 2 };
    const opened = shiftForPanel(c, AGENT_PANEL_PX, true, size);
    expect(opened).toEqual({ cx: 312, cy: 100, zoom: 2 });
    expect(shiftForPanel(opened, AGENT_PANEL_PX, false, size)).toEqual(c);
    // What was at the view centre is now at the centre of the uncovered part.
    expect(toScreen(opened, view, { x: 200, y: 100 }).x).toBeCloseTo((view.width - AGENT_PANEL_PX) / 2, 9);
    // Too narrow to frame beside the panel: nothing moves.
    expect(shiftForPanel(c, 0, true, size)).toBe(c);
    // Clamped: near the right edge the shift stops at the panel-aware bound, and closing clamps to the map.
    expect(shiftForPanel({ cx: size.w, cy: 0, zoom: 2 }, AGENT_PANEL_PX, true, size).cx).toBe(size.w + 112);
    expect(shiftForPanel({ cx: size.w + 200, cy: 0, zoom: 2 }, AGENT_PANEL_PX, false, size).cx).toBe(size.w);
  });
});
