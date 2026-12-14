import { describe, expect, it } from 'vitest';
import { TOWER_RECT, towerHeight } from '../src/office/tower';
import { GROUND, STREET_FRAME } from '../src/office/street';
import { edgeDistance, inPolygon, ISLAND, ISLAND_BOUNDS, nearestOnPolygon } from '../src/office/island';
import { OrthographicCamera, Vector3 } from 'three';
import {
  AGENT_PANEL_PX, clampCam, FRAME_MIN, TURN_MS, coveredWidth, framedBeside, frameRect, glideAt, overview, panBy, shiftForPanel, toFloor, toScreen, zoomAt, ZOOMS, type Cam,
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
    expect(zoomAt({ ...cam, zoom: 90, turn: 0 }, view, at, 1, size).zoom).toBe(120);
    expect(zoomAt({ ...cam, zoom: 12, turn: 0 }, view, at, -1, size).zoom).toBe(7);
  });
  it('zoomAt stops at the ends', () => {
    expect(zoomAt({ ...cam, zoom: 180, turn: 0 }, view, at, 1, size).zoom).toBe(180);
    expect(zoomAt({ ...cam, zoom: 5, turn: 0 }, view, at, -1, size).zoom).toBe(5);
    expect(ZOOMS).toEqual([5, 7, 11, 16, 24, 36, 54, 80, 120, 180]);
  });
  it('zooms three steps further out than the furthest framing, for the land round the building', () => {
    const out1 = zoomAt({ ...cam, zoom: FRAME_MIN, turn: 0 }, view, at, -1, size);
    expect(out1.zoom).toBe(11);
    const out2 = zoomAt(out1, view, at, -1, size);
    expect(out2.zoom).toBe(7);
    expect(zoomAt(out2, view, at, -1, size).zoom).toBe(5);
  });
  it('zooms two steps closer than the closest framing', () => {
    const in1 = zoomAt({ ...cam, zoom: 80, turn: 0 }, view, at, 1, size);
    expect(in1.zoom).toBe(120);
    expect(zoomAt(in1, view, at, 1, size).zoom).toBe(180);
  });
  it('never frames a view closer than 80, however much room there is', () => {
    expect(overview(size, { width: 60000, height: 40000 }).zoom).toBe(80);
    expect(frameRect({ x: 2, y: 3, w: 2, h: 2 }, { width: 60000, height: 40000 }, size).zoom).toBe(80);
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
  const sizeFor = (n: number) => ({ ...GROUND, top: towerHeight(n), tower: TOWER_RECT });
  const dims = (b: Bounds) => ({ w: b.maxX - b.minX, h: b.maxY - b.minY });
  const street = { width: 1440, height: 900 };

  // The building view: the centre's floor point stays on the ground, or in the tower's own pre-street pan limit (the
  // screen box of the tower up to its roof), so a tall roof can still be centred.
  const inGround = (c: Cam): boolean =>
    c.cx >= GROUND.x - 1e-6 && c.cx <= GROUND.x + GROUND.w + 1e-6 && c.cy >= GROUND.y - 1e-6 && c.cy <= GROUND.y + GROUND.h + 1e-6;
  const inTowerBox = (c: Cam, n: number, shift = 0): boolean => {
    const b = outline(TOWER_RECT, towerHeight(n), c.turn), s = project({ x: c.cx, y: c.cy, h: 0 }, c.turn);
    return s.x - shift >= b.minX - 1e-6 && s.x - shift <= b.maxX + 1e-6 && s.y >= b.minY - 1e-6 && s.y <= b.maxY + 1e-6;
  };
  const near = (c: Cam, x: number, y: number) => Math.abs(c.cx - x) < 1e-6 && Math.abs(c.cy - y) < 1e-6;

  it('the building centre reaches the ground corners and not beyond', () => {
    const g = sizeFor(4);
    for (const [x, y] of [[-24, -24], [46, 46], [-24, 46], [46, -24]]) {
      const c: Cam = { cx: x, cy: y, zoom: 24, turn: 0 };
      expect(clampCam(c, g)).toEqual(c);
    }
    // Far past each corner, or past one edge only: pulled back onto the ground's rect.
    for (const [x, y, ex, ey] of [
      [-500, -500, -24, -24], [500, 500, 46, 46], [-500, 500, -24, 46], [500, -500, 46, -24],
      [100, 11, 46, 11], [-100, 11, -24, 11], [11, 100, 11, 46], [30, -100, 30, -24],
    ]) {
      const c = clampCam({ cx: x, cy: y, zoom: 24, turn: 0 }, g);
      expect(near(c, ex, ey), `(${x}, ${y}) -> (${c.cx}, ${c.cy})`).toBe(true);
    }
  });

  it.each([0, 1, 2, 3])('at turn %s, panning to any extreme keeps the centre on the ground or the tower', (turn) => {
    for (const n of [1, 4, 12]) {
      const g = sizeFor(n);
      for (const zoom of ZOOMS) {
        const start: Cam = { cx: 15, cy: 11.5, zoom, turn };
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          // One huge jump, and a long drag in small steps that slides along the edge.
          const jump = panBy(start, dx * 1e6, dy * 1e6, street, g);
          let drag = start;
          for (let i = 0; i < 400; i++) drag = panBy(drag, dx * 40, dy * 40, street, g);
          for (const c of [jump, drag]) {
            expect(inGround(c) || inTowerBox(c, n), `n ${n} zoom ${zoom} drag ${dx},${dy}: (${c.cx}, ${c.cy})`).toBe(true);
            expect(clampCam(c, g)).toEqual(c);
          }
        }
      }
    }
  });

  it('the roof of a 12-storey tower can still be centred at zoom 80', () => {
    const g = sizeFor(12), top = towerHeight(12);
    for (const [x, y] of [[11, 7.5], [0, 0], [22, 0], [0, 15], [22, 15]]) {
      const f = floorAt(project({ x, y, h: top }));
      const c: Cam = { cx: f.x, cy: f.y, zoom: 80, turn: 0 };
      expect(clampCam(c, g)).toEqual(c);
      expect(toScreen(c, street, { x, y, h: top }).y).toBeCloseTo(street.height / 2, 6);
    }
    // The roof's centre lies off the ground's rect: only the tower's limit lets it be centred.
    const f = floorAt(project({ x: 11, y: 7.5, h: top }));
    expect(f.y).toBeLessThan(GROUND.y);
  });

  it('with the panel open the building clamp allows the framing shift', () => {
    const g = sizeFor(4), shift = (zoom: number) => AGENT_PANEL_PX / 2 / zoom;
    const framed = framedBeside(street, AGENT_PANEL_PX, (v) => overview(g, v, STREET_FRAME));
    expect(clampCam(framed, g, AGENT_PANEL_PX)).toEqual(framed);
    expect(panBy(framed, 0, 0, street, g, AGENT_PANEL_PX)).toEqual(framed);
    // Far right: the middle of the uncovered part stops on the ground's edge; the centre is half the panel further right.
    for (const zoom of ZOOMS) {
      // The view whose uncovered part is centred on (500, 11).
      const p = project({ x: 500, y: 11, h: 0 }), q = floorAt({ x: p.x + shift(zoom), y: p.y });
      const far = clampCam({ cx: q.x, cy: q.y, zoom, turn: 0 }, g, AGENT_PANEL_PX);
      const plain = clampCam({ cx: 500, cy: 11, zoom, turn: 0 }, g);
      expect(near(plain, 46, 11)).toBe(true);
      expect(centreOf(far).x).toBeCloseTo(centreOf(plain).x + shift(zoom), 9);
      expect(centreOf(far).y).toBeCloseTo(centreOf(plain).y, 9);
    }
    // A manual view at the ground's edge slides right for the panel and back when it closes.
    const edge: Cam = { cx: 46, cy: 11, zoom: 36, turn: 0 };
    const opened = shiftForPanel(edge, AGENT_PANEL_PX, true, g);
    expect(centreOf(opened).x).toBeCloseTo(centreOf(edge).x + shift(36), 9);
    const closed = shiftForPanel(opened, AGENT_PANEL_PX, false, g);
    expect(near(closed, 46, 11)).toBe(true);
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
        // no zoom fits: the fallback is the furthest framing zoom, centred on the frame
        expect(cam.zoom).toBe(FRAME_MIN);
      }
    }
    // every storey count 1..12 fits at 1440x900 (the smallest zoom, 16, already fits the tallest tower), so the fallback branch never runs here
    expect(Object.values(zooms)).toEqual([24, 24, 24, 24, 24, 16, 16, 16, 16, 16, 16, 16]);
    for (let n = 1; n <= 12; n++) expect(fits(outlineOf(STREET_FRAME, towerHeight(n)), zooms[n], street)).toBe(true);
    expect(zooms[1]).toBeGreaterThanOrEqual(zooms[12]);
  });

  it('overview in a small view falls back to the furthest framing zoom, centred on the frame', () => {
    const cam = overview(sizeFor(12), { width: 400, height: 300 }, STREET_FRAME);
    expect(cam.zoom).toBe(FRAME_MIN);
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

describe('the building view over the island', () => {
  const islandSize = (n: number) => ({ ...ISLAND_BOUNDS, land: ISLAND, top: towerHeight(n), tower: TOWER_RECT });
  const street = { width: 1440, height: 900 };

  it('keeps a centre inside the island as it is', () => {
    for (const [x, y] of [[11, 25], [27, 20], [-10, 5], [30, -10]]) {
      const c: Cam = { cx: x, cy: y, zoom: 24, turn: 0 };
      expect(clampCam(c, islandSize(4))).toEqual(c);
    }
  });

  it('pulls a centre off the island to the nearest point on its outline, not to the bounds\' corner', () => {
    // South and east of the island (where the tower's roof limit is not nearer), the bounds' corners are off the island
    // and the clamp lands on the outline itself.
    for (const [x, y] of [[37, 30], [-20, 30], [45, 10], [10, 40], [500, 500]]) {
      const c = clampCam({ cx: x, cy: y, zoom: 24, turn: 0 }, islandSize(4));
      const want = nearestOnPolygon(ISLAND, x, y);
      expect(c.cx, `(${x}, ${y})`).toBeCloseTo(want.x, 6);
      expect(c.cy, `(${x}, ${y})`).toBeCloseTo(want.y, 6);
    }
  });

  it('still lets the roof of a 12-storey tower be centred at zoom 180', () => {
    const top = towerHeight(12), f = floorAt(project({ x: 11, y: 7.5, h: top }));
    const c: Cam = { cx: f.x, cy: f.y, zoom: 180, turn: 0 };
    expect(clampCam(c, islandSize(12))).toEqual(c);
  });

  it.each([0, 1, 2, 3])('at turn %s, dragging to any extreme keeps the centre over the island or the tower', (turn) => {
    const g = islandSize(4);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      let c: Cam = { cx: 15, cy: 11.5, zoom: 24, turn };
      for (let i = 0; i < 200; i++) c = panBy(c, dx * 40, dy * 40, street, g);
      const onIsland = inPolygon(ISLAND, c.cx, c.cy) || edgeDistance(ISLAND, c.cx, c.cy) < 1e-6;
      const b = outline(TOWER_RECT, towerHeight(4), turn), s = project({ x: c.cx, y: c.cy, h: 0 }, turn);
      const onTower = s.x >= b.minX - 1e-6 && s.x <= b.maxX + 1e-6 && s.y >= b.minY - 1e-6 && s.y <= b.maxY + 1e-6;
      expect(onIsland || onTower, `drag ${dx},${dy}: (${c.cx}, ${c.cy})`).toBe(true);
    }
  });
});
