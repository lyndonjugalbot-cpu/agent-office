import type { OfficeMap } from './layout';
import { findPath } from './path';
import type { Pt } from './tiles';

export interface WanderTiming { waitMinMs: number; waitMaxMs: number; stayMinMs: number; stayMaxMs: number }
export const NORMAL_TIMING: WanderTiming = { waitMinMs: 20000, waitMaxMs: 60000, stayMinMs: 5000, stayMaxMs: 15000 };
/** The dev-only `?wander=fast` hook. */
export const FAST_TIMING: WanderTiming = { waitMinMs: 1000, waitMaxMs: 2000, stayMinMs: 1000, stayMaxMs: 1000 };

export type WalkMode = 'seated' | 'walking' | 'staying';
export interface Walker {
  agentId: number; x: number; y: number; facing: 'left' | 'right'; frame: 0 | 1; mode: WalkMode; spotId: string | null;
}
export interface WanderOptions { rng?: () => number; timing?: WanderTiming; reducedMotion?: boolean }

const SPEED = 3 / 1000; // tiles per ms
const FRAME_MS = 150;
const MAX_DT = 100;

type Phase = 'seated' | 'out' | 'stay' | 'back' | 'in';

interface Agent extends Walker {
  phase: Phase;
  chair: Pt;
  division: string | null;
  path: Pt[]; // remaining waypoints
  last: Pt; // last tile reached
  timer: number; // clock time of the next wait / stay expiry
  frameAcc: number;
}

const chairKey = (m: OfficeMap): string =>
  m.rooms.flatMap((r) => r.desks.map((d) => `${d.agentId}:${d.chair.x},${d.chair.y}`)).sort().join('|');

export class Wander {
  private map: OfficeMap;
  private rng: () => number;
  private timing: WanderTiming;
  private reduced: boolean;
  private busy: ReadonlySet<number> = new Set();
  private agents = new Map<number, Agent>();
  private reserved = new Map<string, number>(); // spot id -> agent id
  private clock = 0;

  constructor(map: OfficeMap, opts: WanderOptions = {}) {
    this.map = map;
    this.rng = opts.rng ?? Math.random;
    this.timing = opts.timing ?? NORMAL_TIMING;
    this.reduced = opts.reducedMotion ?? false;
    for (const [id, chair, division] of this.chairs(map)) this.agents.set(id, this.seatedAgent(id, chair, division));
  }

  setMap(map: OfficeMap): void {
    if (chairKey(map) === chairKey(this.map)) { this.map = map; return; }
    const old = this.map;
    this.map = map;
    const present = new Set<number>();
    const oldIds = new Set(old.rooms.flatMap((r) => r.desks.map((d) => d.agentId)));
    for (const [id, chair, division] of this.chairs(map)) {
      present.add(id);
      const prev = this.agents.get(id);
      if (!prev || !oldIds.has(id)) {
        const a = this.seatedAgent(id, chair, division);
        this.agents.set(id, a);
        if (!this.reduced) this.startPath(a, 'in', map.entrance, chair);
      } else {
        this.release(id);
        Object.assign(prev, this.seatedAgent(id, chair, division));
      }
    }
    for (const id of [...this.agents.keys()]) {
      if (!present.has(id)) { this.release(id); this.agents.delete(id); }
    }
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
    for (const a of this.agents.values()) {
      this.release(a.agentId);
      Object.assign(a, this.seatedAgent(a.agentId, a.chair, a.division));
    }
  }

  step(dtMs: number): void {
    if (!Number.isFinite(dtMs)) return;
    const dt = Math.min(Math.max(dtMs, 0), MAX_DT);
    this.clock += dt;
    for (const a of this.agents.values()) {
      if (this.reduced) continue;
      if (a.phase === 'seated') this.tryWander(a);
      else if (a.phase === 'stay') {
        if (this.clock >= a.timer) { this.release(a.agentId); this.returnToChair(a, a.last); }
      } else this.walk(a, dt);
    }
  }

  walkers(): readonly Walker[] {
    return [...this.agents.values()]
      .map((a): Walker => ({ agentId: a.agentId, x: a.x, y: a.y, facing: a.facing, frame: a.frame, mode: a.mode, spotId: a.spotId }))
      .sort((p, q) => p.y - q.y || p.agentId - q.agentId);
  }

  private chairs(map: OfficeMap): Array<[number, Pt, string]> {
    return map.rooms.flatMap((r) => r.desks.map((d): [number, Pt, string] => [d.agentId, d.chair, r.division]));
  }

  private rand(min: number, max: number): number { return min + this.rng() * (max - min); }

  private seatedAgent(agentId: number, chair: Pt, division: string | null): Agent {
    return {
      agentId, x: chair.x, y: chair.y, facing: 'right', frame: 0, mode: 'seated', spotId: null,
      phase: 'seated', chair, division, path: [], last: chair, frameAcc: 0,
      timer: this.clock + this.rand(this.timing.waitMinMs, this.timing.waitMaxMs),
    };
  }

  private release(agentId: number): void {
    for (const [spot, id] of this.reserved) if (id === agentId) this.reserved.delete(spot);
  }

  private sit(a: Agent): void {
    a.x = a.chair.x; a.y = a.chair.y; a.mode = 'seated'; a.phase = 'seated'; a.spotId = null; a.path = []; a.last = a.chair;
    a.frame = 0; a.frameAcc = 0;
    a.timer = this.clock + this.rand(this.timing.waitMinMs, this.timing.waitMaxMs);
  }

  /** Begin walking `from` -> `to`; the agent stands at `from` first. Returns false when there is no route. */
  private startPath(a: Agent, phase: Phase, from: Pt, to: Pt): boolean {
    const p = findPath(this.map, from, to);
    if (!p) return false;
    a.x = from.x; a.y = from.y; a.last = from;
    a.path = p.slice(1); a.phase = phase; a.mode = 'walking'; a.frame = 0; a.frameAcc = 0;
    return true;
  }

  /** Walk back to the chair from the last tile reached (the agent first returns to that tile). */
  private returnToChair(a: Agent, via: Pt): void {
    a.spotId = null;
    const p = findPath(this.map, via, a.chair);
    if (!p) { this.sit(a); return; }
    a.path = p;
    a.phase = 'back'; a.mode = 'walking'; a.frame = 0; a.frameAcc = 0;
  }

  private tryWander(a: Agent): void {
    if (this.clock < a.timer) return;
    const retry = (): void => { a.timer = this.clock + this.rand(this.timing.waitMinMs, this.timing.waitMaxMs); };
    if (this.busy.has(a.agentId)) return retry();
    const idle = [...this.agents.values()].filter((o) => !this.busy.has(o.agentId));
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
      if (dist <= left) {
        a.x = t.x; a.y = t.y; a.last = t; left -= dist; a.path.shift();
      } else {
        a.x += (dx / dist) * left; a.y += (dy / dist) * left; left = 0;
      }
    }
    if (a.path.length > 0) {
      a.frameAcc += dt;
      while (a.frameAcc >= FRAME_MS) { a.frameAcc -= FRAME_MS; a.frame = a.frame === 0 ? 1 : 0; }
      return;
    }
    a.frame = 0; a.frameAcc = 0;
    if (a.phase === 'out') {
      a.phase = 'stay'; a.mode = 'staying';
      a.timer = this.clock + this.rand(this.timing.stayMinMs, this.timing.stayMaxMs);
    } else this.sit(a);
  }
}
