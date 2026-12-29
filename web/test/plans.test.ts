import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { area, DEPARTMENT_PLAN, EXECUTIVE_PLAN, type FloorPlan } from '../src/office/floorPlan';
import { layoutBuilding } from '../src/office/layout';
import { checkPlan, planFor, PLANS } from '../src/office/plans';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', provider: 'claude', model: 'claude-haiku-5-5',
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

/** A floor file's section 1 row: desk area, facing, chair tile, seat, model, screens. */
type Row = [number, number, number, number, string, number, number, number, number, string, number];
const stationRows = (plan: FloorPlan): Row[] => plan.stations.map((s) => [
  s.deskArea.x, s.deskArea.y, s.deskArea.w, s.deskArea.h, s.facing, s.chair.x, s.chair.y, s.seat.x, s.seat.y, s.model, s.screens,
]);

describe('the Academic floor (floors/academic.md)', () => {
  const plan = PLANS.academic;
  const rd = 'reading-desk';
  it('seats twelve at two reading tables of six, as section 1', () => {
    expect(plan.stations.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(stationRows(plan)).toEqual([
      [2.64, 3.44, 1.92, 0.92, 'down', 3, 2, 3.6, 3.18, rd, 1],
      [4.64, 3.44, 1.92, 0.92, 'down', 5, 2, 5.6, 3.18, rd, 1],
      [6.64, 3.44, 1.92, 0.92, 'down', 7, 2, 7.6, 3.18, rd, 1],
      [2.64, 4.44, 1.92, 0.92, 'up', 3, 6, 3.6, 5.62, rd, 1],
      [4.64, 4.44, 1.92, 0.92, 'up', 5, 6, 5.6, 5.62, rd, 1],
      [6.64, 4.44, 1.92, 0.92, 'up', 7, 6, 7.6, 5.62, rd, 1],
      [2.64, 8.44, 1.92, 0.92, 'down', 3, 7, 3.6, 8.18, rd, 1],
      [4.64, 8.44, 1.92, 0.92, 'down', 5, 7, 5.6, 8.18, rd, 1],
      [6.64, 8.44, 1.92, 0.92, 'down', 7, 7, 7.6, 8.18, rd, 1],
      [2.64, 9.44, 1.92, 0.92, 'up', 3, 11, 3.6, 10.62, rd, 1],
      [4.64, 9.44, 1.92, 0.92, 'up', 5, 11, 5.6, 10.62, rd, 1],
      [6.64, 9.44, 1.92, 0.92, 'up', 7, 11, 7.6, 10.62, rd, 1],
    ]);
  });
  it('has the wander spots of section 6 and the six lights of section 4', () => {
    expect(plan.spots.map((s) => s.id)).toEqual(['coffee', 'water', 'stacks', 'lecture-nook', 'tutorial-table', 'chess']);
    expect(plan.lights).toHaveLength(6);
  });
  it('hangs the blackboard over the lecture nook', () => {
    expect(plan.wall.find((w) => w.kind === 'blackboard')).toMatchObject({ side: 'north', from: 10.3, to: 14.6 });
  });
  it('is the plan the academic floor takes', () => expect(planFor('academic')).toBe(plan));
});

describe('the Design floor (floors/design.md)', () => {
  const plan = PLANS.design;
  it('seats twelve in three pods of four, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [2.04, 3.04, 1.92, 0.92, 'down', 3, 2, 3, 2.78, 'desk', 1],
      [4.04, 3.04, 1.92, 0.92, 'down', 5, 2, 5, 2.78, 'desk', 1],
      [2.04, 4.04, 1.92, 0.92, 'up', 3, 5, 3, 5.22, 'desk', 1],
      [4.04, 4.04, 1.92, 0.92, 'up', 5, 5, 5, 5.22, 'desk', 1],
      [8.04, 3.04, 1.92, 0.92, 'down', 9, 2, 9, 2.78, 'desk', 1],
      [10.04, 3.04, 1.92, 0.92, 'down', 11, 2, 11, 2.78, 'desk', 1],
      [8.04, 4.04, 1.92, 0.92, 'up', 9, 5, 9, 5.22, 'desk', 1],
      [10.04, 4.04, 1.92, 0.92, 'up', 11, 5, 11, 5.22, 'desk', 1],
      [2.04, 9.04, 1.92, 0.92, 'down', 3, 8, 3, 8.78, 'desk', 1],
      [4.04, 9.04, 1.92, 0.92, 'down', 5, 8, 5, 8.78, 'desk', 1],
      [2.04, 10.04, 1.92, 0.92, 'up', 3, 11, 3, 11.22, 'desk', 1],
      [4.04, 10.04, 1.92, 0.92, 'up', 5, 11, 5, 11.22, 'desk', 1],
    ]);
  });
  it('has the wander spots of section 6 and the four lights of section 4', () => {
    expect(plan.spots.map((s) => s.id)).toEqual(['coffee', 'water', 'print-bay', 'crit-corner', 'pin-up', 'window-seat', 'lounge']);
    expect(plan.lights).toHaveLength(4);
  });
  it('puts a divider on the seam of each of the six tables', () => {
    expect(plan.pieces.filter((p) => p.kind === 'desk-divider')).toHaveLength(6);
  });
  it('is the plan the design floor takes', () => expect(planFor('design')).toBe(plan));
});

