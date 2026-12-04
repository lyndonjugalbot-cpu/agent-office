import type { Task } from '@agent-office/shared';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useOffice } from '../state/store';
import {
  clampCam, coveredWidth, framedBeside, frameRect, glideAt, overview, panBy, shiftForPanel, snapCam, zoomAt,
  type Cam, type Glide, type MapSize, type View,
} from './camera2d';
import { hitTest } from './hit2d';
import { FALLBACK_COLOUR, normaliseColour } from './colour';
import { createLabelRegistry, Labels, positionLabels } from './Labels';
import { layoutOffice, type OfficeMap as Map2D } from './layout';
import { lookFor } from './look2d';
import { prefersReducedMotion } from './motion';
import { drawFrame, drawStatic, loadSheets, type Sheets } from './render';
import { TILE } from './tiles';
import { agentVisual, nextTickExpiry, type AgentVisual } from './visual';
import { FAST_TIMING, NORMAL_TIMING, Wander } from './wander';
import { wheelState, wheelStep } from './wheel';

const DRAG_SLOP = 4;
const MAX_DT = 100;

/** The clock the done ticks are judged by: set when the tasks change and again when the next tick should go. */
function useTickClock(tasks: Task[]): number {
  const [now, setNow] = useState(Date.now);
  const [wake, setWake] = useState(0);
  useLayoutEffect(() => {
    const current = Date.now();
    setNow(current);
    const next = nextTickExpiry(tasks, current);
    if (next === null) return;
    const timer = setTimeout(() => setWake((n) => n + 1), next - current + 20);
    return () => clearTimeout(timer);
  }, [tasks, wake]);
  return now;
}

const sizeOf = (map: Map2D): MapSize => ({ w: map.width * TILE, h: map.height * TILE });

/** The camera that shows `focused`'s room, or the whole office, in the part of the view the agent panel leaves. */
function targetCam(map: Map2D, view: View, focused: string | null, panelOpen: boolean): Cam {
  const room = focused ? map.rooms.find((r) => r.division === focused) : undefined;
  const size = sizeOf(map);
  return framedBeside(view, coveredWidth(view.width, panelOpen), (v) => {
    if (room) {
      const { x, y, w, h } = room.rect;
      return frameRect({ x: x * TILE, y: y * TILE, w: w * TILE, h: h * TILE }, v, size);
    }
    const l = map.lobby;
    return overview(size, v, { x: (l.x + l.w / 2) * TILE, y: (l.y + l.h / 2) * TILE });
  });
}

