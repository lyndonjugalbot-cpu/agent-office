import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useOffice, type Place } from '../state/store';
import {
  clampCam, coveredWidth, framedBeside, frameRect, GLIDE_MS, glideAt, normaliseTurn, overview, shiftForPanel, TURN_MS,
  FRAME_MIN, type Cam, type Glide, type MapSize, type View,
} from './camera';
import { WALL_HIGH } from './iso';
import { emptyFloor, type FloorMap } from './layout';
import { prefersReducedMotion } from './motion';
import { FLOOR_D, FLOOR_W } from './tiles';
import { ISLAND, ISLAND_BOUNDS } from './island';
import { STREET_FRAME } from './street';
import { STAGGER_SPAN, TOWER_RECT, towerHeight } from './tower';
import { landTurn, MOVE_MS, pressTurn, stagingAt, type Move, type Staging, type TurnQueue } from './transition';

/** The building view's map: the whole ground (the street included), as tall as the tower; panning stays on the ground. */
/** The tower's footprint, grown by the most any storey is staggered. */
const TOWER_SPAN = {
  x: TOWER_RECT.x - STAGGER_SPAN.x, y: TOWER_RECT.y - STAGGER_SPAN.y,
  w: TOWER_RECT.w + 2 * STAGGER_SPAN.x, h: TOWER_RECT.h + 2 * STAGGER_SPAN.y,
};
const towerSize = (count: number): MapSize => ({ ...ISLAND_BOUNDS, land: ISLAND, top: towerHeight(count), tower: TOWER_SPAN });
const FLOOR_SIZE: MapSize = { w: FLOOR_W, h: FLOOR_D, top: WALL_HIGH };

export const floorIndexOf = (floors: readonly FloorMap[], agentId: number): number =>
  floors.findIndex((f) => f.desks.some((d) => d.agentId === agentId));

const sameCam = (a: Cam, b: Cam): boolean =>
  Math.abs(a.cx - b.cx) < 1e-6 && Math.abs(a.cy - b.cy) < 1e-6 && a.zoom === b.zoom && a.turn === b.turn;

/** The move the scene is staging, for the parts drawn by React (the tower's target storey, the lights). */
export interface Stage { kind: Move['kind']; storey: number | null }

export interface OfficeMovesInput {
  floors: FloorMap[];
  /** The agent panel is open over the right of the map. */
  panelOpen: boolean;
  /** No office is drawn (no WebGL, or the scene failed). */
  unavailable: boolean;
  /** The floor you are in is gone from the building. */
  gone: boolean;
  place: Place;
  agentShown: { id: number; n: number } | null;
  cameraReset: number;
  /** The map's box, whose size the camera tracks. */
  root: RefObject<HTMLDivElement | null>;
  /** Ends a pending drag: a move or a turn cancels it. Must only touch refs (the first render's copy is kept). */
  cancelDrag: () => void;
  /** Clears the storey hover. Must only touch refs and state setters (the first render's copy is kept). */
  clearHover: () => void;
}

export interface OfficeMoves {
  cam: { current: Cam }; view: { current: View }; glide: { current: Glide | null }; framed: { current: boolean };
  stagingRef: { current: Staging };
  /** The floor shown now, as the frame and the input handlers see it. */
  shownRef: { current: string | null };
  /** What the frame and the input handlers read, so they never go stale. */
  live: { current: { floors: FloorMap[]; displayed: FloorMap | null; panelOpen: boolean } };
  shownId: string | null;
  stage: Stage | null;
  partsTurn: number;
  displayed: FloorMap | null;
  sceneFloor: FloorMap;
  busy: () => boolean; inFloorNow: () => boolean; sizeNow: () => MapSize; covered: () => number;
  buildingCam: () => Cam; landGlide: () => void; enter: (i: number) => void;
  /** The frame's glide, the turn landing and the move's staging. */
  advance: (ts: number) => void;
  /** The frame, after the wander: back to the building once a gone floor's last leaver (`leaversDone`) is out. */
  leaveIfGone: (leaversDone: () => boolean) => void;
  /** The frame: the floor's walls follow the camera's quarter turn. */
  syncPartsTurn: () => void;
  onTurn: (dir: 1 | -1) => void; onBuilding: () => void; onFloor: (dir: 1 | -1) => void; onSign: (i: number) => void;
}

/**
 * Where the office's camera is and which floor it shows: the glides, the moves between the building and a floor, the
 * quarter turns, the agent panel's re-framing and the Team list's showAgent.
 */
export function useOfficeMoves(input: OfficeMovesInput): OfficeMoves {
  const { floors, panelOpen, unavailable, gone, place, agentShown, cameraReset, root, cancelDrag, clearHover } = input;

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

  const cam = useRef<Cam>({ cx: 0, cy: 0, zoom: FRAME_MIN, turn: partsTurn });
  const glide = useRef<Glide | null>(null);
  /** The camera still shows the framing it was last sent to (no pan or wheel zoom since): the agent panel re-frames it. */
  const framed = useRef(true);
  const view = useRef<View>({ width: 0, height: 0 });
  const stagingRef = useRef<Staging>(stagingAt(null, shownId !== null, 0));
  const move = useRef<Move | null>(null);
  /** A change of floor: the floor shown from the move's midpoint. */
  const swapTo = useRef<string | null>(null);
  const turnQ = useRef<TurnQueue>({ running: false, queued: null });
  /** A showAgent that came during a move or a turn: acted on when it lands (the latest wins). */
  const pendingAgent = useRef<number | null>(null);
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
    framedBeside(view.current, covered(), (v) => overview(towerSize(live.current.floors.length), v, STREET_FRAME));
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
    cancelDrag();
    move.current = m;
    setStage({ kind: m.kind, storey });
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
    cancelDrag();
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

  // Sync external place changes (resetCamera inside a floor, or Visit from DepartmentsScreen) into the 3D scene.
  useEffect(() => {
    if (place.kind === 'building' && shownRef.current !== null && move.current?.kind !== 'leave') {
      leave();
    } else if (place.kind === 'floor' && place.floorId !== shownRef.current && !busy()) {
      const i = live.current.floors.findIndex((f) => f.id === place.floorId);
      if (i >= 0) {
        if (shownRef.current === null) enter(i);
        else change(i);
      }
    }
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
  useEffect(() => {
    if (gone && prefersReducedMotion() && !busy()) leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  const advance = (ts: number): void => {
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
  };

  const leaveIfGone = (leaversDone: () => boolean): void => {
    const p = useOffice.getState().place;
    if (!move.current && p.kind === 'floor' && !live.current.floors.some((f) => f.id === p.floorId) && leaversDone()) {
      leave();
    }
  };

  const syncPartsTurn = (): void => {
    const turn = normaliseTurn(cam.current.turn);
    if (turn !== partsTurnRef.current) { partsTurnRef.current = turn; setPartsTurn(turn); }
  };

  return {
    cam, view, glide, framed, stagingRef, shownRef, live,
    shownId, stage, partsTurn, displayed, sceneFloor,
    busy, inFloorNow, sizeNow, covered, buildingCam, landGlide, enter, advance, leaveIfGone, syncPartsTurn,
    onTurn, onBuilding, onFloor, onSign,
  };
}
