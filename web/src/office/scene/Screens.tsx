/** A glowing status panel on each owned desk's monitor, just in front of the kit desk's dark screen face. */
import { useEffect, useMemo, type JSX } from 'react';
import { PlaneGeometry } from 'three';
import { KIT_SCREEN } from '../art';
import { screenState, SCREEN_COLOURS } from '../look';
import type { AgentVisual } from '../visual';
import type { FloorParts } from './parts';

/** How far in front of the model's own face the panel floats, so the two never fight. */
const FRONT = 0.006;

function Panel({ at, geometry, visual }: {
  at: FloorParts['screens'][number]; geometry: PlaneGeometry; visual: AgentVisual | undefined;
}): JSX.Element {
  const state = visual ? screenState(visual) : 'off';
  const colour = SCREEN_COLOURS[state];
  return (
    <group position={[at.x, KIT_SCREEN.y, at.y]} rotation={[0, at.yaw, 0]}>
      <mesh position={[0, 0, FRONT]} geometry={geometry}>
        <meshStandardMaterial color={colour} emissive={colour} emissiveIntensity={state === 'on' ? 1 : 0.4} toneMapped={false} />
      </mesh>
    </group>
  );
}

export function Screens({ screens, visuals }: {
  screens: FloorParts['screens']; visuals: ReadonlyMap<number, AgentVisual>;
}): JSX.Element {
  const geometry = useMemo(() => new PlaneGeometry(KIT_SCREEN.w, KIT_SCREEN.h), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group>
      {screens.map((s) => <Panel key={s.agentId} at={s} geometry={geometry} visual={visuals.get(s.agentId)} />)}
    </group>
  );
}
