/** A dusk hemisphere light and the moon, whose shadow camera covers a box `width` x `height` x `depth` from the origin. */
import { useLayoutEffect, useMemo, useRef, type JSX } from 'react';
import { Object3D, type DirectionalLight } from 'three';

/** Moonlight from high on the front-left: the tall back and left walls throw short shadows, mostly outside the floor. */
export const SUN_DIR: readonly [number, number, number] = [-0.35, 1, 0.25];
const SHADOW_MAP = 2048;

/** The dusk, by view: the floor's light is about 82% of the old 1.2 ambient + 2.0 sun, the building's a little less. */
const DUSK = {
  building: { sky: '#6f6fb8', ground: '#ff9e6b', fill: 0.9, moon: '#c7d2fe', moonIntensity: 1.2 },
  floor: { sky: '#c9c6ff', ground: '#ffc89a', fill: 1.1, moon: '#e0e4ff', moonIntensity: 1.5 },
} as const;

export function Lights({ width, depth, height, mode }: {
  width: number; depth: number; height: number; mode: 'building' | 'floor';
}): JSX.Element {
  const dusk = DUSK[mode];
  const cx = width / 2, cy = height / 2, cz = depth / 2;
  // The box's bounding sphere, with a margin.
  const r = Math.hypot(width, depth, height) / 2 + 2;
  const target = useMemo(() => new Object3D(), []);
  const len = Math.hypot(...SUN_DIR);
  const dist = r + 10;
  const pos: [number, number, number] =
    [cx + SUN_DIR[0] / len * dist, cy + SUN_DIR[1] / len * dist, cz + SUN_DIR[2] / len * dist];
  useLayoutEffect(() => { target.position.set(cx, cy, cz); target.updateMatrixWorld(); }, [target, cx, cy, cz]);
  // three only builds the shadow camera's projection once; R3F doesn't refresh it when the frustum props change.
  const light = useRef<DirectionalLight>(null);
  useLayoutEffect(() => { light.current?.shadow.camera.updateProjectionMatrix(); }, [r, dist]);
  return (
    <>
      <hemisphereLight args={[dusk.sky, dusk.ground, dusk.fill]} />
      <primitive object={target} />
      <directionalLight ref={light} position={pos} target={target} color={dusk.moon} intensity={dusk.moonIntensity} castShadow
        shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]} shadow-bias={-0.0005} shadow-normalBias={0.02}
        shadow-camera-left={-r} shadow-camera-right={r} shadow-camera-top={r} shadow-camera-bottom={-r}
        shadow-camera-near={0.5} shadow-camera-far={dist + r + 5} />
    </>
  );
}