describe('the Engineering floor (floors/engineering.md)', () => {
  const plan = PLANS.engineering;
  const bd = 'bench-desk';
  it('seats twelve at two long benches, two screens a seat, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [3.04, 2.44, 0.92, 1.92, 'right', 2, 3, 2.78, 3.4, bd, 2],
      [3.04, 4.44, 0.92, 1.92, 'right', 2, 5, 2.78, 5.4, bd, 2],
      [3.04, 6.44, 0.92, 1.92, 'right', 2, 7, 2.78, 7.4, bd, 2],
      [4.04, 2.44, 0.92, 1.92, 'left', 5, 3, 5.22, 3.4, bd, 2],
      [4.04, 4.44, 0.92, 1.92, 'left', 5, 5, 5.22, 5.4, bd, 2],
      [4.04, 6.44, 0.92, 1.92, 'left', 5, 7, 5.22, 7.4, bd, 2],
      [8.04, 2.44, 0.92, 1.92, 'right', 7, 3, 7.78, 3.4, bd, 2],
      [8.04, 4.44, 0.92, 1.92, 'right', 7, 5, 7.78, 5.4, bd, 2],
      [8.04, 6.44, 0.92, 1.92, 'right', 7, 7, 7.78, 7.4, bd, 2],
      [9.04, 2.44, 0.92, 1.92, 'left', 10, 3, 10.22, 3.4, bd, 2],
      [9.04, 4.44, 0.92, 1.92, 'left', 10, 5, 10.22, 5.4, bd, 2],
      [9.04, 6.44, 0.92, 1.92, 'left', 10, 7, 10.22, 7.4, bd, 2],
    ]);
  });
  it('has the wander spots of section 6 and the six lights of section 4', () => {
    expect(plan.spots.map((s) => s.id)).toEqual([
      'coffee', 'water', 'arcade', 'table-tennis', 'server-room', 'stand-up', 'maker-bench', 'lounge-sofa', 'lounge-beanbag',
    ]);
    expect(plan.lights).toHaveLength(6);
  });
  it('closes the server room with glass on its east side, leaving the door walkable', () => {
    const glass = plan.pieces.filter((p) => p.kind === 'glass-wall');
    expect(glass.map((g) => g.blocks)).toEqual(['furniture', null, 'furniture']);
  });
  it('is the plan the engineering floor takes', () => expect(planFor('engineering')).toBe(plan));
});

describe('visitors beside a desk', () => {
  const ids = Array.from({ length: 12 }, (_, i) => i + 1);
  it.each([...Object.keys(PLANS), 'ops'])('on %s, a visitor stands at least 0.8 from every other seated agent', (division) => {
    const floor = layoutBuilding([dept(division, ids)], ids.map(agent))[1];
    const beside = floor.spots.filter((s) => s.kind === 'beside');
    expect(beside.length).toBeGreaterThan(0);
    for (const b of beside) {
      for (const d of floor.desks) {
        if (d.agentId === b.besideAgentId) continue;
        const gap = Math.hypot(b.seat!.x - d.seat.x, b.seat!.y - d.seat.y);
        expect(gap, `${b.id} to desk of ${d.agentId}`).toBeGreaterThanOrEqual(0.8);
      }
    }
  });
});

