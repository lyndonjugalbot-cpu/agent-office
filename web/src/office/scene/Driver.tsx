/**
 * The office view's plumbing around the scene: the per-frame driver, the error boundary, the readiness signal and
 * the WebGL check.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { Component, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react';
import type { OrthographicCamera } from 'three';
import type { Cam } from '../camera';
import { cameraDir } from '../iso';

const MAX_DT = 100;
/** How far the camera stands back from its target, in tiles: well outside the office, well inside the far plane. */
const CAMERA_DISTANCE = 200;

let webgl: boolean | undefined;
/** Whether this browser can make a WebGL context. Checked once; the test context is released straight away. */
export function webglAvailable(): boolean {
  if (webgl === undefined) {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') ?? c.getContext('webgl');
      webgl = gl !== null;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

/**
 * The office's per-frame work, outside any Suspense so the labels and the wander engine run while the models load.
 * `step` gets the frame's time in ms (capped at 100) and returns the camera to show; the three.js camera follows it.
 */
export function Driver({ step }: { step: { current: (dt: number, ts: number) => Cam } }): null {
  const camera = useThree((s) => s.camera) as OrthographicCamera;
  const size = useThree((s) => s.size);
  const shown = useRef({ width: NaN, height: NaN, zoom: NaN });
  useFrame((_, delta) => {
    const dt = Math.min(Math.max(delta * 1000, 0), MAX_DT);
    const cam = step.current(Number.isFinite(dt) ? dt : 0, performance.now());
    if (!camera.isOrthographicCamera) return;
    const s = shown.current;
    if (s.width !== size.width || s.height !== size.height || s.zoom !== cam.zoom) {
      camera.left = -size.width / 2;
      camera.right = size.width / 2;
      camera.top = size.height / 2;
      camera.bottom = -size.height / 2;
      camera.zoom = cam.zoom;
      camera.updateProjectionMatrix();
      shown.current = { width: size.width, height: size.height, zoom: cam.zoom };
    }
    const dir = cameraDir(cam.turn);
    camera.position.set(cam.cx + dir[0] * CAMERA_DISTANCE, dir[1] * CAMERA_DISTANCE, cam.cy + dir[2] * CAMERA_DISTANCE);
    camera.lookAt(cam.cx, 0, cam.cy);
  }, -1); // before the scene's own frame work (Agents reads the walkers this sets); a negative priority keeps auto-render
  return null;
}

/** Mounted inside the scene's Suspense: its effect runs once every model there has loaded. */
export function Ready({ onReady }: { onReady: () => void }): null {
  useEffect(() => onReady(), [onReady]);
  return null;
}

/** Catches a scene that fails (a model that won't load, a WebGL context that can't be made) and reports it. */
export class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.warn('The office scene failed:', error, info.componentStack);
    this.props.onError();
  }
  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
