import type { HiredAgent } from '@agent-office/shared';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { memo, useEffect, useRef } from 'react';
import type { Mesh } from 'three';
import type { AgentStatus } from '../panels/status';
import { useOffice } from '../state/store';
import { geometries, tint, toWorld } from './assets';
import { SEAT_OFFSET } from './Desks';
import { LabelAnchor, type LabelRegistry } from './Labels';
import { prefersReducedMotion } from '../office/motion';
import { CLICK_SLOP } from './Room';
import { StatusMarker } from './StatusMarker';

const BODY_Y = 0.75;
const HEAD_Y = 1.32;
const TAG_Y = 1.6;

/** Where the agent sits: in front of its desk (toward the lobby). */
const seat = (desk: [number, number]): [number, number] => [desk[0], desk[1] + SEAT_OFFSET];

/**
 * A seated agent: a capsule body and a sphere head in the agent's colour. It types (a subtle bob and sway) while
 * working. Clicking it opens the agent's panel.
 */
export const AgentFigure = memo(function AgentFigure({ agent, desk, working }: { agent: HiredAgent; desk: [number, number]; working: boolean }) {
  const selectAgent = useOffice((s) => s.selectAgent);
  const body = useRef<Mesh>(null);
  const head = useRef<Mesh>(null);
  const typing = working && !prefersReducedMotion();
  const material = tint(agent.color);
  const [x, z] = seat(desk);

  // Typing keeps requesting frames only while it runs; the rest of the office is drawn on demand.
  useFrame((state) => {
    if (!typing || !body.current || !head.current) return;
    const t = state.clock.elapsedTime;
    head.current.position.y = HEAD_Y + Math.sin(t * 14) * 0.015;
    body.current.rotation.z = Math.sin(t * 7) * 0.035;
    state.invalidate();
  });
  useEffect(() => {
    if (typing) return;
    head.current?.position.setY(HEAD_Y);
    body.current?.rotation.set(0, 0, 0);
  }, [typing]);

  const onClick = (e: ThreeEvent<MouseEvent>): void => {
    if (e.delta > CLICK_SLOP) return;
    e.stopPropagation();
    selectAgent(agent.id);
  };

  return (
    <group position={toWorld(x, z)} onClick={onClick}>
      <mesh ref={body} geometry={geometries.body} material={material} position={[0, BODY_Y, 0]} />
      <mesh ref={head} geometry={geometries.head} material={material} position={[0, HEAD_Y, 0]} />
    </group>
  );
});

interface TagProps {
  agent: HiredAgent;
  desk: [number, number];
  status: AgentStatus;
  action: string | null;
  alert: boolean;
  tick: boolean;
  registry: LabelRegistry;
}

/**
 * Above the agent: its emoji and nickname (clicking opens its panel), its status marker and, when given an `action`,
 * a speech bubble with it (the office passes one only in the focused room).
 */
export const AgentTag = memo(function AgentTag({ agent, desk, status, action, alert, tick, registry }: TagProps) {
  const selectAgent = useOffice((s) => s.selectAgent);
  const [x, z] = seat(desk);
  return (
    <LabelAnchor registry={registry} id={`agent:${agent.id}`} at={toWorld(x, z, TAG_Y)}>
      <div className="flex flex-col items-center gap-0.5">
        {action && (
          <p data-testid={`agent-bubble-${agent.id}`} className="max-w-40 truncate rounded-lg bg-white/90 px-1.5 py-0.5 text-[10px] text-slate-900">
            {action}
          </p>
        )}
        <StatusMarker agentId={agent.id} status={status} alert={alert} tick={tick} />
        <button
          data-testid={`agent-tag-${agent.id}`}
          data-status={status}
          onClick={() => selectAgent(agent.id)}
          className="pointer-events-auto max-w-28 truncate whitespace-nowrap rounded bg-slate-900/80 px-1.5 text-[11px] text-white hover:bg-slate-700"
        >
          {agent.emoji} {agent.nickname}
        </button>
      </div>
    </LabelAnchor>
  );
});
