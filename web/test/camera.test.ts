import { describe, expect, it } from 'vitest';
import { towerHeight } from '../src/office/tower';
import { GROUND, STREET_FRAME } from '../src/office/street';
import { OrthographicCamera, Vector3 } from 'three';
import {
  AGENT_PANEL_PX, clampCam, TURN_MS, coveredWidth, framedBeside, frameRect, glideAt, overview, panBy, shiftForPanel, toFloor, toScreen, zoomAt, ZOOMS, type Cam,
} from '../src/office/camera';
import { cameraDir, floorAt, outline, project, WALL_HIGH, type Bounds } from '../src/office/iso';

const size = { w: 33, h: 18, top: WALL_HIGH };
const view = { width: 1100, height: 600 };
const cam: Cam = { cx: 16.5, cy: 9, zoom: 24, turn: 0 };
const at = { x: 700, y: 200 };
const office = { x: 0, y: 0, w: size.w, h: size.h };

const fits = (b: Bounds, zoom: number, v = view): boolean =>
  (b.maxX - b.minX) * zoom <= v.width + 1e-9 && (b.maxY - b.minY) * zoom <= v.height + 1e-9;
const centreOf = (c: Cam) => project({ x: c.cx, y: c.cy, h: 0 });
const boxCentre = (b: Bounds) => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });

