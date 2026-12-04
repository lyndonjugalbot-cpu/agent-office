import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { toScreen, type Cam } from '../src/office/camera';
import { hitTest } from '../src/office/hit';
import { FIGURE_H, WALL_HIGH } from '../src/office/iso';
import { layoutOffice } from '../src/office/layout';
import type { Walker } from '../src/office/wander';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept: Department = { division: 'engineering', label: 'ENG', color: '#123456', order: 0, agentIds: [1, 2] };
const m = layoutOffice([dept], [agent(1), agent(2)]);
const view = { width: 1100, height: 600 };
const cam: Cam = { cx: m.width / 2, cy: m.height / 2, zoom: 36 };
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
