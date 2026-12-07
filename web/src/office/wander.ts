import type { Facing } from './iso';
import type { FloorMap } from './layout';
import { findPath } from './path';
import type { Pt } from './tiles';

export interface WanderTiming { waitMinMs: number; waitMaxMs: number; stayMinMs: number; stayMaxMs: number }
export const NORMAL_TIMING: WanderTiming = { waitMinMs: 20000, waitMaxMs: 60000, stayMinMs: 5000, stayMaxMs: 15000 };
/** The dev-only `?wander=fast` hook. */
export const FAST_TIMING: WanderTiming = { waitMinMs: 1000, waitMaxMs: 2000, stayMinMs: 1000, stayMaxMs: 1000 };

export type WalkMode = 'seated' | 'walking' | 'staying';
export interface Walker {
  agentId: number; x: number; y: number; facing: Facing; mode: WalkMode; spotId: string | null;
}
export interface WanderOptions { rng?: () => number; timing?: WanderTiming; reducedMotion?: boolean }

const SPEED = 3 / 1000; // tiles per ms
const MAX_DT = 100;

type Phase = 'seated' | 'out' | 'stay' | 'back' | 'in' | 'leave';

interface Agent extends Walker {
  phase: Phase;
  chair: Pt;
  division: string | null;
  path: Pt[]; // remaining waypoints
  last: Pt; // last tile reached
  timer: number; // clock time of the next wait / stay expiry
}

const chairKey = (m: FloorMap): string => m.desks.map((d) => `${d.agentId}:${d.chair.x},${d.chair.y}`).sort().join('|');

export class Wander {
  private map: FloorMap;
  private rng: () => number;
  private timing: WanderTiming;
  private reduced: boolean;
  private busy: ReadonlySet<number> = new Set();
  private agents = new Map<number, Agent>();
  private reserved = new Map<string, number>(); // spot id -> agent id
  private clock = 0;

  constructor(map: FloorMap, opts: WanderOptions = {}) {
    this.map = map;
    this.rng = opts.rng ?? Math.random;
    this.timing = opts.timing ?? NORMAL_TIMING;
    this.reduced = opts.reducedMotion ?? false;
    for (const [id, chair, division] of this.chairs(map)) this.agents.set(id, this.seatedAgent(id, chair, division));
  }

  setMap(map: FloorMap): void {
    if (chairKey(map) === chairKey(this.map)) { this.map = map; return; }
    const old = this.map;
    this.map = map;
    const present = new Set<number>();
    const oldIds = new Set(old.desks.map((d) => d.agentId));
    for (const [id, chair, division] of this.chairs(map)) {
      present.add(id);
      const prev = this.agents.get(id);
      if (!prev || !oldIds.has(id)) {
        const a = this.seatedAgent(id, chair, division);
        this.agents.set(id, a);
        if (!this.reduced) this.startPath(a, 'in', map.lift, chair);
      } else {
        this.release(id);
        Object.assign(prev, this.seatedAgent(id, chair, division));
      }
    }
    for (const [id, a] of [...this.agents]) {
      if (present.has(id)) continue;
      this.release(id);
      if (a.phase === 'leave') continue; // already on its way out (the new map may differ, the route stands)
      if (this.reduced || !this.startLeave(a)) this.agents.delete(id);
    }
  }

  /** Walkers still on their way out to the lift. */
  leaving(): number {
    let n = 0;
    for (const a of this.agents.values()) if (a.phase === 'leave') n++;
    return n;
  }

  setBusy(busy: ReadonlySet<number>): void {
    this.busy = new Set(busy);
    for (const a of this.agents.values()) {
      if (!this.busy.has(a.agentId) || (a.phase !== 'out' && a.phase !== 'stay')) continue;
      this.release(a.agentId);
      this.returnToChair(a, a.last);
    }
  }

  setReducedMotion(on: boolean): void {
    if (on === this.reduced) return;
    this.reduced = on;
    for (const [id, a] of [...this.agents]) {
      this.release(id);
      if (a.phase === 'leave') { if (on) this.agents.delete(id); continue; }
      Object.assign(a, this.seatedAgent(id, a.chair, a.division));
    }
  }

  step(dtMs: number): void {
    if (!Number.isFinite(dtMs)) return;
    const dt = Math.min(Math.max(dtMs, 0), MAX_DT);
    this.clock += dt;
    for (const a of [...this.agents.values()]) {
      if (this.reduced) continue;
      if (a.phase === 'seated') this.tryWander(a);
      else if (a.phase === 'stay') {
        if (this.clock >= a.timer) { this.release(a.agentId); this.returnToChair(a, a.last); }
      } else this.walk(a, dt);
    }
  }

