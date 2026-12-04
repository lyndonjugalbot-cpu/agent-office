import { CHARACTERS } from './art';
import type { AgentVisual } from './visual';

/** FNV-1a 32-bit of `agent:${agentId}`. */
export function hashId(agentId: number): number {
  let h = 0x811c9dc5;
  const s = `agent:${agentId}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A stable character model per agent. */
export function lookFor(agentId: number, characters: readonly string[] = CHARACTERS): string {
  return characters[hashId(agentId) % characters.length];
}

export type ScreenState = 'off' | 'on' | 'waiting' | 'alert';

/** What the agent's desk screen shows. */
export function screenState(v: AgentVisual): ScreenState {
  if (v.alert) return 'alert';
  if (v.status === 'waiting_for_you') return 'waiting';
  return v.status === 'working' ? 'on' : 'off';
}

export const SCREEN_COLOURS: Record<ScreenState, string> = {
  off: '#2b2f36', on: '#dbeafe', waiting: '#f59e0b', alert: '#ef4444',
};

/** How far a working agent's body lifts, in tiles, on the 250 ms typing beat. */
export function typingBob(now: number, reduced: boolean): number {
  return reduced ? 0 : (Math.floor(now / 250) % 2) * 0.03;
}
