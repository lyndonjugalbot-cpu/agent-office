import { walkable, type OfficeMap } from './layout';
import type { Pt } from './tiles';

/** Neighbour order for tie-breaking: up, right, down, left. */
const STEPS: readonly Pt[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];

interface Entry { f: number; seq: number; p: Pt }

/** Minimal binary min-heap ordered by f, then insertion order, so results are deterministic. */
class OpenSet {
  private heap: Entry[] = [];
  private seq = 0;

  get size(): number { return this.heap.length; }

  push(f: number, p: Pt): void {
    this.heap.push({ f, seq: this.seq++, p });
    let i = this.heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!before(this.heap[i], this.heap[parent])) break;
      [this.heap[i], this.heap[parent]] = [this.heap[parent], this.heap[i]];
      i = parent;
    }
  }

  pop(): Entry {
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.heap.length && before(this.heap[l], this.heap[m])) m = l;
        if (r < this.heap.length && before(this.heap[r], this.heap[m])) m = r;
        if (m === i) break;
        [this.heap[i], this.heap[m]] = [this.heap[m], this.heap[i]];
        i = m;
      }
    }
    return top;
  }
}

const before = (a: Entry, b: Entry): boolean => a.f < b.f || (a.f === b.f && a.seq < b.seq);

/**
 * Shortest walking path from `from` to `to` over 4-neighbour walkable tiles (A*, Manhattan heuristic).
 * The result includes both ends; `[from]` when they are the same tile; `null` when either end is not walkable or no
 * route exists.
 */
export function findPath(map: OfficeMap, from: Pt, to: Pt): Pt[] | null {
  if (!walkable(map, from) || !walkable(map, to)) return null;
  const key = (p: Pt): number => p.y * map.width + p.x;
  if (key(from) === key(to)) return [from];

  const h = (p: Pt): number => Math.abs(p.x - to.x) + Math.abs(p.y - to.y);
  const g = new Map<number, number>([[key(from), 0]]);
  const parent = new Map<number, Pt>();
  const closed = new Set<number>();
  const open = new OpenSet();
  open.push(h(from), from);

  while (open.size > 0) {
    const { p: cur } = open.pop();
    const k = key(cur);
    if (closed.has(k)) continue;
    if (k === key(to)) return reconstruct(parent, from, to, key);
    closed.add(k);
    const curG = g.get(k)!;
    for (const s of STEPS) {
      const n: Pt = { x: cur.x + s.x, y: cur.y + s.y };
      const nk = key(n);
      if (closed.has(nk) || !walkable(map, n)) continue;
      const ng = curG + 1;
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        parent.set(nk, cur);
        open.push(ng + h(n), n);
      }
    }
  }
  return null;
}

function reconstruct(parent: Map<number, Pt>, from: Pt, to: Pt, key: (p: Pt) => number): Pt[] {
  const path: Pt[] = [to];
  let cur = to;
  while (key(cur) !== key(from)) {
    cur = parent.get(key(cur))!;
    path.push(cur);
  }
  return path.reverse();
}
