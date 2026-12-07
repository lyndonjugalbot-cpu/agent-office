import type { Task } from '@agent-office/shared';
import { Canvas } from '@react-three/fiber';
import {
  Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent,
} from 'react';
import { useOffice, type Place } from '../state/store';
import { CLIPS } from './art';
import {
  clampCam, coveredWidth, framedBeside, frameRect, GLIDE_MS, glideAt, normaliseTurn, overview, panBy, shiftForPanel,
  toScreen, TURN_MS, zoomAt, ZOOMS, type Cam, type Glide, type MapSize, type View,
} from './camera';
import { FALLBACK_COLOUR, normaliseColour } from './colour';
import { FloorBar } from './FloorBar';
import { hitFloor, hitStorey } from './hit';
import { FIGURE_H, WALL_HIGH } from './iso';
import { createLabelRegistry, Labels, positionLabels, stageLabels } from './Labels';
import { emptyFloor, layoutBuilding, type FloorMap } from './layout';
import { lookFor } from './look';
import { prefersReducedMotion } from './motion';
import { Agents } from './scene/Agents';
import { Driver, Ready, SceneBoundary, webglAvailable } from './scene/Driver';
import { Floor } from './scene/Floor';
import { Lights } from './scene/Lights';
import { floorParts } from './scene/parts';
import { Screens } from './scene/Screens';
import { Tower } from './scene/Tower';
import { FLOOR_D, FLOOR_W } from './tiles';
import { floorWindows, towerHeight } from './tower';
import { landTurn, MOVE_MS, pressTurn, stagingAt, type Move, type Staging, type TurnQueue } from './transition';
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

const towerSize = (count: number): MapSize => ({ w: FLOOR_W, h: FLOOR_D, top: towerHeight(count) });
const FLOOR_SIZE: MapSize = { w: FLOOR_W, h: FLOOR_D, top: WALL_HIGH };

/** 'building' or 'floor:<id>:<turn>': the office map's data-place and the dev camera hook's place. */
const placeKey = (p: Place): string => (p.kind === 'building' ? 'building' : `floor:${p.floorId}:${p.turn}`);

const floorIndexOf = (floors: readonly FloorMap[], agentId: number): number =>
  floors.findIndex((f) => f.desks.some((d) => d.agentId === agentId));

const sameCam = (a: Cam, b: Cam): boolean =>
  Math.abs(a.cx - b.cx) < 1e-6 && Math.abs(a.cy - b.cy) < 1e-6 && a.zoom === b.zoom && a.turn === b.turn;

