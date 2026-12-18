import { describe, expect, it } from 'vitest';
import { toScreen, type Cam } from '../src/office/camera';
import { hitFloor, hitStorey } from '../src/office/hit';
import { depth, FIGURE_H } from '../src/office/iso';
import { layoutBuilding } from '../src/office/layout';
import { storeyBase, STOREY_H, towerHeight } from '../src/office/tower';
import type { Walker } from '../src/office/wander';

const view = { width: 1100, height: 600 };
const walker = (agentId: number, x: number, y: number): Walker => ({ agentId, x, y, facing: 'down', mode: 'walking', spotId: null, sitting: false, drawX: x + 0.5, drawY: y + 0.5 });

describe('hitStorey', () => {
  const tcam: Cam = { cx: 11, cy: 7.5, zoom: 24, turn: 0 };
  const tat = (x: number, h: number, y: number) => toScreen(tcam, view, { x, h, y });
  it('hits the storey under the pointer, the higher one where blocks overlap on screen', () => {
    // The middle of storey 2's front (south) face.
    expect(hitStorey(4, tcam, view, tat(11, storeyBase(2) + STOREY_H / 2, 15))).toBe(2);
    // Storey 1's roof edge (height 6) lies under storey 2's front face: the higher storey wins.
    const covered = tat(11, storeyBase(2) + 0.3, 15);
    expect(hitStorey(4, tcam, view, covered)).toBe(2);
    expect(hitStorey(4, tcam, view, tat(11, storeyBase(1) + 1, 15))).toBe(1);
    expect(hitStorey(4, tcam, view, tat(11, 0.5, 15))).toBe(0);
    expect(hitStorey(4, tcam, view, tat(11, towerHeight(4) - 0.2, 7))).toBe(3);
    expect(hitStorey(4, tcam, view, tat(11, -3, 15))).toBeNull();
    expect(hitStorey(4, tcam, view, { x: 2, y: 2 })).toBeNull();
  });
  it('follows each storey sideways by its stagger', () => {
    // Just past the unmoved outline's screen-right corner (22, 0): only storey 1's box, moved east and north, covers it.
    expect(hitStorey(2, tcam, view, tat(22.4, storeyBase(1) + 1.5, -0.2))).toBe(1);
    // Just past the screen-left corner (0, 15): only storey 2's box, moved west and south, covers it.
    expect(hitStorey(3, tcam, view, tat(-0.4, storeyBase(2) + 1.5, 15.5))).toBe(2);
    // Twelve storeys still alternate: storey 11 is odd.
    expect(hitStorey(12, tcam, view, tat(22.4, storeyBase(11) + 1.5, -0.2))).toBe(11);
  });
});

describe.each([0, 1, 2, 3])('hitFloor at turn %s', (t) => {
  const floor = layoutBuilding([], [])[0];
  const rcam: Cam = { cx: 11, cy: 7.5, zoom: 36, turn: t };
  const walkers = [walker(1, 5, 4)];
  it('hits an agent at the middle of its figure, not 40px away', () => {
    const s = toScreen(rcam, view, { x: 5.5, h: FIGURE_H / 2, y: 4.5 });
    expect(hitFloor(floor, walkers, rcam, view, s)).toEqual({ kind: 'agent', agentId: 1 });
    expect(hitFloor(floor, walkers, rcam, view, { x: s.x + 40, y: s.y })).not.toEqual({ kind: 'agent', agentId: 1 });
  });
  it('the walker nearer the camera wins', () => {
    const [a, b] = [walker(1, 5, 4), walker(2, 5.1, 4)];
    // Whichever is nearer at this turn is the one with the larger rotated x + y.
    const near = depth(a.x, a.y, t) > depth(b.x, b.y, t) ? 1 : 2;
    const s = toScreen(rcam, view, { x: 5.6, h: 0.3, y: 4.5 });
    expect(hitFloor(floor, [a, b], rcam, view, s)).toEqual({ kind: 'agent', agentId: near });
    expect(hitFloor(floor, [b, a], rcam, view, s)).toEqual({ kind: 'agent', agentId: near });
  });
  it.each([
    [4, 4, { kind: 'hiring' }],
    [19, 1, { kind: 'board' }],
    [11, 8, null],
  ] as const)('a lobby click on tile (%s, %s) gives %o', (x, y, hit) => {
    const s = toScreen(rcam, view, { x: x + 0.5, h: 0, y: y + 0.5 });
    expect(hitFloor(floor, [], rcam, view, s)).toEqual(hit);
  });
  it('hits the project board where it hangs on the north wall, while that wall stands', () => {
    // The board hangs at x 18.3-20.6, from 1.1 to 2.1 high, on the north wall's inner face (y 1).
    const s = toScreen(rcam, view, { x: 19.45, h: 1.6, y: 1 });
    const northStands = t === 0 || t === 3;
    expect(hitFloor(floor, [], rcam, view, s)).toEqual(northStands ? { kind: 'board' } : null);
  });
  it('hits a seated agent where it is drawn, at its seat', () => {
    // Its tile far from where it is drawn, so only the drawn point can hit it.
    const seated: Walker = { ...walker(3, 8, 8), mode: 'seated', drawX: 3, drawY: 2.55 };
    const s = toScreen(rcam, view, { x: 3, h: FIGURE_H / 2, y: 2.55 });
    expect(hitFloor(floor, [seated], rcam, view, s)).toEqual({ kind: 'agent', agentId: 3 });
  });
  it('finds the hiring desk through the rotated projection', () => {
    const d = floor.hiringDesk!;
    const s = toScreen(rcam, view, { x: d.x + d.w / 2, h: 0, y: d.y + d.h / 2 });
    expect(hitFloor(floor, [], rcam, view, s)).toEqual({ kind: 'hiring' });
  });
});