describe('the Finance floor (floors/finance.md)', () => {
  const plan = PLANS.finance;
  const td = 'trading-desk';
  it('seats twelve round the ring, facing out, two screens each, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [3.24, 3.04, 1.92, 0.92, 'up', 4, 4, 4.2, 4.22, td, 2],
      [5.24, 3.04, 1.92, 0.92, 'up', 6, 4, 6.2, 4.22, td, 2],
      [7.24, 3.04, 1.92, 0.92, 'up', 8, 4, 8.2, 4.22, td, 2],
      [9.24, 3.04, 1.92, 0.92, 'up', 10, 4, 10.2, 4.22, td, 2],
      [11.24, 4.54, 0.92, 1.92, 'right', 10, 5, 10.98, 5.5, td, 2],
      [11.24, 6.54, 0.92, 1.92, 'right', 10, 7, 10.98, 7.5, td, 2],
      [11.24, 8.54, 0.92, 1.92, 'right', 10, 9, 10.98, 9.5, td, 2],
      [9.24, 10.54, 1.92, 0.92, 'down', 10, 10, 10.2, 10.28, td, 2],
      [3.24, 10.54, 1.92, 0.92, 'down', 4, 10, 4.2, 10.28, td, 2],
      [2.24, 8.54, 0.92, 1.92, 'left', 3, 9, 3.42, 9.5, td, 2],
      [2.24, 6.54, 0.92, 1.92, 'left', 3, 7, 3.42, 7.5, td, 2],
      [2.24, 4.54, 0.92, 1.92, 'left', 3, 5, 3.42, 5.5, td, 2],
    ]);
  });
  it('has the wander spots of section 6 and three lights (pendant, club lamp, the approx brass lamp)', () => {
    expect(plan.spots.map((s) => s.id)).toEqual([
      'coffee', 'water', 'espresso-stool-1', 'espresso-stool-2', 'vault', 'bull', 'club-chair-1', 'club-chair-2', 'boardroom-1',
    ]);
    expect(plan.lights).toHaveLength(3);
  });
  it('closes the ring with four corner returns and puts the bull in the middle', () => {
    expect(plan.pieces.filter((p) => p.kind === 'desk-corner')).toHaveLength(4);
    expect(plan.pieces.filter((p) => p.kind === 'brass-bull')).toHaveLength(1);
  });
  it('draws the club and boardroom chairs in leather', () => {
    const leather = plan.pieces.filter((p) => p.kind === 'armchair' || p.kind === 'office-chair');
    expect(leather).toHaveLength(8);
    for (const p of leather) expect(p.tint).toBe('#5a3a26');
  });
  it('is sound', () => expect(checkPlan(plan)).toEqual([]));
  it('is the plan the finance floor takes', () => expect(planFor('finance')).toBe(plan));
});

