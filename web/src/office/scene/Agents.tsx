/** One animated character per walker, read from the walkers ref every frame. Suspends while the models load. */
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type JSX } from 'react';
import type { AnimationAction, Group } from 'three';
import { FALLBACK_COLOUR } from '../colour';
import { facingYaw } from '../iso';
import { lookFor, typingBob } from '../look';
import { cloneCharacter, keepRingOnFloor, SEAT_HEIGHT, useOfficeModels, type CharacterRig } from '../models';
import type { AgentVisual } from '../visual';
import type { Walker } from '../wander';

export interface AgentsProps {
  walkersRef: { current: readonly Walker[] };
  looks: ReadonlyMap<number, string>;
  colours: ReadonlyMap<number, string>;
  visuals: ReadonlyMap<number, AgentVisual>;
  reducedRef: { current: boolean };
}

const FADE = 0.15;

interface Entry { rig: CharacterRig; look: string; colour: string; playing: AnimationAction | null }

function clipFor(rig: CharacterRig, w: Walker): AnimationAction {
  if (w.mode === 'walking') return rig.actions.walk;
  if (w.mode === 'staying' && !w.sitting) return rig.actions.idle;
  return rig.actions.sit ?? rig.actions.idle;
}

/** Cross-fades to `next`; under reduced motion it switches at once and poses the first frame. */
function play(e: Entry, next: AnimationAction, reduced: boolean): void {
  if (next === e.playing) return;
  const prev = e.playing;
  e.playing = next;
  next.reset();
  if (reduced || !prev) {
    prev?.stop();
    next.setEffectiveWeight(1).play();
    e.rig.mixer.update(0);
  } else {
    next.play();
    prev.crossFadeTo(next, FADE, false);
  }
}

export function Agents({ walkersRef, looks, colours, visuals, reducedRef }: AgentsProps): JSX.Element {
  const models = useOfficeModels();
  const group = useRef<Group>(null);
  const rigs = useRef(new Map<number, Entry>());

  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    const reduced = reducedRef.current;
    const now = performance.now();
    const seen = new Set<number>();
    for (const w of walkersRef.current) {
      seen.add(w.agentId);
      const look = looks.get(w.agentId) ?? lookFor(w.agentId);
      const colour = colours.get(w.agentId) ?? FALLBACK_COLOUR;
      let e = rigs.current.get(w.agentId);
      if (e && (e.look !== look || e.colour !== colour)) {
        e.rig.dispose();
        e = undefined;
      }
      if (!e) {
        e = { rig: cloneCharacter(models, look, colour), look, colour, playing: null };
        rigs.current.set(w.agentId, e);
        g.add(e.rig.root);
      }
      const { rig } = e;
      play(e, clipFor(rig, w), reduced);
      const seated = (w.mode === 'seated' || w.sitting) && rig.actions.sit !== null;
      const bob = visuals.get(w.agentId)?.status === 'working' ? typingBob(now, reduced) : 0;
      const lift = (seated ? SEAT_HEIGHT : 0) + bob;
      rig.root.position.set(w.drawX, lift, w.drawY);
      rig.root.rotation.y = facingYaw(w.facing);
      keepRingOnFloor(rig, lift);
      if (!reduced) rig.mixer.update(delta);
    }
    for (const [id, e] of rigs.current) {
      if (seen.has(id)) continue;
      e.rig.dispose();
      rigs.current.delete(id);
    }
  });

  useEffect(() => {
    const map = rigs.current;
    return () => {
      for (const e of map.values()) e.rig.dispose();
      map.clear();
    };
  }, []);

  return <group ref={group} />;
}