describe('camera', () => {
  it('toScreen matches three.js', () => {
    const c: Cam = { cx: 12.3, cy: 7.8, zoom: 36, turn: 0 };
    const v = { width: 900, height: 640 };
    const t = new OrthographicCamera(-v.width / 2, v.width / 2, v.height / 2, -v.height / 2, 0.1, 1000);
    t.zoom = c.zoom;
    t.position.set(c.cx, 0, c.cy).add(new Vector3(...cameraDir(0)).multiplyScalar(200));
    t.lookAt(c.cx, 0, c.cy);
    t.updateProjectionMatrix();
    t.updateMatrixWorld(true);
    for (let i = 0; i < 10; i++) {
      const p = { x: i * 3.1 - 2, h: (i % 4) * 0.7, y: 20 - i * 1.9 };
      const n = new Vector3(p.x, p.h, p.y).project(t);
      const s = toScreen(c, v, p);
      expect(s.x).toBeCloseTo((n.x + 1) / 2 * v.width, 6);
      expect(s.y).toBeCloseTo((1 - n.y) / 2 * v.height, 6);
    }
  });
  it('overview fits the whole office outline at the largest level', () => {
    const b = outline(office, WALL_HIGH);
    const c = overview(size, view);
    expect(fits(b, c.zoom)).toBe(true);
    const next = ZOOMS[ZOOMS.indexOf(c.zoom as never) + 1];
    if (next !== undefined) expect(fits(b, next)).toBe(false);
    expect(centreOf(c).x).toBeCloseTo(boxCentre(b).x, 9);
    expect(centreOf(c).y).toBeCloseTo(boxCentre(b).y, 9);
    expect(overview(size, { width: 6000, height: 4000 }).zoom).toBe(80);
  });
  it('overview falls back to 16, centred on the outline, when nothing fits', () => {
    const tall = { w: 33, h: 400, top: WALL_HIGH };
    const c = overview(tall, { width: 800, height: 600 });
    expect(c.zoom).toBe(16);
    const b = outline({ x: 0, y: 0, w: 33, h: 400 }, WALL_HIGH);
    expect(centreOf(c).x).toBeCloseTo(boxCentre(b).x, 9);
    expect(centreOf(c).y).toBeCloseTo(boxCentre(b).y, 9);
  });
  it('frameRect includes the full-height walls of the room', () => {
    const rect = { x: 2, y: 3, w: 15, h: 8 };
    const c = frameRect(rect, view, size);
    const grown = outline({ x: 1, y: 2, w: 17, h: 10 }, WALL_HIGH);
    expect(fits(grown, c.zoom)).toBe(true);
    const next = ZOOMS[ZOOMS.indexOf(c.zoom as never) + 1];
    if (next !== undefined) expect(fits(grown, next)).toBe(false);
    expect(c.zoom).toBe(36);
  });
  it('frameRect clamps its centre', () => {
    const c = frameRect({ x: 31, y: 16, w: 2, h: 2 }, view, size);
    const b = outline(office, WALL_HIGH), s = centreOf(c);
    expect(s.x).toBeLessThanOrEqual(b.maxX + 1e-9);
    expect(s.y).toBeLessThanOrEqual(b.maxY + 1e-9);
  });
  it('zoomAt keeps the floor point under the pointer still', () => {
    const c = zoomAt(cam, view, at, 1, size);
    expect(c.zoom).toBe(36);
    const a = toFloor(c, view, at), b = toFloor(cam, view, at);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
    expect(zoomAt(cam, view, at, -1, size).zoom).toBe(16);
  });
  it('zoomAt steps from the nearest level when the zoom is off-grid (a glide cut short)', () => {
    const off: Cam = { ...cam, zoom: 26, turn: 0 };
    const inward = zoomAt(off, view, at, 1, size);
    expect(inward.zoom).toBe(36);
    expect(zoomAt(off, view, at, -1, size).zoom).toBe(16);
    expect(zoomAt({ ...cam, zoom: 31, turn: 0 }, view, at, -1, size).zoom).toBe(24);
    const a = toFloor(inward, view, at), b = toFloor(off, view, at);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
    expect(zoomAt({ ...cam, zoom: 90, turn: 0 }, view, at, 1, size).zoom).toBe(80);
    expect(zoomAt({ ...cam, zoom: 12, turn: 0 }, view, at, -1, size).zoom).toBe(16);
  });
  it('zoomAt stops at the ends', () => {
    expect(zoomAt({ ...cam, zoom: 80, turn: 0 }, view, at, 1, size).zoom).toBe(80);
    expect(zoomAt({ ...cam, zoom: 16, turn: 0 }, view, at, -1, size).zoom).toBe(16);
    expect(ZOOMS).toEqual([16, 24, 36, 54, 80]);
  });
  it('clamps the centre to the office outline', () => {
    const b = outline(office, WALL_HIGH);
    const lo = centreOf(panBy(cam, 1e6, 1e6, view, size));
    expect(lo.x).toBeCloseTo(b.minX, 9);
    expect(lo.y).toBeCloseTo(b.minY, 9);
    const hi = centreOf(panBy(cam, -1e6, -1e6, view, size));
    expect(hi.x).toBeCloseTo(b.maxX, 9);
    expect(hi.y).toBeCloseTo(b.maxY, 9);
  });
  it('panBy moves the centre against the drag', () => {
    const c = panBy(cam, 24, -12, view, size);
    const s0 = centreOf(cam), s1 = centreOf(c);
    expect(s1.x).toBeCloseTo(s0.x - 1, 9);
    expect(s1.y).toBeCloseTo(s0.y + 0.5, 9);
    expect(c.zoom).toBe(24);
  });
  it('toScreen and toFloor round-trip', () => {
    const m = toFloor(cam, view, toScreen(cam, view, { x: 7, h: 0, y: 11 }));
    expect(m.x).toBeCloseTo(7, 9);
    expect(m.y).toBeCloseTo(11, 9);
    const s = toScreen(cam, view, { x: cam.cx, h: 0, y: cam.cy });
    expect(s.x).toBeCloseTo(550, 9);
    expect(s.y).toBeCloseTo(300, 9);
  });
  it('a glide eases and lands on the target', () => {
    const a: Cam = { cx: 0, cy: 0, zoom: 16, turn: 0 }, b: Cam = { cx: 100, cy: 50, zoom: 32, turn: 0 };
    const g = { from: a, to: b, start: 0, ms: 600 };
    expect(glideAt(g, 0)).toEqual({ cam: a, done: false });
    const mid = glideAt(g, 300);
    expect(mid.done).toBe(false);
    expect(mid.cam.cx).toBeCloseTo(50, 9);
    expect(glideAt(g, 150).cam.cx).toBeLessThan(25);
    expect(glideAt(g, 600)).toEqual({ cam: b, done: true });
    expect(glideAt(g, 9999)).toEqual({ cam: b, done: true });
  });
});

