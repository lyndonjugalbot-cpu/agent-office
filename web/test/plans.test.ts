import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { DEPARTMENT_PLAN, type FloorPlan } from '../src/office/floorPlan';
import { layoutBuilding } from '../src/office/layout';
import { checkPlan, planFor, PLANS } from '../src/office/plans';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept = (division: string, ids: number[]): Department => ({ division, label: division, color: '#123456', order: 0, agentIds: ids });

describe('planFor', () => {
  it('a division without a board, or none, takes the shared plan', () => {
    expect(planFor('product')).toBe(DEPARTMENT_PLAN);
    expect(planFor(null)).toBe(DEPARTMENT_PLAN);
  });
  it("an overflow floor takes its division's plan too", () => {
    const ids = Array.from({ length: 13 }, (_, i) => i + 1);
    const floors = layoutBuilding([dept('engineering', ids)], ids.map(agent));
    expect(floors.map((f) => f.id)).toEqual(['lobby', 'engineering', 'engineering:2']);
    expect(floors[1].plan).toBe(planFor('engineering'));
    expect(floors[2].plan).toBe(planFor('engineering'));
    expect(floors[2].stations).toHaveLength(12);
  });
});

describe('checkPlan', () => {
  it('the shared plan is sound', () => expect(checkPlan(DEPARTMENT_PLAN)).toEqual([]));
  it('a chair moved onto a shelf is one problem, naming its station', () => {
    const shelf = DEPARTMENT_PLAN.pieces.find((p) => p.kind === 'bookshelf')!;
    const broken: FloorPlan = {
      ...DEPARTMENT_PLAN,
      stations: DEPARTMENT_PLAN.stations.map((s) => s.number === 5 ? { ...s, chair: { x: Math.floor(shelf.area.x), y: Math.floor(shelf.area.y + 1) } } : s),
    };
    const problems = checkPlan(broken);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/station 5/);
  });
  it('a wall piece on a near wall is a problem', () => {
    const broken: FloorPlan = { ...DEPARTMENT_PLAN, wall: [...DEPARTMENT_PLAN.wall, { kind: 'art', side: 'south', from: 2, to: 3, bottom: 1, top: 2 }] };
    expect(checkPlan(broken)).toEqual([expect.stringMatching(/south/)]);
  });
  it.each(Object.entries(PLANS))('the %s plan is sound', (_, plan) => expect(checkPlan(plan)).toEqual([]));
});
