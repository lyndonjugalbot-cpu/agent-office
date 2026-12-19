// Staging for moving between the building and a floor, and the queue for quarter turns.
import { ease } from './camera';
import { WALL_HIGH, WALL_LOW } from './iso';
import { STOREY_H, storeyBase } from './tower';

export const MOVE_MS = 600, CHANGE_SHIFT = 1.5;

export type Move =
  | { kind: 'enter'; storey: number; start: number }
  | { kind: 'leave'; storey: number; start: number }
  | { kind: 'change'; dir: 1 | -1; start: number };

export interface Staging {
  drop: number;      // tower group y offset (<= 0); the target storey's floor ends at height 0
  lift: number;      // extra rise of the storeys above the target
  others: number;    // opacity of every storey block except the target
  target: number;    // opacity of the target storey's closed block
  contents: number;  // opacity of the floor's furniture and agents
  nearWall: number;  // height of the floor's two near walls
  shift: number;     // y offset of the floor interior (change floor)
  swapped: boolean;  // change: past the midpoint, so the new floor shows
  tower: boolean;    // draw the tower
  floor: boolean;    // draw the floor interior
  done: boolean;
}

const REST: Staging = {
  drop: 0, lift: 0, others: 0, target: 0, contents: 0, nearWall: WALL_LOW,
  shift: 0, swapped: false, tower: false, floor: false, done: true,
};

export function stagingAt(move: Move | null, inFloor: boolean, now: number): Staging {
  if (!move) {
    return inFloor
      ? { ...REST, floor: true, contents: 1 }
      : { ...REST, tower: true, others: 1, target: 1 };
  }
  const t = Math.min(1, Math.max(0, (now - move.start) / MOVE_MS));
  const done = t >= 1;
  if (move.kind === 'change') {
    const h1 = ease(Math.min(1, 2 * t));
    const h2 = ease(Math.max(0, 2 * t - 1));
    const first = t < 0.5;
    return {
      ...REST,
      contents: first ? 1 - h1 : h2,
      shift: first ? -move.dir * CHANGE_SHIFT * h1 : move.dir * CHANGE_SHIFT * (1 - h2),
      swapped: !first,
      floor: true,
      done,
    };
  }
  const e = move.kind === 'enter' ? ease(t) : 1 - ease(t);
  return {
    drop: -storeyBase(move.storey) * e,
    lift: 2 * STOREY_H * e,
    others: 1 - e,
    target: 1 - e,
    contents: e,
    nearWall: WALL_HIGH + (WALL_LOW - WALL_HIGH) * e,
    shift: 0,
    swapped: false,
    tower: true,
    floor: true,
    done,
  };
}

export interface TurnQueue { running: boolean; queued: 1 | -1 | null }

export function pressTurn(q: TurnQueue, dir: 1 | -1): { q: TurnQueue; start: 1 | -1 | null } {
  if (!q.running) return { q: { running: true, queued: null }, start: dir };
  if (q.queued === null) return { q: { running: true, queued: dir }, start: null };
  return { q, start: null };
}

export function landTurn(q: TurnQueue): { q: TurnQueue; start: 1 | -1 | null } {
  if (q.queued !== null) return { q: { running: true, queued: null }, start: q.queued };
  return { q: { running: false, queued: null }, start: null };
}