  walkers(): readonly Walker[] {
    return [...this.agents.values()]
      .map((a): Walker => ({ agentId: a.agentId, x: a.x, y: a.y, facing: a.facing, mode: a.mode, spotId: a.spotId }))
      .sort((p, q) => p.y - q.y || p.agentId - q.agentId);
  }

  private chairs(map: FloorMap): Array<[number, Pt, string | null]> {
    return map.desks.map((d): [number, Pt, string | null] => [d.agentId, d.chair, map.division]);
  }

  private rand(min: number, max: number): number { return min + this.rng() * (max - min); }

  private seatedAgent(agentId: number, chair: Pt, division: string | null): Agent {
    return {
      agentId, x: chair.x, y: chair.y, facing: 'up', mode: 'seated', spotId: null,
      phase: 'seated', chair, division, path: [], last: chair,
      timer: this.clock + this.rand(this.timing.waitMinMs, this.timing.waitMaxMs),
    };
  }

  private release(agentId: number): void {
    for (const [spot, id] of this.reserved) if (id === agentId) this.reserved.delete(spot);
  }

  private sit(a: Agent): void {
    a.x = a.chair.x; a.y = a.chair.y; a.mode = 'seated'; a.phase = 'seated'; a.spotId = null; a.path = []; a.last = a.chair;
    a.facing = 'up';
    a.timer = this.clock + this.rand(this.timing.waitMinMs, this.timing.waitMaxMs);
  }

  /** Begin walking `from` -> `to`; the agent stands at `from` first. Returns false when there is no route. */
  private startPath(a: Agent, phase: Phase, from: Pt, to: Pt): boolean {
    const p = findPath(this.map, from, to);
    if (!p) return false;
    a.x = from.x; a.y = from.y; a.last = from;
    a.path = p.slice(1); a.phase = phase; a.mode = 'walking';
    return true;
  }

  /** Send an agent who left the floor from its last tile to the lift. Returns false when there is no route. */
  private startLeave(a: Agent): boolean {
    const from = { x: Math.round(a.last.x), y: Math.round(a.last.y) };
    const p = findPath(this.map, from, this.map.lift);
    if (!p) return false;
    a.path = [{ x: a.x, y: a.y }, ...p.slice(1)];
    a.phase = 'leave'; a.mode = 'walking'; a.spotId = null;
    return true;
  }

  /** Walk back to the chair from the last tile reached (the agent first returns to that tile). */
  private returnToChair(a: Agent, via: Pt): void {
    a.spotId = null;
    const p = findPath(this.map, via, a.chair);
    if (!p) { this.sit(a); return; }
    a.path = p;
    a.phase = 'back'; a.mode = 'walking';
  }

  private tryWander(a: Agent): void {
    if (this.clock < a.timer) return;
    const retry = (): void => { a.timer = this.clock + this.rand(this.timing.waitMinMs, this.timing.waitMaxMs); };
    if (this.busy.has(a.agentId)) return retry();
    const idle = [...this.agents.values()].filter((o) => o.phase !== 'leave' && !this.busy.has(o.agentId));
    const away = idle.filter((o) => o.mode !== 'seated').length;
    if (away >= Math.ceil(idle.length / 3)) return retry();
    const candidates = this.map.spots.filter((s) =>
      !this.reserved.has(s.id) && (s.division === null || (s.division === a.division && s.besideAgentId !== a.agentId)));
    if (candidates.length === 0) return retry();
    const spot = candidates[Math.floor(this.rng() * candidates.length)];
    if (!this.startPath(a, 'out', a.chair, spot.at)) return retry();
    this.reserved.set(spot.id, a.agentId);
    a.spotId = spot.id;
  }

  private walk(a: Agent, dt: number): void {
    let left = SPEED * dt;
    while (left > 0 && a.path.length > 0) {
      const t = a.path[0];
      const dx = t.x - a.x;
      const dy = t.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dx !== 0) a.facing = dx > 0 ? 'right' : 'left';
      else if (dy !== 0) a.facing = dy < 0 ? 'up' : 'down';
      if (dist <= left) {
        a.x = t.x; a.y = t.y; a.last = t; left -= dist; a.path.shift();
      } else {
        a.x += (dx / dist) * left; a.y += (dy / dist) * left; left = 0;
      }
    }
    if (a.path.length > 0) return;
    if (a.phase === 'leave') { this.agents.delete(a.agentId); return; }
    if (a.phase === 'out') {
      a.phase = 'stay'; a.mode = 'staying';
      a.timer = this.clock + this.rand(this.timing.stayMinMs, this.timing.stayMaxMs);
    } else this.sit(a);
  }
}