describe('framing beside the agent panel', () => {
  it('the panel covers its width only when enough view is left', () => {
    expect(coveredWidth(1100, false)).toBe(0);
    expect(coveredWidth(1100, true)).toBe(AGENT_PANEL_PX);
    expect(coveredWidth(448 + 320, true)).toBe(448);
    expect(coveredWidth(448 + 319, true)).toBe(0);
  });
  it('coveredWidth is 0 when the view is narrower than the panel allows', () => {
    expect(coveredWidth(500, true)).toBe(0);
    expect(coveredWidth(AGENT_PANEL_PX, true)).toBe(0);
  });
  it('with nothing covered it is the plain framing', () => {
    const rect = { x: 0, y: 0, w: 15, h: 9 };
    expect(framedBeside(view, 0, (v) => frameRect(rect, v, size))).toEqual(frameRect(rect, view, size));
  });
  it('framedBeside centres the room in the uncovered part', () => {
    const big = { w: 200, h: 200, top: WALL_HIGH };
    const rect = { x: 40, y: 30, w: 15, h: 9 };
    const c = framedBeside(view, AGENT_PANEL_PX, (v) => frameRect(rect, v, big));
    const grown = outline({ x: 39, y: 29, w: 17, h: 11 }, WALL_HIGH);
    expect(fits(grown, c.zoom, { width: view.width - AGENT_PANEL_PX, height: view.height })).toBe(true);
    const g = boxCentre(grown);
    const mid = toScreen(c, view, { ...floorAt(g), h: 0 });
    expect(mid.x).toBeCloseTo((view.width - AGENT_PANEL_PX) / 2, 6);
    expect(mid.y).toBeCloseTo(view.height / 2, 6);
  });
  it('the overview fits the whole office in the uncovered width', () => {
    const c = framedBeside(view, AGENT_PANEL_PX, (v) => overview(size, v));
    const b = outline(office, WALL_HIGH);
    expect(fits(b, c.zoom, { width: view.width - AGENT_PANEL_PX, height: view.height })).toBe(true);
    expect(toScreen(c, view, { ...floorAt(boxCentre(b)), h: 0 }).x).toBeCloseTo((view.width - AGENT_PANEL_PX) / 2, 6);
  });
  it('with the panel open the clamp allows the framing shift, so the next pan or zoom does not jump', () => {
    const c = framedBeside(view, AGENT_PANEL_PX, (v) => overview(size, v));
    for (const cam0 of [c]) {
      expect(clampCam(cam0, size, AGENT_PANEL_PX)).toEqual(cam0);
      expect(panBy(cam0, 0, 0, view, size, AGENT_PANEL_PX)).toEqual(cam0);
    }
    const b = outline(office, WALL_HIGH);
    // The bound is half the covered width, in zoom-1 screen units at the camera's zoom.
    const far = clampCam({ cx: 1e6, cy: 0, zoom: 32, turn: 0 }, size, AGENT_PANEL_PX);
    expect(centreOf(far).x).toBeCloseTo(b.maxX + AGENT_PANEL_PX / 2 / 32, 9);
    expect(centreOf(clampCam({ cx: 1e6, cy: 0, zoom: 32, turn: 0 }, size)).x).toBeCloseTo(b.maxX, 9);
    // A zoom keeps the pointer point still without a jump back inside the plain clamp.
    const right = floorAt({ x: b.maxX + 5, y: 0 });
    const start: Cam = { cx: right.x, cy: right.y, zoom: 16, turn: 0 };
    const zoomed = zoomAt(start, view, { x: 550, y: 300 }, 1, size, AGENT_PANEL_PX);
    expect(centreOf(zoomed).x).toBeCloseTo(b.maxX + 5, 9);
  });
  it('a manual view moves sideways for the panel, keeping its zoom', () => {
    const c: Cam = { cx: 12, cy: 6, zoom: 24, turn: 0 };
    const opened = shiftForPanel(c, AGENT_PANEL_PX, true, size);
    expect(opened.zoom).toBe(24);
    expect(centreOf(opened).x).toBeCloseTo(centreOf(c).x + 448 / 2 / 24, 9);
    expect(centreOf(opened).y).toBeCloseTo(centreOf(c).y, 9);
    const closed = shiftForPanel(opened, AGENT_PANEL_PX, false, size);
    expect(closed.cx).toBeCloseTo(c.cx, 9);
    expect(closed.cy).toBeCloseTo(c.cy, 9);
    // What was at the view centre is now at the centre of the uncovered part.
    expect(toScreen(opened, view, { x: 12, h: 0, y: 6 }).x).toBeCloseTo((view.width - AGENT_PANEL_PX) / 2, 9);
    // Too narrow to frame beside the panel: nothing moves.
    expect(shiftForPanel(c, 0, true, size)).toBe(c);
    // Clamped at the panel-aware bound; closing clamps to the outline.
    const b = outline(office, WALL_HIGH);
    const edge = floorAt({ x: b.maxX, y: 0 });
    const shifted = shiftForPanel({ cx: edge.x, cy: edge.y, zoom: 32, turn: 0 }, AGENT_PANEL_PX, true, size);
    expect(centreOf(shifted).x).toBeCloseTo(b.maxX + 448 / 2 / 32, 9);
    const back = shiftForPanel(shifted, AGENT_PANEL_PX, false, size);
    expect(centreOf(back).x).toBeLessThanOrEqual(b.maxX + 1e-9);
  });
});

