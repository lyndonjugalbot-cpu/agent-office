import type { Task } from '@agent-office/shared';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent,
} from 'react';
import { useOffice, type Place } from '../state/store';
import { CLIPS } from './art';
import { panBy, toScreen, zoomAt, type Cam } from './camera';
import { FALLBACK_COLOUR, normaliseColour } from './colour';
import { FloorBar } from './FloorBar';
import { hitFloor, hitStorey } from './hit';
import { FIGURE_H, WALL_HIGH } from './iso';
import { createLabelRegistry, Labels, positionLabels, stageLabels } from './Labels';
import { layoutBuilding } from './layout';
import { lookFor } from './look';
import { lookReading, newLookState, type LookState } from './lookState';
import { prefersReducedMotion } from './motion';
import { Agents } from './scene/Agents';
import { Effects } from './scene/Effects';
import { Driver, Ready, SceneBoundary, webglAvailable } from './scene/Driver';
import { Floor } from './scene/Floor';
import { Backdrop } from './scene/Backdrop';
import { Lights } from './scene/Lights';
import { floorParts } from './scene/parts';
import { Screens } from './scene/Screens';
import { Street, type StreetState } from './scene/Street';
import { SHADOW_BOX } from './street';
import { leafDraws } from './scene/Trees';
import { Tower } from './scene/Tower';
import { FLOOR_D, FLOOR_W } from './tiles';
import { floorWindows, towerHeight } from './tower';
import { floorIndexOf, useOfficeMoves } from './useOfficeMoves';
import { agentVisual, isSeated, nextTickExpiry, type AgentVisual } from './visual';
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

/** 'building' or 'floor:<id>:<turn>': the office map's data-place and the dev camera hook's place. */
const placeKey = (p: Place): string => (p.kind === 'building' ? 'building' : `floor:${p.floorId}:${p.turn}`);

interface FrameReading { calls: number; triangles: number; leavesDrawn: boolean }

/**
 * Dev only: the renderer's per-frame counts, summed over every pass (shadows, composer) instead of the last pass.
 * Auto-reset is off, and a priority -2 callback (before every other, so after the whole previous frame) copies the
 * totals out and resets them.
 */
function RenderInfo({ into }: { into: { current: FrameReading | null } }): null {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const before = gl.info.autoReset;
    gl.info.autoReset = false;
    return () => { gl.info.autoReset = before; };
  }, [gl]);
  useFrame(() => {
    into.current = { calls: gl.info.render.calls, triangles: gl.info.render.triangles, leavesDrawn: leafDraws?.delete(gl) ?? false };
    gl.info.reset();
  }, -2);
  return null;
}

/**
 * The isometric office behind the panels: a three.js scene of the building (a storey per floor) or the floor you are
 * in, DOM labels over it, and the floor bar inside a floor.
 */