/** The pixel office behind the panels: a canvas for the map and agents, DOM labels over it. */
export function OfficeView() {
  const focused = useOffice((s) => s.focusedDivision);
  const cameraReset = useOffice((s) => s.cameraReset);
  const visible = useOffice((s) => s.screen === 'office');
  const team = useOffice((s) => s.snapshot!.team);
  const departments = useOffice((s) => s.snapshot!.departments);
  const tasks = useOffice((s) => s.snapshot!.tasks);
  const seen = useOffice((s) => s.seenAlerts);
  // The agent panel is open over the right of the map (App shows it whenever an agent still on the team is selected).
  const panelOpen = useOffice(
    (s) => s.selectedAgentId !== null && !!s.snapshot?.team.some((a) => a.id === s.selectedAgentId && a.firedAt === null),
  );
  const now = useTickClock(tasks);

  // Roster colours may be CSS names ("cyan"); the floor tint and the clothes match need #rrggbb.
  const depts = useMemo(
    () => departments.map((d) => ({ ...d, color: normaliseColour(d.color, FALLBACK_COLOUR) })),
    [departments],
  );
  const map = useMemo(() => layoutOffice(depts, team), [depts, team]);
  const agents = useMemo(() => new Map(team.map((a) => [a.id, a])), [team]);
  const colors = useMemo(() => {
    const byDivision = new Map(depts.map((d) => [d.division, d.color]));
    return new Map(team.map((a) => [a.id, normaliseColour(a.color, byDivision.get(a.division) ?? FALLBACK_COLOUR)]));
  }, [team, depts]);
  const looks = useMemo(() => new Map(team.map((a) => [a.id, lookFor(a.id, colors.get(a.id)!)])), [team, colors]);
  const visuals = useMemo(() => {
    const ids = map.rooms.flatMap((r) => r.desks.map((d) => d.agentId));
    return new Map<number, AgentVisual>(ids.map((id) => [id, agentVisual(id, tasks, seen, now)]));
  }, [map, tasks, seen, now]);
  // Keyed on the ids, so the wander engine is only told when someone starts or stops being busy.
  const busyKey = [...visuals]
    .filter(([, v]) => v.alert || v.status === 'queued' || v.status === 'working' || v.status === 'waiting_for_you')
    .map(([id]) => id).sort((a, b) => a - b).join(',');

  const [params] = useState(() => new URLSearchParams(window.location.search));
  const showFps = params.get('stats') === '1';
  const [wander] = useState(() => new Wander(map, {
    timing: import.meta.env.DEV && params.get('wander') === 'fast' ? FAST_TIMING : NORMAL_TIMING,
    reducedMotion: prefersReducedMotion(),
  }));
  const [labels] = useState(createLabelRegistry);
  const [sheets, setSheets] = useState<Sheets | null | undefined>(undefined); // undefined while loading
  useEffect(() => {
    let live = true;
    void loadSheets().then((s) => { if (live) setSheets(s); });
    return () => { live = false; };
  }, []);
  const staticLayer = useMemo(() => (sheets === undefined ? null : drawStatic(map, sheets)), [map, sheets]);

  useEffect(() => wander.setMap(map), [wander, map]);
  useEffect(() => wander.setBusy(new Set(busyKey ? busyKey.split(',').map(Number) : [])), [wander, busyKey]);

  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fps = useRef<HTMLSpanElement>(null);
  const cam = useRef<Cam>({ cx: 0, cy: 0, zoom: 1 });
  const glide = useRef<Glide | null>(null);
  /** The camera still shows the framing it was last sent to (no pan or wheel zoom since): the agent panel re-frames it. */
  const framed = useRef(true);
  const view = useRef<View>({ width: 0, height: 0 });
  const dpr = useRef(1);
  // What the loop and the input handlers read, so they never go stale.
  const live = useRef({ map, staticLayer, looks, colors, visuals, sheets, focused, panelOpen });
  live.current = { map, staticLayer, looks, colors, visuals, sheets, focused, panelOpen };

  /** Ends a glide where it was going, so drag and wheel start from a whole zoom level. */
  const landGlide = (): void => {
    if (glide.current) { cam.current = glide.current.to; glide.current = null; }
  };
  /** The screen width the agent panel covers now, for the clamp. */
  const covered = (): number => coveredWidth(view.current.width, live.current.panelOpen);
  const glideTo = (to: Cam): void => {
    if (prefersReducedMotion() || view.current.width === 0) { cam.current = to; glide.current = null; return; }
    glide.current = { from: cam.current, to, start: performance.now() };
  };

  // Size the canvas to its box; keep the centre and zoom. The first size sets Overview with no glide.
  useEffect(() => {
    const el = root.current, c = canvas.current;
    if (!el || !c) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w === 0 || h === 0) return;
      const first = view.current.width === 0;
      view.current = { width: w, height: h };
      dpr.current = window.devicePixelRatio || 1;
      c.width = Math.round(w * dpr.current);
      c.height = Math.round(h * dpr.current);
      if (first) framed.current = true;
      cam.current = first
        ? targetCam(live.current.map, view.current, live.current.focused, live.current.panelOpen)
        : clampCam(cam.current, sizeOf(live.current.map), covered());
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A focused room that is gone (its last agent was fired) falls back to Overview, which glides the camera there.
  const focusLost = focused !== null && !map.rooms.some((r) => r.division === focused);
  useEffect(() => {
    if (focusLost) useOffice.getState().focusDivision(null);
  }, [focusLost]);

  // Focus, reset or a new floor size glides the camera to its framing.
  const mapKey = `${map.width}x${map.height}`;
  useEffect(() => {
    if (view.current.width === 0) return;
    framed.current = true;
    glideTo(targetCam(live.current.map, view.current, focused, live.current.panelOpen));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, cameraReset, mapKey]);

  // The agent panel opening or closing: a framed view is framed again beside (or without) it; a view the owner panned
  // or zoomed keeps its zoom and slides sideways, so what they were looking at stays in the uncovered part.
  const lastPanel = useRef(panelOpen);
  useEffect(() => {
    if (lastPanel.current === panelOpen) return;
    lastPanel.current = panelOpen;
    if (view.current.width === 0) return;
    if (framed.current) { glideTo(targetCam(live.current.map, view.current, live.current.focused, panelOpen)); return; }
    const from = glide.current ? glide.current.to : cam.current;
    const to = shiftForPanel(from, coveredWidth(view.current.width, true), panelOpen, sizeOf(live.current.map));
    if (to !== from) glideTo(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen]);

  // A room's floor or sign: focus it, or, when it is already focused (and maybe panned away from), frame it again.
  const frameRoom = useCallback((division: string): void => {
    const s = useOffice.getState();
    if (s.focusedDivision !== division) { s.focusDivision(division); return; }
    if (view.current.width === 0) return;
    framed.current = true;
    glideTo(targetCam(live.current.map, view.current, division, live.current.panelOpen));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The loop runs only while the office is the screen showing.
  useEffect(() => {
    if (!visible) return;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    let raf = 0, last = NaN, frames: number[] = [], shownAt = 0;
    const tick = (ts: number): void => {
      raf = requestAnimationFrame(tick);
      let dt = Number.isFinite(last) ? ts - last : 0;
      if (!Number.isFinite(dt)) dt = 0;
      dt = Math.min(Math.max(dt, 0), MAX_DT);
      last = ts;
      const reducedMotion = prefersReducedMotion();
      wander.setReducedMotion(reducedMotion);
      wander.step(dt);
      if (glide.current) {
        const g = glideAt(glide.current, ts);
        cam.current = g.cam;
        if (g.done) glide.current = null;
      }
      const l = live.current;
      const walkers = wander.walkers();
      if (l.staticLayer && view.current.width > 0) {
        drawFrame(ctx, {
          map: l.map, staticLayer: l.staticLayer, cam: cam.current, view: view.current, dpr: dpr.current,
          walkers, looks: l.looks, visuals: l.visuals, colors: l.colors, now: Date.now(), sheets: l.sheets ?? null,
          reducedMotion,
        });
        positionLabels(labels, snapCam(cam.current, dpr.current), view.current, walkers);
      }
      if (showFps) {
        frames.push(ts);
        frames = frames.filter((t) => ts - t <= 1000);
        if (fps.current && ts - shownAt >= 250) { shownAt = ts; fps.current.textContent = `${frames.length} fps`; }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible, wander, labels, showFps]);

  // Wheel and trackpad pinch zoom: deltas add up to whole steps (wheel.ts).
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const state = wheelState();
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (view.current.width === 0) return;
      const dir = wheelStep(state, e, performance.now());
      if (dir === 0) return;
      landGlide();
      framed.current = false;
      const r = el.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      cam.current = zoomAt(cam.current, view.current, at, dir, sizeOf(live.current.map), covered());
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Drag to pan, click to select. A window pointermove with no button down ends a drag whose pointerup was missed.
  const drag = useRef<{ id: number; sx: number; sy: number; lx: number; ly: number; moved: boolean } | null>(null);
  useEffect(() => {
    const onMove = (e: PointerEvent): void => { if (e.buttons === 0) drag.current = null; };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);
  const local = (e: ReactPointerEvent): { x: number; y: number } => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: ReactPointerEvent): void => {
    if (e.button !== 0) return; // the main button only: a right-click neither drags nor selects
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    drag.current = { id: e.pointerId, sx: p.x, sy: p.y, lx: p.x, ly: p.y, moved: false };
  };
  const onPointerMove = (e: ReactPointerEvent): void => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || e.buttons === 0) return;
    const p = local(e);
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < DRAG_SLOP) return;
    if (!d.moved) { landGlide(); framed.current = false; }
    d.moved = true;
    cam.current = panBy(cam.current, p.x - d.lx, p.y - d.ly, view.current, sizeOf(live.current.map), covered());
    d.lx = p.x; d.ly = p.y;
  };
  const onPointerUp = (e: ReactPointerEvent): void => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.id !== e.pointerId) return;
    const hit = hitTest(live.current.map, wander.walkers(), cam.current, view.current, local(e));
    const s = useOffice.getState();
    if (hit?.kind === 'agent') s.selectAgent(hit.agentId);
    else if (hit?.kind === 'room') frameRoom(hit.division);
    else if (hit?.kind === 'hiring') s.setScreen('hiring');
    else if (hit?.kind === 'board') s.setScreen('projects');
  };

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__agentOfficeCamera = () => ({ cx: cam.current.cx, cy: cam.current.cy, zoom: cam.current.zoom, gliding: glide.current !== null });
    w.__agentOfficeWalkers = () => wander.walkers();
    return () => { delete w.__agentOfficeCamera; delete w.__agentOfficeWalkers; };
  }, [wander]);

  return (
    // `isolate` keeps the labels' z-indexes inside this layer, under the panels drawn over it.
    <div ref={root} data-testid="office-map" data-focused={focused ?? ''} className="absolute inset-0 isolate overflow-hidden">
      <canvas
        ref={canvas}
        className="absolute inset-0 h-full w-full touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; }}
      />
      <Labels map={map} agents={agents} visuals={visuals} focused={focused} registry={labels} onRoom={frameRoom} />
      {sheets === null && (
        <p data-testid="office-art-missing" className="absolute bottom-2 left-2 z-[100000] border border-slate-400 bg-slate-950/90 px-2 py-1 text-[11px] text-white">
          Office art didn't load. Showing a plain map.
        </p>
      )}
      {showFps && <span ref={fps} data-testid="office-fps" className="absolute right-2 top-2 z-[100000] bg-slate-950/90 px-1.5 text-[11px] text-white" />}
    </div>
  );
}