describe('rotation', () => {
  const floorSize = { w: 22, h: 15, top: WALL_HIGH };
  it('the building overview fits the whole tower', () => {
    const tower = { w: 22, h: 15, top: towerHeight(8) };
    const v = { width: 1440, height: 900 };
    const c = overview(tower, v);
    const b = outline({ x: 0, y: 0, w: 22, h: 15 }, tower.top);
    expect(fits(b, c.zoom, v)).toBe(true);
    const next = ZOOMS[ZOOMS.indexOf(c.zoom as never) + 1];
    if (next !== undefined) expect(fits(b, next, v)).toBe(false);
    expect(c.turn).toBe(0);
    expect(centreOf(c).x).toBeCloseTo(boxCentre(b).x, 9);
  });
  it.each([0, 1, 2, 3])('frames a floor at turn %s with its full-height walls in view', (t) => {
    const c = frameRect({ x: 0, y: 0, w: 22, h: 15 }, view, floorSize, t);
    expect(c.turn).toBe(t);
    for (const x of [0, 22]) for (const y of [0, 15]) for (const h of [0, WALL_HIGH]) {
      const s = toScreen(c, view, { x, h, y });
      expect(s.x).toBeGreaterThanOrEqual(-1e-6); expect(s.x).toBeLessThanOrEqual(view.width + 1e-6);
      expect(s.y).toBeGreaterThanOrEqual(-1e-6); expect(s.y).toBeLessThanOrEqual(view.height + 1e-6);
    }
  });
  it.each([1, 3])('keeps the pan limit at turn %s', (t) => {
    const c: Cam = { cx: 11, cy: 7.5, zoom: 24, turn: t };
    const b = outline({ x: 0, y: 0, w: 22, h: 15 }, WALL_HIGH, t);
    const far = panBy(c, -1e6, -1e6, view, floorSize);
    const s = project({ x: far.cx, y: far.cy, h: 0 }, t);
    expect(s.x).toBeCloseTo(b.maxX, 9);
    expect(s.y).toBeCloseTo(b.maxY, 9);
    expect(clampCam(far, floorSize)).toEqual(far);
    expect(far.turn).toBe(t);
  });
  it('a turn glide ends on its target and keeps the centre', () => {
    const from: Cam = { cx: 11, cy: 7.5, zoom: 24, turn: 0 }, to = { ...from, turn: 1 };
    const g = { from, to, start: 0, ms: TURN_MS };
    const mid = glideAt(g, TURN_MS / 2);
    expect(mid.done).toBe(false);
    expect(mid.cam.turn).toBeCloseTo(0.5, 9);
    expect(mid.cam.cx).toBe(11); expect(mid.cam.cy).toBe(7.5);
    expect(toScreen(mid.cam, view, { x: 11, h: 0, y: 7.5 }).x).toBeCloseTo(view.width / 2, 9);
    expect(glideAt(g, TURN_MS)).toEqual({ cam: to, done: true });
  });
});

