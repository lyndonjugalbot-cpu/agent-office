import { CAMERA_FLY_MS } from '@agent-office/shared';
import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { useOffice } from '../state/store';
import {
  cameraPosition, clampYaw, clampZoom, coveredWidth, easeInOutCubic, FOV, framedPose, frameDistance, lerpPose,
  type CameraPose,
} from './camera-math';
import type { OfficeLayout } from './layout';
import { prefersReducedMotion } from '../office/motion';

const YAW_PER_PIXEL = 0.005;
const ZOOM_PER_WHEEL_UNIT = 0.001;

interface Flight { from: CameraPose; to: CameraPose; start: number }

/** Dev-only test hook: the e2e tests read the camera pose (the camera lives in refs, not in React state). */
type CameraHook = () => CameraPose & { flying: boolean };
const hookWindow = window as unknown as { __agentOfficeCamera?: CameraHook };

/**
 * The camera (§11.3): looks at the floor-plan point (x, z) from `dist × zoom` away at a 45° pitch, turned by `yaw`.
 *
 * - The overview frames the whole office; a focused room is framed instead.
 * - Every reframe (a room click, Overview) flies over CAMERA_FLY_MS to the view's framing at yaw 0 and zoom 1. Under
 *   reduced motion it jumps.
 * - Dragging turns the view up to ±45°. The wheel (or a trackpad pinch) zooms between 0.6× and 2× the framing
 *   distance. A touch pinch is not handled.
 * - While the agent panel is open, the view is framed in the canvas width the panel leaves uncovered.
 *
 * Everything happens in refs: no React state changes while the camera moves.
 */
export function CameraRig({ layout }: { layout: OfficeLayout }) {
  const focused = useOffice((s) => s.focusedDivision);
  const reset = useOffice((s) => s.cameraReset);
  const focusDivision = useOffice((s) => s.focusDivision);
  const panelOpen = useOffice(
    (s) => s.screen === 'office' && s.selectedAgentId !== null && !!s.snapshot?.team.some((a) => a.id === s.selectedAgentId && a.firedAt === null),
  );
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => Math.max(1, s.size.height));
  const covered = coveredWidth(width, panelOpen);

  const room = focused ? layout.rooms.find((r) => r.division === focused) : undefined;
  const rect = room?.rect ?? layout.bounds;
  const goalX = rect.x + rect.width / 2;
  const goalZ = rect.z + rect.depth / 2;
  const goalDist = frameDistance(rect, FOV, (width - covered) / height);
  // What the owner asked to look at: a reframe flies whenever this changes.
  const view = `${room ? room.division : ''}#${reset}`;

  const pose = useRef<CameraPose | null>(null);
  const flight = useRef<Flight | null>(null);
  const lastView = useRef<string | null>(null);
  const position = useRef<[number, number, number]>([0, 0, 0]);
  const lookAt = useRef(new Vector3());

  const apply = useCallback(() => {
    const p = pose.current;
    if (!p) return;
    camera.position.fromArray(cameraPosition(p, position.current));
    camera.lookAt(lookAt.current.set(p.x, 0, -p.z));
    invalidate();
  }, [camera, invalidate]);

  // The projection: react-three-fiber is told to leave the camera alone (`manual`), so a covered strip on the right can
  // be cut off with a view offset, putting the view's centre in the middle of the uncovered part.
  useLayoutEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    camera.manual = true;
    camera.aspect = (width + covered) / height;
    if (covered > 0) camera.setViewOffset(width + covered, height, covered, 0, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, width, height, covered, invalidate]);

  // A focused room that no longer exists (its last agent was fired) falls back to the overview.
  const roomExists = !!room;
  useEffect(() => {
    if (focused && !roomExists) focusDivision(null);
  }, [focused, roomExists, focusDivision]);

  useEffect(() => {
    const goal = framedPose(goalX, goalZ, goalDist);
    const reframe = lastView.current !== null && lastView.current !== view;
    lastView.current = view;
    const p = pose.current;
    if (!p) {
      pose.current = goal;
    } else if (reframe && !prefersReducedMotion()) {
      flight.current = { from: { ...p }, to: goal, start: performance.now() };
    } else if (reframe) {
      flight.current = null;
      Object.assign(p, goal);
    } else if (flight.current) {
      // The framing moved mid-flight (a resize, the panel opening, a hire): keep flying, to the new framing.
      Object.assign(flight.current.to, { x: goalX, z: goalZ, dist: goalDist });
    } else {
      // Reframe in place, keeping the owner's turn and zoom.
      Object.assign(p, { x: goalX, z: goalZ, dist: goalDist });
    }
    apply();
  }, [goalX, goalZ, goalDist, view, apply]);

  // Priority -1: the camera moves before the labels are projected for the same frame (negative priorities run first
  // and leave drawing to react-three-fiber).
  useFrame(() => {
    const f = flight.current;
    const p = pose.current;
    if (!f || !p) return;
    const k = easeInOutCubic((performance.now() - f.start) / CAMERA_FLY_MS);
    lerpPose(f.from, f.to, k, p);
    if (k >= 1) flight.current = null;
    apply();
  }, -1);

  useEffect(() => {
    const el = gl.domElement;
    // Touch drags turn the view instead of scrolling the page.
    el.style.touchAction = 'none';
    let drag: { id: number; x: number } | null = null;
    const down = (e: PointerEvent): void => {
      if (e.button === 0) drag = { id: e.pointerId, x: e.clientX };
    };
    const move = (e: PointerEvent): void => {
      const p = pose.current;
      if (!drag || e.pointerId !== drag.id || !p) return;
      // The button came up somewhere this window never heard about (outside it, say): the drag is over.
      if ((e.buttons & 1) === 0) {
        drag = null;
        return;
      }
      p.yaw = clampYaw(p.yaw - (e.clientX - drag.x) * YAW_PER_PIXEL);
      drag.x = e.clientX;
      apply();
    };
    const up = (e: PointerEvent): void => {
      if (drag?.id === e.pointerId) drag = null;
    };
    const blur = (): void => {
      drag = null;
    };
    const wheel = (e: WheelEvent): void => {
      const p = pose.current;
      if (!p) return;
      e.preventDefault();
      p.zoom = clampZoom(p.zoom * Math.exp(e.deltaY * ZOOM_PER_WHEEL_UNIT));
      apply();
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', blur);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', blur);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl, apply]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const hook: CameraHook = () => ({ ...pose.current!, flying: flight.current !== null });
    hookWindow.__agentOfficeCamera = hook;
    return () => {
      if (hookWindow.__agentOfficeCamera === hook) delete hookWindow.__agentOfficeCamera;
    };
  }, []);

  return null;
}