describe('the Game Development floor (floors/game-development.md)', () => {
  const plan = PLANS['game-development'];
  const bd = 'battle-desk';
  it('seats twelve at battle stations along the north and west walls, one screen each, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [2.44, 1.16, 1.92, 0.92, 'up', 3, 2, 3.4, 2.36, bd, 1],
      [4.44, 1.16, 1.92, 0.92, 'up', 5, 2, 5.4, 2.36, bd, 1],
      [6.44, 1.16, 1.92, 0.92, 'up', 7, 2, 7.4, 2.36, bd, 1],
      [8.44, 1.16, 1.92, 0.92, 'up', 9, 2, 9.4, 2.36, bd, 1],
      [10.44, 1.16, 1.92, 0.92, 'up', 11, 2, 11.4, 2.36, bd, 1],
      [12.44, 1.16, 1.92, 0.92, 'up', 13, 2, 13.4, 2.36, bd, 1],
      [14.44, 1.16, 1.92, 0.92, 'up', 15, 2, 15.4, 2.36, bd, 1],
      [1.16, 3.54, 0.92, 1.92, 'left', 2, 4, 2.36, 4.5, bd, 1],
      [1.16, 5.54, 0.92, 1.92, 'left', 2, 6, 2.36, 6.5, bd, 1],
      [1.16, 7.54, 0.92, 1.92, 'left', 2, 8, 2.36, 8.5, bd, 1],
      [1.16, 9.54, 0.92, 1.92, 'left', 2, 10, 2.36, 10.5, bd, 1],
      [1.16, 11.54, 0.92, 1.92, 'left', 2, 12, 2.36, 12.5, bd, 1],
    ]);
  });
  it('has the wander spots of section 6 and the one floor lamp of section 4', () => {
    expect(plan.spots.map((s) => s.id)).toEqual([
      'coffee', 'water', 'snack-stool-1', 'snack-stool-3', 'console-sofa', 'pit-beanbag-cyan', 'pit-beanbag-yellow',
      'pit-beanbag-green', 'vr-1', 'vr-2', 'arcade-1', 'arcade-2', 'pinball', 'foosball', 'handheld-pink', 'handheld-green',
      'handheld-cyan',
    ]);
    expect(plan.lights).toHaveLength(1);
  });
  it('colours the beanbags as the board: cyan and pink in the accents, yellow and green fixed', () => {
    expect(plan.pieces.filter((p) => p.kind === 'beanbag').map((p) => p.tint)).toEqual([
      'accent', '#f2c230', '#4fbf6a', 'accent2', '#4fbf6a', 'accent',
    ]);
  });
  it('lays two VR pads you can walk on, and hangs the neon in its five shapes', () => {
    const pads = plan.pieces.filter((p) => p.kind === 'vr-pad');
    expect(pads.map((p) => p.blocks)).toEqual([null, null]);
    expect(plan.wall.filter((w) => w.kind === 'neon').map((w) => w.shape)).toEqual(['gamepad', 'star', 'heart', 'play', 'bolt']);
  });
  it('is sound', () => expect(checkPlan(plan)).toEqual([]));
  it('is the plan the game development floor takes', () => expect(planFor('game-development')).toBe(plan));
});

describe('the Healthcare floor (floors/healthcare.md)', () => {
  const plan = PLANS.healthcare;
  const cd = 'clinic-desk', lb = 'lab-bench';
  it('seats four in the consult bays, four at the nurses\' station and four at the lab bench, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [1.64, 2.79, 1.92, 0.92, 'up', 2, 4, 2.6, 3.97, cd, 1],
      [4.64, 2.79, 1.92, 0.92, 'up', 5, 4, 5.6, 3.97, cd, 1],
      [7.64, 2.79, 1.92, 0.92, 'up', 8, 4, 8.6, 3.97, cd, 1],
      [10.64, 2.79, 1.92, 0.92, 'up', 11, 4, 11.6, 3.97, cd, 1],
      [4.64, 7.04, 1.92, 0.92, 'down', 5, 6, 5.6, 6.78, cd, 1],
      [6.64, 7.04, 1.92, 0.92, 'down', 7, 6, 7.6, 6.78, cd, 1],
      [8.64, 7.04, 1.92, 0.92, 'down', 9, 6, 9.6, 6.78, cd, 1],
      [10.64, 7.04, 1.92, 0.92, 'down', 11, 6, 11.6, 6.78, cd, 1],
      [1.19, 5.94, 0.92, 1.92, 'left', 2, 6, 2.37, 6.9, lb, 1],
      [1.19, 7.94, 0.92, 1.92, 'left', 2, 8, 2.37, 8.9, lb, 1],
      [1.19, 9.94, 0.92, 1.92, 'left', 2, 10, 2.37, 10.9, lb, 1],
      [1.19, 11.94, 0.92, 1.92, 'left', 2, 12, 2.37, 12.9, lb, 1],
    ]);
  });
  it('has the wander spots of section 6 and the staff room\'s floor lamp', () => {
    expect(plan.spots.map((s) => s.id)).toEqual([
      'coffee', 'water', 'scrub-sink', 'pharmacy', 'staff-sofa', 'waiting-coral', 'waiting-teal', 'recovery-1', 'recovery-2',
      'nurses-station',
    ]);
    expect(plan.lights).toHaveLength(1);
  });
  it('splits the nurses\' counter into its front run and west ledge (PR B Ruling 3)', () => {
    expect(plan.pieces.filter((p) => p.kind === 'nurses-counter').map((p) => p.area)).toEqual([area(4.2, 7.96, 8.8, 0.54)]);
    expect(plan.pieces.filter((p) => p.kind === 'counter-ledge').map((p) => p.area)).toEqual([area(4.2, 6.9, 0.44, 1.06)]);
  });
  it('hangs six curtains that block, and puts four desk lamps that don\'t', () => {
    expect(plan.pieces.filter((p) => p.kind === 'curtain').map((p) => p.blocks)).toEqual(Array(6).fill('furniture'));
    expect(plan.pieces.filter((p) => p.kind === 'desk-lamp').map((p) => p.blocks)).toEqual([null, null, null, null]);
  });
  it('seats the waiting room in coral and teal rows', () => {
    expect(plan.pieces.filter((p) => p.kind === 'waiting-bench').map((p) => p.tint)).toEqual(['accent2', 'accent2', undefined, undefined]);
  });
  it('is sound', () => expect(checkPlan(plan)).toEqual([]));
  it('is the plan the healthcare floor takes', () => expect(planFor('healthcare')).toBe(plan));
});