/** The move the scene is staging, for the parts drawn by React (the tower's target storey, the lights). */
interface Stage { kind: Move['kind']; storey: number | null }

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
    () => floors.map((f) => floorWindows(f.kind === 'lobby' ? null : f.desks.map((d) => d.agentId), tasks, seen, now)),
    [floors, tasks, seen, now],
  );
  // Keyed on the ids, so the wander engine is only told when someone starts or stops being busy.
  const busyKey = [...visuals]
    .filter(([, v]) => v.alert || v.status === 'queued' || v.status === 'working' || v.status === 'waiting_for_you')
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

  // The floor whose inside is drawn (null: the building view). It follows `place`, but lags it through a move: it
  // stays during a leave until the move lands, and changes at the midpoint of a change of floor.
  const [startPlace] = useState(() => useOffice.getState().place);
  const [shownId, setShownId] = useState<string | null>(startPlace.kind === 'floor' ? startPlace.floorId : null);
  const shownRef = useRef(shownId);
  const show = (id: string | null): void => { shownRef.current = id; setShownId(id); };
  const [stage, setStage] = useState<Stage | null>(null);
  /** The quarter turn the floor's walls are built for: Math.round(cam.turn), set by the frame. */
  const [partsTurn, setPartsTurn] = useState<number>(startPlace.kind === 'floor' ? startPlace.turn : 0);
  const partsTurnRef = useRef(partsTurn);
  /** The storey under the pointer in the building view. */
  const [hovered, setHovered] = useState<number | null>(null);
  const hoveredRef = useRef<number | null>(null);

  // The floor shown, or, once it has gone from the building (its last agent left), the same floor emptied, so its
  // leavers still walk to the lift. `lastShown` remembers it and its storey index.
  const lastShown = useRef<{ floor: FloorMap; index: number } | null>(null);
  const displayed = useMemo((): FloorMap | null => {
    if (shownId === null) return null;
    const i = floors.findIndex((f) => f.id === shownId);
    if (i >= 0) {
      lastShown.current = { floor: floors[i], index: i };
      return floors[i];
    }
    const last = lastShown.current;
    return last && last.floor.id === shownId ? emptyFloor(last.floor) : null;
  }, [floors, shownId]);
  // Floor stays mounted (hidden by its staging) in the building view, so its models load with the tower's.
  const sceneFloor = displayed ?? lastShown.current?.floor ?? floors[0];
  const parts = useMemo(() => floorParts(sceneFloor, { sitting: CLIPS.sit !== null, turn: partsTurn }), [sceneFloor, partsTurn]);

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

  const root = useRef<HTMLDivElement>(null);
  const fps = useRef<HTMLSpanElement>(null);
  const cam = useRef<Cam>({ cx: 0, cy: 0, zoom: ZOOMS[0], turn: partsTurn });
  const glide = useRef<Glide | null>(null);
  /** The camera still shows the framing it was last sent to (no pan or wheel zoom since): the agent panel re-frames it. */
  const framed = useRef(true);
  const view = useRef<View>({ width: 0, height: 0 });
  /** This frame's walkers (the frame sets them, Agents and the labels read them) and reduced-motion setting. */
  const walkersRef = useRef<readonly Walker[]>([]);
  const reducedRef = useRef(prefersReducedMotion());
  const stagingRef = useRef<Staging>(stagingAt(null, shownId !== null, 0));
  const move = useRef<Move | null>(null);
  /** A change of floor: the floor shown from the move's midpoint. */
  const swapTo = useRef<string | null>(null);
  const turnQ = useRef<TurnQueue>({ running: false, queued: null });
  /** A showAgent that came during a move or a turn: acted on when it lands (the latest wins). */
  const pendingAgent = useRef<number | null>(null);
  /** The pointer held down on the map: a click until it moves DRAG_SLOP, then a pan. A move or a turn cancels it. */
  const drag = useRef<{ id: number; sx: number; sy: number; lx: number; ly: number; moved: boolean } | null>(null);
  // What the frame and the input handlers read, so they never go stale.
  const live = useRef({ floors, displayed, panelOpen });
  live.current = { floors, displayed, panelOpen };

  /** A move or a turn runs: clicks, sign clicks, the floor bar and keys do nothing. */
  const busy = (): boolean => move.current !== null || turnQ.current.running;
  const inFloorNow = (): boolean => useOffice.getState().place.kind === 'floor';
  const sizeNow = (): MapSize => (inFloorNow() ? FLOOR_SIZE : towerSize(live.current.floors.length));
  /** The screen width the agent panel covers now, for the clamp and the framing. */
  const covered = (): number => coveredWidth(view.current.width, live.current.panelOpen);
  const buildingCam = (): Cam =>
    framedBeside(view.current, covered(), (v) => overview(towerSize(live.current.floors.length), v));
  // Every floor has the same inner rect.
  const floorCam = (turn: number): Cam =>
    framedBeside(view.current, covered(), (v) => frameRect(live.current.floors[0].inner, v, FLOOR_SIZE, turn));
  /** The framing for where the office is now. */
  const framing = (): Cam => {
    const p = useOffice.getState().place;
    return p.kind === 'floor' ? floorCam(p.turn) : buildingCam();
  };
  const instant = (): boolean => prefersReducedMotion() || view.current.width === 0;

  /** Ends a glide where it was going, so drag and wheel start from a whole zoom level. */
  const landGlide = (): void => {
    if (glide.current) { cam.current = { ...glide.current.to, turn: normaliseTurn(glide.current.to.turn) }; glide.current = null; }
  };
  const glideTo = (to: Cam, ms = GLIDE_MS): void => {
    if (instant() || sameCam(cam.current, to)) { cam.current = to; glide.current = null; return; }
    glide.current = { from: cam.current, to, start: performance.now(), ms };
  };

  // The agent panel opening or closing: a framed view is framed again beside (or without) it; a view the owner panned
  // or zoomed keeps its zoom and slides sideways, so what they were looking at stays in the uncovered part. While a
  // move or a turn runs this waits until it lands.
  const lastPanel = useRef(panelOpen);
  const syncPanel = (): void => {
    const open = live.current.panelOpen;
    if (lastPanel.current === open || busy()) return;
    lastPanel.current = open;
    if (view.current.width === 0) return;
    if (framed.current) { glideTo(framing()); return; }
    const from = glide.current ? glide.current.to : cam.current;
    const to = shiftForPanel(from, coveredWidth(view.current.width, true), open, sizeNow());
    if (to !== from) glideTo(to);
  };

  const startMove = (m: Move, storey: number | null): void => {
    drag.current = null;
    move.current = m;
    setStage({ kind: m.kind, storey });
  };
  const clearHover = (): void => {
    if (hoveredRef.current === null) return;
    hoveredRef.current = null;
    setHovered(null);
  };

  /** Building → the floor at index `i`, at turn 0. */
  const enter = (i: number): void => {
    const floor = live.current.floors[i];
    if (!floor) return;
    useOffice.getState().enterFloor(floor.id);
    show(floor.id);
    clearHover();
    framed.current = true;
    if (instant()) { cam.current = floorCam(0); glide.current = null; return; }
    const start = performance.now();
    startMove({ kind: 'enter', storey: i, start }, i);
    glide.current = { from: cam.current, to: floorCam(0), start, ms: MOVE_MS };
  };

  /** Floor → building: the Building button, Escape, resetCamera, or the floor's removal. */
  const leave = (): void => {
    const storey = lastShown.current?.index ?? 0;
    turnQ.current = { running: false, queued: null };
    swapTo.current = null;
    if (inFloorNow()) useOffice.getState().leaveFloor();
    framed.current = true;
    if (instant()) {
      move.current = null;
      setStage(null);
      show(null);
      cam.current = buildingCam();
      glide.current = null;
      return;
    }
    const start = performance.now();
    const turn = ((cam.current.turn % 4) + 4) % 4;
    startMove({ kind: 'leave', storey, start }, storey);
    // The shorter way round back to the building's fixed angle; 4 lands as 0.
    glide.current = { from: { ...cam.current, turn }, to: { ...buildingCam(), turn: turn <= 2 ? 0 : 4 }, start, ms: MOVE_MS };
  };

  /** Floor → the floor at index `i`, keeping the turn; the camera stays and is framed again after the midpoint. */
  const change = (i: number): void => {
    const p = useOffice.getState().place;
    const to = live.current.floors[i];
    if (p.kind !== 'floor' || !to || to.id === p.floorId) return;
    const from = live.current.floors.findIndex((f) => f.id === p.floorId);
    useOffice.getState().enterFloor(to.id);
    framed.current = true;
    if (instant()) { show(to.id); cam.current = floorCam(p.turn); glide.current = null; return; }
    swapTo.current = to.id;
    startMove({ kind: 'change', dir: i > from ? 1 : -1, start: performance.now() }, null);
  };

  /** The Team list's showAgent: to the agent's floor, from the building or from another floor. */
  const goToAgent = (agentId: number): void => {
    const i = floorIndexOf(live.current.floors, agentId);
    if (i < 0) return; // fired: no floor
    const p = useOffice.getState().place;
    if (p.kind === 'building') enter(i);
    else if (live.current.floors[i].id !== p.floorId) change(i);
    // On it already: the panel effect frames the floor beside the panel.
  };

  /**
   * After a move or the last queued turn lands: catch up with the panel, with a storey added or removed meanwhile (a
   * framed building view frames the tower as it is now), and with a showAgent that waited.
   */
  const settle = (): void => {
    if (busy()) return;
    syncPanel();
    if (shownRef.current === null && !inFloorNow() && framed.current && view.current.width > 0) {
      const to = buildingCam();
      if (!sameCam(glide.current ? glide.current.to : cam.current, to)) glideTo(to);
    }
    const id = pendingAgent.current;
    pendingAgent.current = null;
    if (id !== null) goToAgent(id);
  };

  const startTurn = (dir: 1 | -1): void => {
    // A drag pending from before the turn would land the turn's glide (landGlide) and leave the turn running for good.
    drag.current = null;
    const base = glide.current ? glide.current.to : cam.current;
    const turn = Math.round(cam.current.turn) + dir;
    useOffice.getState().setTurn(normaliseTurn(turn));
    const to = { ...base, turn };
    if (instant()) { cam.current = { ...to, turn: normaliseTurn(turn) }; glide.current = null; turnLanded(); return; }
    glide.current = { from: cam.current, to, start: performance.now(), ms: TURN_MS };
  };
  const turnLanded = (): void => {
    const r = landTurn(turnQ.current);
    turnQ.current = r.q;
    if (r.start !== null) startTurn(r.start);
    else settle();
  };

  // The handlers below only touch refs and state setters, so the first render's closures stay valid: stable
  // callbacks for the floor bar, whose key listener re-subscribes when they change.
  const onTurn = useCallback((dir: 1 | -1): void => {
    if (move.current || !inFloorNow()) return;
    const r = pressTurn(turnQ.current, dir);
    turnQ.current = r.q;
    if (r.start !== null) startTurn(r.start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onBuilding = useCallback((): void => {
    if (!busy() && inFloorNow()) leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onFloor = useCallback((dir: 1 | -1): void => {
    const p = useOffice.getState().place;
    if (busy() || p.kind !== 'floor') return;
    const i = live.current.floors.findIndex((f) => f.id === p.floorId);
    if (i >= 0) change(i + dir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onSign = useCallback((i: number): void => {
    if (!busy() && shownRef.current === null) enter(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track the box's size (the Canvas sizes itself to it); keep the centre and zoom. The first size frames with no glide.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w === 0 || h === 0) return;
      const first = view.current.width === 0;
      view.current = { width: w, height: h };
      if (first) framed.current = true;
      cam.current = first ? framing() : clampCam(cam.current, sizeNow(), covered());
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The place went back to the building without us (resetCamera inside a floor): leave as the Building button does.
  useEffect(() => {
    if (place.kind === 'building' && shownRef.current !== null && move.current?.kind !== 'leave') leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place]);

  // The Overview button in the building view: back to the building framing.
  const lastReset = useRef(cameraReset);
  useEffect(() => {
    if (lastReset.current === cameraReset) return;
    lastReset.current = cameraReset;
    if (view.current.width === 0 || busy() || shownRef.current !== null) return;
    framed.current = true;
    glideTo(buildingCam());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraReset]);

  // A storey added or removed in the building view: a framed view frames the new tower.
  useEffect(() => {
    if (view.current.width === 0 || busy() || shownRef.current !== null || !framed.current) return;
    glideTo(buildingCam());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floors.length]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(syncPanel, [panelOpen]);

  // The Team list asked for an agent: go to their floor now, or when the move or turn running lands. With no office
  // drawn there is nowhere to go: the panel opens and the place stays the building (so Overview stays).
  const handledShow = useRef(agentShown);
  useEffect(() => {
    if (!agentShown || agentShown === handledShow.current) return;
    handledShow.current = agentShown;
    if (unavailable) return;
    if (busy()) { pendingAgent.current = agentShown.id; return; }
    goToAgent(agentShown.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentShown]);

  // The floor you are in is gone: with reduced motion its leavers vanish at once, so leave now (the frame does it
  // otherwise, once they have reached the lift).
  const gone = place.kind === 'floor' && !floors.some((f) => f.id === place.floorId);
  useEffect(() => {
    if (gone && prefersReducedMotion() && !busy()) leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  // One frame, run by Driver (the Canvas only runs frames while the office is the screen showing): the glide, the
  // move's staging, the wander engine, this frame's walkers, the labels and the fps counter. Returns the camera to draw.
  const fpsFrames = useRef<{ times: number[]; shownAt: number }>({ times: [], shownAt: 0 });
  const step = useRef((dt: number, ts: number): Cam => {
    const reducedMotion = prefersReducedMotion();
    reducedRef.current = reducedMotion;

    if (glide.current) {
      const g = glideAt(glide.current, ts);
      cam.current = g.cam;
      if (g.done) {
        glide.current = null;
        cam.current = { ...g.cam, turn: normaliseTurn(g.cam.turn) };
        if (turnQ.current.running) turnLanded();
      }
    } else if (turnQ.current.running) {
      // A turn's glide ended without landing (nothing should do that now): land the turn so the office never stays busy.
      turnLanded();
    }

    const m = move.current;
    const s = stagingAt(m, shownRef.current !== null, ts);
    stagingRef.current = s;
    if (m) {
      if (m.kind === 'change' && s.swapped && swapTo.current !== null) {
        show(swapTo.current);
        swapTo.current = null;
        glideTo(framing(), Math.max(1, m.start + MOVE_MS - ts));
      }
      if (s.done) {
        move.current = null;
        setStage(null);
        if (m.kind === 'leave') show(null);
        settle();
      }
    }
    // The floor's labels follow its contents (none once a leave has landed); nothing on them takes a click mid-move.
    stageLabels(labels, shownRef.current === null ? 0 : s.contents, busy());

    const w = wander.current;
    if (w) {
      w.setReducedMotion(reducedMotion);
      w.step(dt);
      walkersRef.current = w.walkers();
    } else {
      walkersRef.current = [];
    }
    // The floor you are in is gone: once its last leaver has reached the lift, back to the building.
    const p = useOffice.getState().place;
    if (!move.current && p.kind === 'floor' && !live.current.floors.some((f) => f.id === p.floorId) && (!w || w.leaving() === 0)) {
      leave();
    }

    const turn = normaliseTurn(cam.current.turn);
    if (turn !== partsTurnRef.current) { partsTurnRef.current = turn; setPartsTurn(turn); }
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
    return () => {
      delete w.__agentOfficeCamera; delete w.__agentOfficeWalkers; delete w.__agentOfficeFloorOf; delete w.__agentOfficeScreenPoint;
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
              <Canvas orthographic dpr={[1, 2]} shadows="percentage" frameloop={visible ? 'always' : 'never'} camera={{ near: 1, far: 1000 }}>
                <Driver step={step} />
                <SceneBoundary onError={onError}>
                  <Suspense fallback={null}>
                    <Lights width={FLOOR_W} depth={FLOOR_D} height={towerShown ? towerHeight(floors.length) : WALL_HIGH} />
                    <Tower floors={floors} windows={windows} stagingRef={stagingRef} hoveredRef={hoveredRef}
                      target={stage?.storey ?? null} />
                    <Floor parts={parts} stagingRef={stagingRef}>
                      <Agents walkersRef={walkersRef} looks={looks} colours={colors} visuals={visuals} reducedRef={reducedRef} />
                      <Screens screens={parts.screens} visuals={visuals} />
                    </Floor>
                    <Ready onReady={onReady} />
                  </Suspense>
                </SceneBoundary>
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
