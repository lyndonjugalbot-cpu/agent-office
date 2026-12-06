import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { toScreen, type Cam } from '../src/office/camera';
import { hitFloor, hitStorey, hitTest } from '../src/office/hit';
import { depth, FIGURE_H, WALL_HIGH } from '../src/office/iso';
import { layoutBuilding, layoutOffice } from '../src/office/layout';
import { storeyBase, STOREY_H, towerHeight } from '../src/office/tower';
import type { Walker } from '../src/office/wander';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept: Department = { division: 'engineering', label: 'ENG', color: '#123456', order: 0, agentIds: [1, 2] };
const m = layoutOffice([dept], [agent(1), agent(2)]);
const view = { width: 1100, height: 600 };
const cam: Cam = { cx: m.width / 2, cy: m.height / 2, zoom: 36, turn: 0 };
const walker = (agentId: number, x: number, y: number): Walker => ({ agentId, x, y, facing: 'down', mode: 'walking', spotId: null });
const at = (x: number, h: number, y: number) => toScreen(cam, view, { x, h, y });
const floor = (tx: number, ty: number) => at(tx + 0.5, 0, ty + 0.5);

describe('hitTest', () => {
  const walkers = [walker(1, 5, 6)];
  it('clicks an agent at the middle of its figure', () => {
    const s = at(5.5, FIGURE_H / 2, 6.5);
    expect(hitTest(m, walkers, cam, view, s)).toEqual({ kind: 'agent', agentId: 1 });
  });
  it('the 4px margin counts: 3px outside hits, 6px outside does not', () => {
    const foot = at(5.5, 0, 6.5);
    const edge = foot.x - 0.3 * cam.zoom;
    const y = at(5.5, FIGURE_H / 2, 6.5).y;
    expect(hitTest(m, walkers, cam, view, { x: edge - 3, y })).toEqual({ kind: 'agent', agentId: 1 });
    expect(hitTest(m, walkers, cam, view, { x: edge - 6, y })).not.toEqual({ kind: 'agent', agentId: 1 });
    const head = at(5.5, FIGURE_H, 6.5);
    expect(hitTest(m, walkers, cam, view, { x: foot.x, y: head.y - 3 })).toEqual({ kind: 'agent', agentId: 1 });
    expect(hitTest(m, walkers, cam, view, { x: foot.x, y: head.y - 6 })).not.toEqual({ kind: 'agent', agentId: 1 });
  });
  it('overlapping agents: the one with larger x + y wins', () => {
    const front = walker(2, 5.1, 6.1);
    const back = walker(1, 5, 6);
    const s = at(5.6, 0.3, 6.6); // inside both figures
    for (const two of [[back, front], [front, back]]) {
      expect(hitTest(m, two, cam, view, s)).toEqual({ kind: 'agent', agentId: 2 });
    }
  });
  it('equal x + y: the later walker wins', () => {
    const two = [walker(1, 5, 6), walker(2, 5, 6)];
    expect(hitTest(m, two, cam, view, at(5.5, 0.4, 6.5))).toEqual({ kind: 'agent', agentId: 2 });
  });
  it('an agent in front of a tall back wall still wins over the floor', () => {
    const r = m.rooms[0];
    // A figure just in front of the back wall: its head is drawn over the wall, whose top is at WALL_HIGH.
    const w = walker(1, r.inner.x + 6, r.inner.y + 2);
    const head = at(w.x + 0.5, FIGURE_H * 0.9, w.y + 0.5);
    const wallTop = at(w.x + 0.5, WALL_HIGH, r.inner.y + 2);
    expect(wallTop.y).toBeLessThan(head.y);
    expect(hitTest(m, [w], cam, view, head)).toEqual({ kind: 'agent', agentId: 1 });
  });
  it('hiring desk, board, room and nothing, through the floor projection', () => {
    const c = (r: { x: number; y: number; w: number; h: number }) => at(r.x + r.w / 2, 0, r.y + r.h / 2);
    expect(hitTest(m, [], cam, view, c(m.hiringDesk))).toEqual({ kind: 'hiring' });
    expect(hitTest(m, [], cam, view, c(m.projectBoard))).toEqual({ kind: 'board' });
    expect(hitTest(m, [], cam, view, floor(8, 6))).toEqual({ kind: 'room', division: 'engineering' });
    expect(hitTest(m, [], cam, view, { x: 2, y: 2 })).toBeNull();
    expect(hitTest(m, [], cam, view, floor(16, 13))).toBeNull(); // lobby floor
  });
});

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
  it('finds the hiring desk through the rotated projection', () => {
    const d = floor.hiringDesk!;
    const s = toScreen(rcam, view, { x: d.x + d.w / 2, h: 0, y: d.y + d.h / 2 });
    expect(hitFloor(floor, [], rcam, view, s)).toEqual({ kind: 'hiring' });
  });
});