export function OfficeView() {
  const place = useOffice((s) => s.place);
  const agentShown = useOffice((s) => s.agentShown);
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
  const floors = useMemo(() => layoutBuilding(depts, team), [depts, team]);
  const agents = useMemo(() => new Map(team.map((a) => [a.id, a])), [team]);
  const colors = useMemo(() => {
    const byDivision = new Map(depts.map((d) => [d.division, d.color]));
    return new Map(team.map((a) => [a.id, normaliseColour(a.color, byDivision.get(a.division) ?? FALLBACK_COLOUR)]));
  }, [team, depts]);
  const looks = useMemo(() => new Map(team.map((a) => [a.id, lookFor(a.id)])), [team]);
  const visuals = useMemo(() => {
    const ids = floors.flatMap((f) => f.desks.map((d) => d.agentId));
    return new Map<number, AgentVisual>(ids.map((id) => [id, agentVisual(id, tasks, seen, now)]));
  }, [floors, tasks, seen, now]);
  const windows = useMemo(
    () => floors.map((f) => {
      const w = floorWindows(f.desks.map((d) => d.agentId), tasks, seen, now);
      // The lobby and the CEO's suite stay lit.
      return (f.kind === 'lobby' || f.kind === 'executive') && w === 'idle' ? 'working' : w;
    }),
    [floors, tasks, seen, now],
  );
  // Keyed on the ids, so the wander engine is only told when someone starts or stops being busy.
  const busyKey = [...visuals]
    .filter(([, v]) => isSeated(v))
    .map(([id]) => id).sort((a, b) => a - b).join(',');

  const [params] = useState(() => new URLSearchParams(window.location.search));
  const showFps = params.get('stats') === '1';
  const [timing] = useState(() => (import.meta.env.DEV && params.get('wander') === 'fast' ? FAST_TIMING : NORMAL_TIMING));
  const [labels] = useState(createLabelRegistry);
  // Loading until the models report ready; unavailable (and no Canvas) without WebGL or once the scene has failed.
  const [webgl] = useState(webglAvailable);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback(() => setFailed(true), []);
  const unavailable = !webgl || failed;
  const setOfficeUnavailable = useOffice((s) => s.setOfficeUnavailable);
  useEffect(() => setOfficeUnavailable(unavailable), [unavailable, setOfficeUnavailable]);

  /** The storey under the pointer in the building view. */
  const [hovered, setHovered] = useState<number | null>(null);
  const hoveredRef = useRef<number | null>(null);
  const clearHover = (): void => {
    if (hoveredRef.current === null) return;
    hoveredRef.current = null;
    setHovered(null);
  };
  const root = useRef<HTMLDivElement>(null);
  const fps = useRef<HTMLSpanElement>(null);
  /** The pointer held down on the map: a click until it moves DRAG_SLOP, then a pan. A move or a turn cancels it. */
  const drag = useRef<{ id: number; sx: number; sy: number; lx: number; ly: number; moved: boolean } | null>(null);

  // The camera, the floor shown, and the moves and turns between them (useOfficeMoves.ts).
  const gone = place.kind === 'floor' && !floors.some((f) => f.id === place.floorId);
  const {
    cam, view, glide, framed, stagingRef, shownRef, live, shownId, stage, partsTurn, displayed, sceneFloor,
    busy, inFloorNow, sizeNow, covered, landGlide, enter, advance, leaveIfGone, syncPartsTurn,
    onTurn, onBuilding, onFloor, onSign,
  } = useOfficeMoves({
    floors, panelOpen, unavailable, gone, place, agentShown, cameraReset, root,
    cancelDrag: () => { drag.current = null; }, clearHover,
  });
  const parts = useMemo(() => floorParts(sceneFloor, { turn: partsTurn }), [sceneFloor, partsTurn]);

  // One wander engine, for the floor shown: a new one (everyone at their desk) for another floor, else told the plan.
  const wander = useRef<Wander | null>(null);
  const wanderFloor = useRef<string | null>(null);
  const busySet = useRef<ReadonlySet<number>>(new Set());
  useLayoutEffect(() => {
    if (!displayed) { wander.current = null; wanderFloor.current = null; return; }
    if (wander.current && wanderFloor.current === displayed.id) { wander.current.setMap(displayed); return; }
    const w = new Wander(displayed, { timing, reducedMotion: prefersReducedMotion() });
    w.setBusy(busySet.current);
    wander.current = w;
    wanderFloor.current = displayed.id;
  }, [displayed, timing]);
  useEffect(() => {
    busySet.current = new Set(busyKey ? busyKey.split(',').map(Number) : []);
    wander.current?.setBusy(busySet.current);
  }, [busyKey]);

  /** This frame's walkers (the frame sets them, Agents and the labels read them) and reduced-motion setting. */
  const walkersRef = useRef<readonly Walker[]>([]);
  const reducedRef = useRef(prefersReducedMotion());
  /** What the street drew last frame (Street writes it; the dev hook reads it). */
  const streetState = useRef<StreetState>({ opacity: 0, cars: 0, people: 0, frozen: false, t: 0, wind: null, wheels: [], standInTrees: 0 });
  /** What the office look has loaded, its storeys and their band glow (the tower writes it). */
  const lookRef = useRef<LookState>(newLookState());
  /** What the last whole frame drew, every pass included (RenderInfo writes it; the dev hook reads it). */
  const renderRef = useRef<FrameReading | null>(null);
  /** Whether the camera is moving (a glide or a turn): the same flag the dev hook reports; bloom's governor skips it. */
  const movingRef = useRef(false);

  // One frame, run by Driver (the Canvas only runs frames while the office is the screen showing): the glide, the
  // move's staging, the wander engine, this frame's walkers, the labels and the fps counter. Returns the camera to draw.
  const fpsFrames = useRef<{ times: number[]; shownAt: number }>({ times: [], shownAt: 0 });
  const step = useRef((dt: number, ts: number): Cam => {
    const reducedMotion = prefersReducedMotion();
    reducedRef.current = reducedMotion;

    advance(ts);
    movingRef.current = busy();
    // The floor's labels follow its contents (none once a leave has landed); nothing on them takes a click mid-move.
    stageLabels(labels, shownRef.current === null ? 0 : stagingRef.current.contents, busy());

    const w = wander.current;
    if (w) {
      w.setReducedMotion(reducedMotion);
      w.step(dt);
      walkersRef.current = w.walkers();
    } else {
      walkersRef.current = [];
    }
    // The floor you are in is gone: once its last leaver has reached the lift, back to the building.
    leaveIfGone(() => !w || w.leaving() === 0);

    syncPartsTurn();
    if (view.current.width > 0) positionLabels(labels, cam.current, view.current, walkersRef.current);
    if (showFps) {
      const f = fpsFrames.current;
      f.times.push(ts);
      f.times = f.times.filter((t) => ts - t <= 1000);
      if (fps.current && ts - f.shownAt >= 250) { f.shownAt = ts; fps.current.textContent = `${f.times.length} fps`; }
    }
    return cam.current;
  });

  // Wheel and trackpad pinch zoom: deltas add up to whole steps (wheel.ts). Not while a move or a turn runs.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const state = wheelState();
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (view.current.width === 0 || busy()) return;
      const dir = wheelStep(state, e, performance.now());
      if (dir === 0) return;
      landGlide();
      framed.current = false;
      const r = el.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      cam.current = zoomAt(cam.current, view.current, at, dir, sizeNow(), covered());
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drag to pan, click to select or enter. A window pointermove with no button down ends a drag whose pointerup was missed.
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
    if (unavailable || busy()) return;
    if (e.button !== 0) return; // the main button only: a right-click neither drags nor selects
    // The label buttons and the floor bar handle their own clicks: capturing the pointer here would take them away.
    if (e.target instanceof Element && e.target.closest('button, [data-testid="floor-bar"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    drag.current = { id: e.pointerId, sx: p.x, sy: p.y, lx: p.x, ly: p.y, moved: false };
  };
  const onPointerMove = (e: ReactPointerEvent): void => {
    const d = drag.current;
    if (!d || e.buttons === 0) {
      // Hover, in the building view only: the storey under the pointer.
      const hit = !unavailable && !busy() && shownRef.current === null && view.current.width > 0
        ? hitStorey(live.current.floors.length, cam.current, view.current, local(e)) : null;
      if (hit !== hoveredRef.current) { hoveredRef.current = hit; setHovered(hit); }
      return;
    }
    if (d.id !== e.pointerId) return;
    if (busy()) { drag.current = null; return; }
    const p = local(e);
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < DRAG_SLOP) return;
    if (!d.moved) { landGlide(); framed.current = false; clearHover(); }
    d.moved = true;
    cam.current = panBy(cam.current, p.x - d.lx, p.y - d.ly, view.current, sizeNow(), covered());
    d.lx = p.x; d.ly = p.y;
  };
  const onPointerUp = (e: ReactPointerEvent): void => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.id !== e.pointerId || busy()) return;
    const at = local(e);
    if (shownRef.current === null) {
      const i = hitStorey(live.current.floors.length, cam.current, view.current, at);
      if (i !== null) enter(i);
      return;
    }
    const floor = live.current.displayed;
    if (!floor) return;
    const hit = hitFloor(floor, walkersRef.current, cam.current, view.current, at);
    const s = useOffice.getState();
    if (hit?.kind === 'agent') s.selectAgent(hit.agentId);
    else if (hit?.kind === 'hiring') s.setScreen('hiring');
    else if (hit?.kind === 'board') s.setScreen('projects');
  };

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__agentOfficeCamera = () => ({
      cx: cam.current.cx, cy: cam.current.cy, zoom: cam.current.zoom, turn: cam.current.turn,
      gliding: glide.current !== null, moving: busy(), place: placeKey(useOffice.getState().place),
    });
    w.__agentOfficeWalkers = () => wander.current?.walkers() ?? [];
    w.__agentOfficeFloorOf = (id: number) => {
      const i = floorIndexOf(live.current.floors, id);
      return i < 0 ? null : live.current.floors[i].id;
    };
    // Where an agent's figure (half way up) is on the page, in viewport coordinates; null in the building view or
    // without a walker.
    w.__agentOfficeScreenPoint = (id: number) => {
      if (!inFloorNow()) return null;
      const walker = wander.current?.walkers().find((a) => a.agentId === id);
      if (!walker || !root.current) return null;
      const r = root.current.getBoundingClientRect();
      const s = toScreen(cam.current, view.current, { x: walker.x + 0.5, h: FIGURE_H / 2, y: walker.y + 0.5 });
      return { x: r.left + s.x, y: r.top + s.y };
    };
    w.__agentOfficeStreet = () => ({ ...streetState.current });
    w.__agentOfficeLook = () => lookReading(lookRef.current);
    w.__agentOfficeRenderInfo = () => renderRef.current && ({ ...renderRef.current });
    return () => {
      delete w.__agentOfficeStreet; delete w.__agentOfficeCamera; delete w.__agentOfficeWalkers; delete w.__agentOfficeFloorOf; delete w.__agentOfficeScreenPoint; delete w.__agentOfficeLook; delete w.__agentOfficeRenderInfo;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The shadow camera covers the tower while it shows, else just the floor.
  const towerShown = shownId === null || stage?.kind === 'enter' || stage?.kind === 'leave';
  const placeIndex = place.kind === 'floor' ? floors.findIndex((f) => f.id === place.floorId) : -1;
  const barFloor = placeIndex >= 0 ? floors[placeIndex] : displayed;

  return (
    // `isolate` keeps the labels' z-indexes inside this layer, under the panels drawn over it.
    <div
      ref={root}
      data-testid="office-map"
      data-place={placeKey(place)}
      className="absolute inset-0 isolate touch-none overflow-hidden"
      style={{ cursor: hovered !== null ? 'pointer' : undefined }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={clearHover}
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
              <Canvas orthographic flat dpr={[1, 2]} shadows="percentage" frameloop={visible ? 'always' : 'never'} camera={{ near: 1, far: 1000 }}>
                <Backdrop />
                <Driver step={step} />
                {import.meta.env.DEV && <RenderInfo into={renderRef} />}
                <SceneBoundary onError={onError}>
                  <Suspense fallback={null}>
                    <Lights width={towerShown ? SHADOW_BOX.w : FLOOR_W} depth={towerShown ? SHADOW_BOX.d : FLOOR_D}
                      height={towerShown ? towerHeight(floors.length) : WALL_HIGH} stagingRef={stagingRef} />
                    <Tower floors={floors} windows={windows} stagingRef={stagingRef} hoveredRef={hoveredRef}
                      target={stage?.storey ?? null} lookRef={lookRef} />
                    <Floor parts={parts} stagingRef={stagingRef}>
                      <Agents walkersRef={walkersRef} looks={looks} colours={colors} visuals={visuals} reducedRef={reducedRef} />
                      <Screens screens={parts.screens} visuals={visuals} />
                    </Floor>
                    <Ready onReady={onReady} />
                  </Suspense>
                </SceneBoundary>
                <Street stagingRef={stagingRef} stateRef={streetState} lookRef={lookRef} />
                <Effects lookRef={lookRef} movingRef={movingRef} />
              </Canvas>
            </SceneBoundary>
          </div>
          {shownId === null ? (
            <Labels mode="building" floors={floors} windows={windows} hovered={hovered} onFloor={onSign}
              agents={agents} visuals={visuals} registry={labels} />
          ) : (
            <Labels mode="floor" floor={displayed ?? sceneFloor} agents={agents} visuals={visuals} registry={labels} />
          )}
          {place.kind === 'floor' && barFloor && (
            <FloorBar floor={barFloor} isTop={placeIndex === floors.length - 1}
              onBuilding={onBuilding} onTurn={onTurn} onFloor={onFloor} />
          )}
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
