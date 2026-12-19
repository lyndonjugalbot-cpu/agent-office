/**
 * The department floor plans, one per division that has a board (spec 2026-12-14 floors redesign 2). A division
 * without one keeps the shared plan.
 */
import { coveredTiles, DEPARTMENT_PLAN, type FloorPlan } from '../floorPlan';
import { FLOOR_D, FLOOR_W, type Pt } from '../tiles';
import { ACADEMIC_PLAN } from './academic';
import { DESIGN_PLAN } from './design';
import { ENGINEERING_PLAN } from './engineering';
import { FINANCE_PLAN } from './finance';
import { GAME_DEVELOPMENT_PLAN } from './game-development';
import { HEALTHCARE_PLAN } from './healthcare';
import { MARKETING_PLAN } from './marketing';
import { PAID_MEDIA_PLAN } from './paid-media';
import { SUPPORT_PLAN } from './support';

export const PLANS: Readonly<Record<string, FloorPlan>> = {
  academic: ACADEMIC_PLAN,
  design: DESIGN_PLAN,
  engineering: ENGINEERING_PLAN,
  finance: FINANCE_PLAN,
  'game-development': GAME_DEVELOPMENT_PLAN,
  healthcare: HEALTHCARE_PLAN,
  marketing: MARKETING_PLAN,
  'paid-media': PAID_MEDIA_PLAN,
  support: SUPPORT_PLAN,
};

/** The plan a department floor of `division` uses. */
export function planFor(division: string | null): FloorPlan {
  return (division !== null && PLANS[division]) || DEPARTMENT_PLAN;
}

/** The tile just inside the lift door, where every walk on a floor can start. */
const LIFT_IN: Pt = { x: 17, y: 1 };
const inside = (p: Pt): boolean => p.x >= 1 && p.x <= FLOOR_W - 2 && p.y >= 1 && p.y <= FLOOR_D - 2;
const key = (p: Pt): string => `${p.x},${p.y}`;

/**
 * What is wrong with a plan, as one line per problem (empty when it is sound): twelve stations numbered 1 to 12;
 * every chair and wander spot walkable and reachable from the lift; no two blocking pieces on one tile and none on a
 * desk or chair; nothing outside the inner floor; no wall piece on a near (south or east) wall.
 */
export function checkPlan(plan: FloorPlan): string[] {
  const problems: string[] = [];
  const numbers = plan.stations.map((s) => s.number).sort((a, b) => a - b);
  if (numbers.join() !== Array.from({ length: 12 }, (_, i) => i + 1).join()) {
    problems.push(`stations are numbered ${numbers.join(', ')}, not 1 to 12`);
  }

  // What stands on each tile.
  const blocked = new Map<string, string>();
  const occupy = (p: Pt, what: string, walkable: boolean): void => {
    if (!inside(p)) { problems.push(`${what} stands outside the floor at ${key(p)}`); return; }
    const k = key(p);
    const there = blocked.get(k);
    if (there) problems.push(`${what} and ${there} share tile ${k}`);
    else if (!walkable) blocked.set(k, what);
  };
  const walkableChair = new Map<string, string>();
  for (const s of plan.stations) {
    for (const t of coveredTiles(s.deskArea)) occupy(t, `station ${s.number}'s desk`, false);
  }
  for (const p of plan.pieces) {
    if (!p.blocks) continue;
    for (const t of coveredTiles(p.area)) {
      if (p.blocks === 'chair') {
        if (!inside(t)) problems.push(`${p.kind} stands outside the floor at ${key(t)}`);
        else if (blocked.has(key(t))) problems.push(`${p.kind} and ${blocked.get(key(t))} share tile ${key(t)}`);
        else walkableChair.set(key(t), p.kind);
      } else occupy(t, p.kind, false);
    }
  }
  for (const l of plan.lights) if (l.kind === 'floor-lamp') occupy({ x: Math.floor(l.x), y: Math.floor(l.y) }, 'a floor lamp', false);
  for (const s of plan.stations) {
    const k = key(s.chair);
    if (!inside(s.chair)) problems.push(`station ${s.number}'s chair is outside the floor at ${k}`);
    else if (blocked.has(k)) problems.push(`station ${s.number}'s chair is on ${blocked.get(k)} at ${k}`);
    else if (walkableChair.has(k)) problems.push(`station ${s.number}'s chair is on ${walkableChair.get(k)} at ${k}`);
  }

  // Reachability from the lift, through every tile nothing blocks.
  const seen = new Set<string>([key(LIFT_IN)]);
  const queue: Pt[] = [LIFT_IN];
  while (queue.length > 0) {
    const p = queue.shift()!;
    for (const d of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]) {
      const q = { x: p.x + d.x, y: p.y + d.y };
      if (!inside(q) || seen.has(key(q)) || blocked.has(key(q))) continue;
      seen.add(key(q));
      queue.push(q);
    }
  }
  for (const s of plan.stations) {
    if (inside(s.chair) && !blocked.has(key(s.chair)) && !seen.has(key(s.chair))) problems.push(`station ${s.number}'s chair can't be reached from the lift`);
  }
  for (const s of plan.spots) {
    if (!inside(s.at)) problems.push(`spot ${s.id} is outside the floor at ${key(s.at)}`);
    else if (blocked.has(key(s.at))) problems.push(`spot ${s.id} is on ${blocked.get(key(s.at))} at ${key(s.at)}`);
    else if (!seen.has(key(s.at))) problems.push(`spot ${s.id} can't be reached from the lift`);
  }

  for (const w of plan.wall) if (w.side === 'south' || w.side === 'east') problems.push(`${w.kind} hangs on the near ${w.side} wall`);
  return problems;
}
