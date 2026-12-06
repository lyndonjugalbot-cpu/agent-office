import type { Task } from '@agent-office/shared';
import { Canvas } from '@react-three/fiber';
import {
  Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent,
} from 'react';
import { useOffice } from '../state/store';
import { CLIPS } from './art';
import {
  clampCam, coveredWidth, framedBeside, frameRect, GLIDE_MS, glideAt, overview, panBy, shiftForPanel, toScreen, zoomAt, ZOOMS,
  type Cam, type Glide, type MapSize, type View,
} from './camera';
import { hitTest } from './hit';
import { FALLBACK_COLOUR, normaliseColour } from './colour';
import { FIGURE_H, WALL_HIGH } from './iso';
import { createLabelRegistry, Labels, positionLabels } from './Labels';
import { layoutBuilding, layoutOffice, type OfficeMap } from './layout';
import { lookFor } from './look';
import { prefersReducedMotion } from './motion';
import { Agents } from './scene/Agents';
import { Building } from './scene/Building';
import { Driver, Ready, SceneBoundary, webglAvailable } from './scene/Driver';
import { buildingParts } from './scene/parts';
import { Screens } from './scene/Screens';
import { agentVisual, nextTickExpiry, type AgentVisual } from './visual';
import { FAST_TIMING, NORMAL_TIMING, Wander, type Walker } from './wander';
import { wheelState, wheelStep } from './wheel';

const DRAG_SLOP = 4;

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

const sizeOf = (map: OfficeMap): MapSize => ({ w: map.width, h: map.height, top: WALL_HIGH });

/** The camera that shows `focused`'s room, or the whole office, in the part of the view the agent panel leaves. */
function targetCam(map: OfficeMap, view: View, focused: string | null, panelOpen: boolean): Cam {
  const room = focused ? map.rooms.find((r) => r.division === focused) : undefined;
  const size = sizeOf(map);
  return framedBeside(view, coveredWidth(view.width, panelOpen), (v) => {
    if (room) return frameRect(room.rect, v, size);
    return overview(size, v);
  });
}