describe('a map with an origin, and a framed overview', () => {
  const outlineOf = (frame: typeof STREET_FRAME, top: number) => outline(frame, top, 0);
  const sizeFor = (n: number) => ({ ...GROUND, top: towerHeight(n) });
  const dims = (b: Bounds) => ({ w: b.maxX - b.minX, h: b.maxY - b.minY });
  const street = { width: 1440, height: 900 };

  it('a map with an origin clamps the centre inside its own rect', () => {
    const g = sizeFor(4);
    const b = outline(GROUND, towerHeight(4), 0);
    for (const [cx, cy] of [[-500, -500], [500, 500], [-500, 11], [11, 500]]) {
      const c = clampCam({ cx, cy, zoom: 24, turn: 0 }, g), s = centreOf(c);
      expect(s.x).toBeGreaterThanOrEqual(b.minX - 1e-9);
      expect(s.x).toBeLessThanOrEqual(b.maxX + 1e-9);
      expect(s.y).toBeGreaterThanOrEqual(b.minY - 1e-9);
      expect(s.y).toBeLessThanOrEqual(b.maxY + 1e-9);
    }
    // the origin is the ground's own, not 0,0: far in the origin's direction is pulled back to the ground's outline
    expect(clampCam({ cx: -500, cy: -500, zoom: 24, turn: 0 }, g).cx).toBeLessThan(0);
    // the centre can reach the origin corner (-24, -24) and the far corner (46, 46)
    const reach = (c: Cam, x: number, y: number) => Math.abs(c.cx - x) < 1e-6 && Math.abs(c.cy - y) < 1e-6;
    const nearOrigin = clampCam({ cx: -24, cy: -24, zoom: 24, turn: 0 }, g);
    const nearFar = clampCam({ cx: 46, cy: 46, zoom: 24, turn: 0 }, g);
    expect(reach(nearOrigin, -24, -24)).toBe(true);
    expect(reach(nearFar, 46, 46)).toBe(true);
  });

  it('overview with a frame contains the whole frame and the tower height', () => {
    const zooms: Record<number, number> = {};
    for (let n = 1; n <= 12; n++) {
      const top = towerHeight(n), cam = overview(sizeFor(n), street, STREET_FRAME);
      zooms[n] = cam.zoom;
      const fit = fits(outlineOf(STREET_FRAME, top), cam.zoom, street);
      if (fit) {
        for (const h of [0, top]) {
          for (const [x, y] of [[0, 0], [30, 0], [0, 23], [30, 23]]) {
            const p = toScreen(cam, street, { x, y, h });
            expect(p.x).toBeGreaterThanOrEqual(-1);
            expect(p.x).toBeLessThanOrEqual(street.width + 1);
            expect(p.y).toBeGreaterThanOrEqual(-1);
            expect(p.y).toBeLessThanOrEqual(street.height + 1);
          }
        }
      } else {
        // no zoom fits: the fallback is the smallest zoom, centred on the frame
        expect(cam.zoom).toBe(ZOOMS[0]);
      }
    }
    // every storey count 1..12 fits at 1440x900 (the smallest zoom, 16, already fits the tallest tower), so the fallback branch never runs here
    expect(Object.values(zooms)).toEqual([36, 24, 24, 24, 24, 24, 16, 16, 16, 16, 16, 16]);
    for (let n = 1; n <= 12; n++) expect(fits(outlineOf(STREET_FRAME, towerHeight(n)), zooms[n], street)).toBe(true);
    expect(zooms[1]).toBeGreaterThanOrEqual(zooms[12]);
  });

  it('overview in a small view falls back to the smallest zoom, centred on the frame', () => {
    const cam = overview(sizeFor(12), { width: 400, height: 300 }, STREET_FRAME);
    expect(cam.zoom).toBe(ZOOMS[0]);
    const c = boxCentre(outlineOf(STREET_FRAME, towerHeight(12)));
    expect(centreOf(cam).x).toBeCloseTo(c.x, 6);
    expect(centreOf(cam).y).toBeCloseTo(c.y, 6);
  });

  it('floors without an origin clamp exactly as before at turns 0-3', () => {
    for (const turn of [0, 1, 2, 3]) {
      const b = outline(office, size.top, turn);
      for (const [dx, dy] of [[-1e4, -1e4], [1e4, 1e4], [0, 0]]) {
        const c = clampCam({ cx: 16.5 + dx, cy: 9 + dy, zoom: 24, turn }, size);
        const s = project({ x: c.cx, y: c.cy, h: 0 }, turn);
        expect(s.x).toBeGreaterThanOrEqual(b.minX - 1e-9);
        expect(s.x).toBeLessThanOrEqual(b.maxX + 1e-9);
        expect(s.y).toBeGreaterThanOrEqual(b.minY - 1e-9);
        expect(s.y).toBeLessThanOrEqual(b.maxY + 1e-9);
      }
      const f = frameRect({ x: 2, y: 2, w: 10, h: 8 }, view, size, turn);
      expect(f).toEqual(frameRect({ x: 2, y: 2, w: 10, h: 8 }, view, { ...size, x: 0, y: 0 }, turn));
    }
  });
});