describe('the Marketing floor (floors/marketing.md)', () => {
  const plan = PLANS.marketing;
  it('seats twelve in three clockwise pinwheels of four, one screen each, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [2.44, 2.44, 1.92, 0.92, 'down', 3, 1, 3.4, 2.22, 'desk', 1],
      [4.44, 2.44, 0.92, 1.92, 'left', 5, 3, 5.58, 3.4, 'desk', 1],
      [3.44, 4.44, 1.92, 0.92, 'up', 4, 5, 4.4, 5.58, 'desk', 1],
      [2.44, 3.44, 0.92, 1.92, 'right', 1, 4, 2.22, 4.4, 'desk', 1],
      [7.64, 5.74, 1.92, 0.92, 'down', 8, 5, 8.6, 5.52, 'desk', 1],
      [9.64, 5.74, 0.92, 1.92, 'left', 11, 6, 10.78, 6.7, 'desk', 1],
      [8.64, 7.74, 1.92, 0.92, 'up', 9, 9, 9.6, 8.88, 'desk', 1],
      [7.64, 6.74, 0.92, 1.92, 'right', 7, 7, 7.42, 7.7, 'desk', 1],
      [2.44, 9.24, 1.92, 0.92, 'down', 3, 8, 3.4, 9.02, 'desk', 1],
      [4.44, 9.24, 0.92, 1.92, 'left', 5, 10, 5.58, 10.2, 'desk', 1],
      [3.44, 11.24, 1.92, 0.92, 'up', 4, 12, 4.4, 12.38, 'desk', 1],
      [2.44, 10.24, 0.92, 1.92, 'right', 1, 11, 2.22, 11.2, 'desk', 1],
    ]);
  });
  it('has the wander spots of section 6 and the six lights of section 4', () => {
    expect(plan.spots.map((s) => s.id)).toEqual([
      'water', 'coffee', 'island-stool', 'pitch-stage', 'stage-stool', 'brainstorm', 'pouf-pink',
      'photo-set', 'lounge-sofa', 'lounge-armchair', 'tv', 'window',
    ]);
    expect(plan.lights).toHaveLength(6);
  });
  it('sets up the pitch stage, photo set, brainstorm poufs, and neon arrow + heart', () => {
    expect(plan.pieces.filter((p) => p.kind === 'stage').map((p) => p.blocks)).toEqual([null]);
    expect(plan.pieces.filter((p) => p.kind === 'photo-sweep').map((p) => p.blocks)).toEqual([null]);
    expect(plan.pieces.filter((p) => p.kind === 'pouf').map((p) => p.tint)).toEqual(['accent2', undefined, '#38c4e8']);
    expect(plan.wall.filter((w) => w.kind === 'neon').map((w) => w.shape)).toEqual(['arrow', 'heart']);
    expect(plan.wall.filter((w) => w.kind === 'backdrop')).toHaveLength(1);
  });
  it('is sound', () => expect(checkPlan(plan)).toEqual([]));
  it('is the plan the marketing floor takes', () => expect(planFor('marketing')).toBe(plan));
});

