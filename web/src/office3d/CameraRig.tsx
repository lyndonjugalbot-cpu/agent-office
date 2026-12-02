import { CAMERA_FLY_MS } from '@agent-office/shared';
import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef } from 'react';
import { Vector3 } from 'three';
import { useOffice } from '../state/store';
import { clampYaw, clampZoom, easeInOutCubic, FOV, frameDistance, PITCH } from './camera-math';
import type { OfficeLayout } from './layout';
import { prefersReducedMotion } from './motion';

const YAW_PER_PIXEL = 0.005;
const ZOOM_PER_WHEEL_UNIT = 0.001;

interface Pose { x: number; z: number; dist: number; yaw: number; zoom: number }
interface Flight { fromX: number; fromZ: number; fromDist: number; toX: number; toZ: number; toDist: number; start: number }

/**
 * The camera (§11.3): looks at the floor-plan point (x, z) from `dist × zoom` away at a 45° pitch, turned by `yaw`.
 * The overview frames the whole office; a focused room is framed instead, flying there over CAMERA_FLY_MS (a jump when
 * the owner prefers reduced motion). Dragging turns the view up to ±45°; the wheel (or a trackpad pinch) zooms between
 * 0.6× and 2× the framing distance. Everything happens in refs: no React state changes while the camera moves.
 */
export function CameraRig({ layout }: { layout: OfficeLayout }) {
  const focused = useOffice((s) => s.focusedDivision);
  const focusDivision = useOffice((s) => s.focusDivision);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));

  const room = focused ? layout.rooms.find((r) => r.division === focused) : undefined;
  const rect = room?.rect ?? layout.bounds;
  const goalX = rect.x + rect.width / 2;
  const goalZ = rect.z + rect.depth / 2;
  const goalDist = frameDistance(rect, FOV, aspect);

  const pose = useRef<Pose | null>(null);
  const flight = useRef<Flight | null>(null);
  const lastFocus = useRef<string | null | undefined>(undefined);
  const lookAt = useRef(new Vector3());

  const apply = useCallback(() => {
    const p = pose.current;
    if (!p) return;
    const d = p.dist * p.zoom;
    const flat = d * Math.cos(PITCH);
    camera.position.set(p.x + flat * Math.sin(p.yaw), d * Math.sin(PITCH), -p.z + flat * Math.cos(p.yaw));
    camera.lookAt(lookAt.current.set(p.x, 0, -p.z));
    invalidate();
  }, [camera, invalidate]);

  // A focused room that no longer exists (its last agent was fired) falls back to the overview.
  useEffect(() => {
    if (focused && !room) focusDivision(null);
  }, [focused, room, focusDivision]);

  useEffect(() => {
    const focusChanged = lastFocus.current !== undefined && lastFocus.current !== (room ? focused : null);
    lastFocus.current = room ? focused : null;
    const p = pose.current;
    if (!p) {
      pose.current = { x: goalX, z: goalZ, dist: goalDist, yaw: 0, zoom: 1 };
    } else if (focusChanged && !prefersReducedMotion()) {
      // Fly from where the camera is now (including any zoom) to the new framing at zoom 1.
      flight.current = { fromX: p.x, fromZ: p.z, fromDist: p.dist * p.zoom, toX: goalX, toZ: goalZ, toDist: goalDist, start: performance.now() };
      p.zoom = 1;
    } else {
      // A resize or a change to the floor plan reframes in place; so does a focus change under reduced motion.
      flight.current = null;
      Object.assign(p, { x: goalX, z: goalZ, dist: goalDist }, focusChanged ? { zoom: 1 } : {});
    }
    apply();
  }, [goalX, goalZ, goalDist, focused, room, apply]);

  // Priority -1: the camera moves before the labels are projected for the same frame (negative priorities run first
  // and leave drawing to react-three-fiber).
  useFrame(() => {
    const f = flight.current;
    const p = pose.current;
    if (!f || !p) return;
    const k = easeInOutCubic((performance.now() - f.start) / CAMERA_FLY_MS);
    p.x = f.fromX + (f.toX - f.fromX) * k;
    p.z = f.fromZ + (f.toZ - f.fromZ) * k;
    p.dist = f.fromDist + (f.toDist - f.fromDist) * k;
    if (k >= 1) flight.current = null;
    apply();
  }, -1);

  useEffect(() => {
    const el = gl.domElement;
    let drag: { id: number; x: number } | null = null;
    const down = (e: PointerEvent): void => {
      if (e.button === 0) drag = { id: e.pointerId, x: e.clientX };
    };
    const move = (e: PointerEvent): void => {
      const p = pose.current;
      if (!drag || e.pointerId !== drag.id || !p) return;
      p.yaw = clampYaw(p.yaw - (e.clientX - drag.x) * YAW_PER_PIXEL);
      drag.x = e.clientX;
      apply();
    };
    const up = (e: PointerEvent): void => {
      if (drag?.id === e.pointerId) drag = null;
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
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl, apply]);

  return null;
}
