import { Instance, Instances } from '@react-three/drei';
import { memo } from 'react';
import { geometries, materials, toWorld } from './assets';

export interface DeskSpot { agentId: number; position: [number, number] }

/** Where the seated agent (and its chair) sits relative to its desk centre, along the floor plan's z (toward the lobby). */
export const SEAT_OFFSET = -0.65;

const MONITOR_ON = '#bae6fd';
const MONITOR_DIM = '#334155';
const DESK_SCALE: [number, number, number] = [1.4, 0.75, 0.7];
const CHAIR_SCALE: [number, number, number] = [0.5, 0.5, 0.5];
const MONITOR_SCALE: [number, number, number] = [0.55, 0.4, 0.05];
/** The monitor stands to one side of the seated agent so the agent's head does not hide it. */
const MONITOR_X = 0.35;

/** Instanced buffers are sized once, so the capacity is rounded up and used as a key: more desks remount the batch. */
const capacity = (n: number): number => Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));

/** Every desk, chair and monitor in the office, one instanced draw call each (§11.5). */
export const Desks = memo(function Desks({ desks, glowing }: { desks: DeskSpot[]; glowing: ReadonlySet<number> }) {
  const limit = capacity(desks.length);
  return (
    <>
      <Instances key={`desk-${limit}`} limit={limit} geometry={geometries.box} material={materials.desk}>
        {desks.map((d) => <Instance key={d.agentId} position={toWorld(d.position[0], d.position[1], 0.375)} scale={DESK_SCALE} />)}
      </Instances>
      <Instances key={`chair-${limit}`} limit={limit} geometry={geometries.box} material={materials.chair}>
        {desks.map((d) => <Instance key={d.agentId} position={toWorld(d.position[0], d.position[1] + SEAT_OFFSET, 0.25)} scale={CHAIR_SCALE} />)}
      </Instances>
      <Instances key={`monitor-${limit}`} limit={limit} geometry={geometries.box} material={materials.monitor}>
        {desks.map((d) => (
          <Instance
            key={d.agentId}
            position={toWorld(d.position[0] + MONITOR_X, d.position[1] + 0.2, 0.96)}
            scale={MONITOR_SCALE}
            color={glowing.has(d.agentId) ? MONITOR_ON : MONITOR_DIM}
          />
        ))}
      </Instances>
    </>
  );
});