describe('the Paid Media floor (floors/paid-media.md)', () => {
  const plan = PLANS['paid-media'];
  const cd = 'console-desk';
  it('seats twelve in three console rows of four facing north, two screens each, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [2.64, 3.34, 1.92, 0.92, 'up', 3, 4, 3.6, 4.48, cd, 2],
      [4.64, 3.34, 1.92, 0.92, 'up', 5, 4, 5.6, 4.48, cd, 2],
      [6.64, 3.34, 1.92, 0.92, 'up', 7, 4, 7.6, 4.48, cd, 2],
      [8.64, 3.34, 1.92, 0.92, 'up', 9, 4, 9.6, 4.48, cd, 2],
      [2.64, 6.14, 1.92, 0.92, 'up', 3, 7, 3.6, 7.28, cd, 2],
      [4.64, 6.14, 1.92, 0.92, 'up', 5, 7, 5.6, 7.28, cd, 2],
      [6.64, 6.14, 1.92, 0.92, 'up', 7, 7, 7.6, 7.28, cd, 2],
      [8.64, 6.14, 1.92, 0.92, 'up', 9, 7, 9.6, 7.28, cd, 2],
      [2.64, 8.94, 1.92, 0.92, 'up', 3, 10, 3.6, 10.08, cd, 2],
      [4.64, 8.94, 1.92, 0.92, 'up', 5, 10, 5.6, 10.08, cd, 2],
      [6.64, 8.94, 1.92, 0.92, 'up', 7, 10, 7.6, 10.08, cd, 2],
      [8.64, 8.94, 1.92, 0.92, 'up', 9, 10, 9.6, 10.08, cd, 2],
    ]);
  });
  it('has the wander spots of section 6 and two lights (pendant + floor lamp)', () => {
    expect(plan.spots.map((s) => s.id)).toEqual([
      'water', 'coffee', 'wall-of-screens', 'supervisor-rail', 'rail-stool', 'on-air', 'on-air-guest',
      'light-boxes', 'pacing-table', 'pacing-table-south', 'review-sofa', 'review-armchair', 'tv',
    ]);
    expect(plan.lights).toHaveLength(2);
  });
  it('hangs ten north wall dashboards plus two west dashboards, foam panel and on-air sign', () => {
    expect(plan.wall.filter((w) => w.kind === 'screen' && w.side === 'north')).toHaveLength(10);
    expect(plan.wall.filter((w) => w.kind === 'screen' && w.side === 'west')).toHaveLength(2);
    expect(plan.wall.filter((w) => w.kind === 'foam-panel')).toHaveLength(1);
    expect(plan.wall.filter((w) => w.kind === 'on-air-sign')).toHaveLength(1);
  });
  it('builds the supervisor rail, six console ends, two light boxes and the on-air booth', () => {
    expect(plan.pieces.filter((p) => p.kind === 'supervisor-rail')).toHaveLength(1);
    expect(plan.pieces.filter((p) => p.kind === 'console-end')).toHaveLength(6);
    expect(plan.pieces.filter((p) => p.kind === 'light-box')).toHaveLength(2);
    expect(plan.pieces.filter((p) => p.kind === 'broadcast-desk')).toHaveLength(1);
  });
  it('is sound', () => expect(checkPlan(plan)).toEqual([]));
  it('is the plan the paid-media floor takes', () => expect(planFor('paid-media')).toBe(plan));
});

