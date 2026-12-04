/** A glowing status panel on each desk screen, in front of the model's own panel. Suspends while the models load. */
import { useEffect, useMemo, type JSX } from 'react';
import { PlaneGeometry, type Vector3 } from 'three';
import { screenState, SCREEN_COLOURS } from '../look';
import { screenPanel, useOfficeModels } from '../models';
import type { AgentVisual } from '../visual';
import type { BuildingParts } from './parts';

function Panel({ at, offset, geometry, visual }: {
  at: BuildingParts['screens'][number]; offset: Vector3; geometry: PlaneGeometry; visual: AgentVisual | undefined;
}): JSX.Element {
  const state = visual ? screenState(visual) : 'off';
  const colour = SCREEN_COLOURS[state];
  return (
    <group position={[at.x, 0, at.y]} rotation={[0, at.yaw, 0]}>
      <mesh position={offset} geometry={geometry}>
        <meshStandardMaterial color={colour} emissive={colour} emissiveIntensity={state === 'on' ? 1 : 0.4} />
      </mesh>
    </group>
  );
}

export function Screens({ screens, visuals }: {
  screens: BuildingParts['screens']; visuals: ReadonlyMap<number, AgentVisual>;
}): JSX.Element {
  const models = useOfficeModels();
  const { screen, desk } = models.furniture;
  // `models` is a new object each render; the panel depends only on these two (cached) models.
  const panel = useMemo(() => screenPanel(models), [screen, desk]);
  const geometry = useMemo(() => new PlaneGeometry(panel.w, panel.h), [panel]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group>
      {screens.map((s) => (
        <Panel key={s.agentId} at={s} offset={panel.offset} geometry={geometry} visual={visuals.get(s.agentId)} />
      ))}
    </group>
  );
}