/** The isometric office behind the panels: a three.js scene for the building and agents, DOM labels over it. */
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

  // Roster colours may be CSS names ("cyan"); the floor tint and the agent rings need #rrggbb.
  const depts = useMemo(
    () => departments.map((d) => ({ ...d, color: normaliseColour(d.color, FALLBACK_COLOUR) })),
    [departments],
  );
  const map = useMemo(() => layoutOffice(depts, team), [depts, team]);
  // Stopgap until the building view (Task 8): the wander engine runs on the first department floor, else the lobby.
  const wanderFloor = useMemo(() => { const f = layoutBuilding(depts, team); return f[1] ?? f[0]; }, [depts, team]);
  const agents = useMemo(() => new Map(team.map((a) => [a.id, a])), [team]);
  const colors = useMemo(() => {
    const byDivision = new Map(depts.map((d) => [d.division, d.color]));
    return new Map(team.map((a) => [a.id, normaliseColour(a.color, byDivision.get(a.division) ?? FALLBACK_COLOUR)]));
  }, [team, depts]);
  const looks = useMemo(() => new Map(team.map((a) => [a.id, lookFor(a.id)])), [team]);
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
  const [wander] = useState(() => new Wander(wanderFloor, {
    timing: import.meta.env.DEV && params.get('wander') === 'fast' ? FAST_TIMING : NORMAL_TIMING,
    reducedMotion: prefersReducedMotion(),
  }));
  const [labels] = useState(createLabelRegistry);
  const parts = useMemo(() => buildingParts(map, { sitting: CLIPS.sit !== null }), [map]);
  // Loading until the models report ready; unavailable (and no Canvas) without WebGL or once the scene has failed.
  const [webgl] = useState(webglAvailable);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback(() => setFailed(true), []);
  const unavailable = !webgl || failed;

  useEffect(() => wander.setMap(wanderFloor), [wander, wanderFloor]);
  useEffect(() => wander.setBusy(new Set(busyKey ? busyKey.split(',').map(Number) : [])), [wander, busyKey]);

  const root = useRef<HTMLDivElement>(null);
  const fps = useRef<HTMLSpanElement>(null);
  const cam = useRef<Cam>({ cx: 0, cy: 0, zoom: ZOOMS[0], turn: 0 });
  const glide = useRef<Glide | null>(null);
  /** The camera still shows the framing it was last sent to (no pan or wheel zoom since): the agent panel re-frames it. */
  const framed = useRef(true);
  const view = useRef<View>({ width: 0, height: 0 });
  /** This frame's walkers (Driver sets them, Agents and the labels read them) and reduced-motion setting. */
  const walkersRef = useRef<readonly Walker[]>([]);
  const reducedRef = useRef(prefersReducedMotion());
  // What the frame and the input handlers read, so they never go stale.
  const live = useRef({ map, focused, panelOpen });
  live.current = { map, focused, panelOpen };

  /** Ends a glide where it was going, so drag and wheel start from a whole zoom level. */
  const landGlide = (): void => {
    if (glide.current) { cam.current = glide.current.to; glide.current = null; }
  };
  /** The screen width the agent panel covers now, for the clamp. */
  const covered = (): number => coveredWidth(view.current.width, live.current.panelOpen);
  const glideTo = (to: Cam): void => {
    if (prefersReducedMotion() || view.current.width === 0) { cam.current = to; glide.current = null; return; }
    glide.current = { from: cam.current, to, start: performance.now(), ms: GLIDE_MS };
  };

  // Track the box's size (the Canvas sizes itself to it); keep the centre and zoom. The first size sets Overview with no glide.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w === 0 || h === 0) return;
      const first = view.current.width === 0;
      view.current = { width: w, height: h };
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

  // One frame, run by Driver (the Canvas only runs frames while the office is the screen showing): the wander engine,
  // the glide, this frame's walkers, the labels and the fps counter. Returns the camera the scene is drawn from.
  const fpsFrames = useRef<{ times: number[]; shownAt: number }>({ times: [], shownAt: 0 });
  const step = useRef((dt: number, ts: number): Cam => {
    const reducedMotion = prefersReducedMotion();
    reducedRef.current = reducedMotion;
    wander.setReducedMotion(reducedMotion);
    wander.step(dt);
    if (glide.current) {
      const g = glideAt(glide.current, ts);
      cam.current = g.cam;
      if (g.done) glide.current = null;
    }
    walkersRef.current = wander.walkers();
    if (view.current.width > 0) positionLabels(labels, cam.current, view.current, walkersRef.current);
    if (showFps) {
      const f = fpsFrames.current;
      f.times.push(ts);
      f.times = f.times.filter((t) => ts - t <= 1000);
      if (fps.current && ts - f.shownAt >= 250) { f.shownAt = ts; fps.current.textContent = `${f.times.length} fps`; }
    }
    return cam.current;
  });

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
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: ReactPointerEvent): void => {
    if (unavailable) return;
    if (e.button !== 0) return; // the main button only: a right-click neither drags nor selects
    // The label buttons handle their own clicks: capturing the pointer here would take their click away.
    if (e.target instanceof Element && e.target.closest('button')) return;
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
    // Where an agent's figure (half way up) is on the page, in viewport coordinates; null without a walker.
    w.__agentOfficeScreenPoint = (id: number) => {
      const walker = wander.walkers().find((a) => a.agentId === id);
      if (!walker || !root.current) return null;
      const r = root.current.getBoundingClientRect();
      const s = toScreen(cam.current, view.current, { x: walker.x + 0.5, h: FIGURE_H / 2, y: walker.y + 0.5 });
      return { x: r.left + s.x, y: r.top + s.y };
    };
    return () => { delete w.__agentOfficeCamera; delete w.__agentOfficeWalkers; delete w.__agentOfficeScreenPoint; };
  }, [wander]);

  return (
    // `isolate` keeps the labels' z-indexes inside this layer, under the panels drawn over it.
    <div
      ref={root}
      data-testid="office-map"
      data-focused={focused ?? ''}
      className="absolute inset-0 isolate touch-none overflow-hidden"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { drag.current = null; }}
    >
      {unavailable ? (
        <p data-testid="office-unavailable" className="absolute left-1/2 top-1/2 max-w-sm -translate-x-1/2 -translate-y-1/2 border border-slate-400 bg-slate-950/90 px-3 py-2 text-center text-sm text-white">
          The office couldn't be drawn. Your team is still in the Team list.
        </p>
      ) : (
        <>
          <div className="absolute inset-0">
            <SceneBoundary onError={onError}>
              <Canvas orthographic dpr={[1, 2]} shadows="percentage" frameloop={visible ? 'always' : 'never'} camera={{ near: 1, far: 1000 }}>
                <Driver step={step} />
                <SceneBoundary onError={onError}>
                  <Suspense fallback={null}>
                    <Building parts={parts} />
                    <Agents walkersRef={walkersRef} looks={looks} colours={colors} visuals={visuals} reducedRef={reducedRef} />
                    <Screens screens={parts.screens} visuals={visuals} />
                    <Ready onReady={onReady} />
                  </Suspense>
                </SceneBoundary>
              </Canvas>
            </SceneBoundary>
          </div>
          <Labels map={map} agents={agents} visuals={visuals} focused={focused} registry={labels} onRoom={frameRoom} />
          {!ready && (
            <p data-testid="office-loading" className="pointer-events-none absolute z-[100000] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border border-slate-400 bg-slate-950/90 px-3 py-1 text-sm text-white">
              Setting up the office…
            </p>
          )}
        </>
      )}
      {showFps && <span ref={fps} data-testid="office-fps" className="absolute right-2 top-2 z-[100000] bg-slate-950/90 px-1.5 text-[11px] text-white" />}
    </div>
  );
}