describe('the Support floor (floors/support.md)', () => {
  const plan = PLANS.support;
  it('seats twelve in four cubicle columns of three facing west, one screen each, as section 1', () => {
    expect(stationRows(plan)).toEqual([
      [2.04, 2.64, 0.92, 1.92, 'left', 3, 3, 3.18, 3.6, 'desk', 1],
      [2.04, 4.74, 0.92, 1.92, 'left', 3, 5, 3.18, 5.7, 'desk', 1],
      [2.04, 6.84, 0.92, 1.92, 'left', 3, 7, 3.18, 7.8, 'desk', 1],
      [4.74, 2.64, 0.92, 1.92, 'left', 6, 3, 5.88, 3.6, 'desk', 1],
      [4.74, 4.74, 0.92, 1.92, 'left', 6, 5, 5.88, 5.7, 'desk', 1],
      [4.74, 6.84, 0.92, 1.92, 'left', 6, 7, 5.88, 7.8, 'desk', 1],
      [7.44, 2.64, 0.92, 1.92, 'left', 8, 3, 8.58, 3.6, 'desk', 1],
      [7.44, 4.74, 0.92, 1.92, 'left', 8, 5, 8.58, 5.7, 'desk', 1],
      [7.44, 6.84, 0.92, 1.92, 'left', 8, 7, 8.58, 7.8, 'desk', 1],
      [10.14, 2.64, 0.92, 1.92, 'left', 11, 3, 11.28, 3.6, 'desk', 1],
      [10.14, 4.74, 0.92, 1.92, 'left', 11, 5, 11.28, 5.7, 'desk', 1],
      [10.14, 6.84, 0.92, 1.92, 'left', 11, 7, 11.28, 7.8, 'desk', 1],
    ]);
  });
  it('has the wander spots of section 6 and the eight lights of section 4', () => {
    expect(plan.spots.map((s) => s.id)).toEqual([
      'water', 'coffee', 'help-bar', 'help-bar-stool', 'quiet-booth', 'quiet-booth-2',
      'recharge-teal', 'recharge-pink', 'recharge-gold', 'gong', 'huddle-north', 'huddle-south',
      'lounge-sofa', 'tv', 'window',
    ]);
    expect(plan.lights).toHaveLength(8);
  });
  it('builds twelve cubicles with non-blocking panels, status lights and desk lamps, plus booths, gong and help bar', () => {
    expect(plan.pieces.filter((p) => p.kind === 'cubicle-panel')).toHaveLength(36);
    expect(plan.pieces.filter((p) => p.kind === 'cubicle-panel').every((p) => p.blocks === null)).toBe(true);
    expect(plan.pieces.filter((p) => p.kind === 'status-light')).toHaveLength(12);
    expect(plan.pieces.filter((p) => p.kind === 'desk-lamp')).toHaveLength(12);
    expect(plan.pieces.filter((p) => p.kind === 'quiet-booth')).toHaveLength(2);
    expect(plan.pieces.filter((p) => p.kind === 'gong')).toHaveLength(1);
    expect(plan.pieces.filter((p) => p.kind === 'help-bar')).toHaveLength(1);
    expect(plan.pieces.filter((p) => p.kind === 'beanbag').map((p) => p.tint)).toEqual([undefined, '#e07a9a', 'accent']);
  });
  it('is sound', () => expect(checkPlan(plan)).toEqual([]));
  it('is the plan the support floor takes', () => expect(planFor('support')).toBe(plan));
});

describe('the executive suite', () => {
  it('is sound apart from having one desk instead of twelve stations', () => {
    expect(checkPlan(EXECUTIVE_PLAN).filter((p) => !p.startsWith('stations are numbered'))).toEqual([]);
  });
  it('has the pieces of an executive suite and no wander spots', () => {
    const kinds = EXECUTIVE_PLAN.pieces.map((p) => p.kind);
    expect(kinds.filter((k) => k === 'hiring-desk')).toHaveLength(1);
    for (const k of ['credenza', 'bookshelf', 'team-table', 'sofa', 'armchair', 'coffee-table', 'plant'] as const) expect(kinds).toContain(k);
    expect(EXECUTIVE_PLAN.lights.some((l) => l.kind === 'chandelier')).toBe(true);
    expect(EXECUTIVE_PLAN.lights.some((l) => l.kind === 'floor-lamp')).toBe(true);
    expect(EXECUTIVE_PLAN.spots).toEqual([]);
    expect(EXECUTIVE_PLAN.stations).toEqual([]);
  });
});
