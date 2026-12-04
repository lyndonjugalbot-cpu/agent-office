import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { toScreen, type Cam } from '../src/office/camera2d';
import { hitTest } from '../src/office/hit2d';
import { layoutOffice } from '../src/office/layout';
import { TILE } from '../src/office/tiles';
import type { Walker } from '../src/office/wander';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept: Department = { division: 'engineering', label: 'ENG', color: '#123456', order: 0, agentIds: [1, 2] };
const m = layoutOffice([dept], [agent(1), agent(2)]);
const view = { width: 1100, height: 600 };
const cam: Cam = { cx: (m.width * TILE) / 2, cy: (m.height * TILE) / 2, zoom: 2 };
const walker = (agentId: number, x: number, y: number): Walker => ({ agentId, x, y, facing: 'right', frame: 0, mode: 'walking', spotId: null });
const px = (tx: number, ty: number) => toScreen(cam, view, { x: tx * TILE, y: ty * TILE });

describe('hitTest', () => {
  const walkers = [walker(1, 5, 6)];
  it('clicks an agent', () => {
    const s = px(5.5, 6.5);
    expect(hitTest(m, walkers, cam, view, s)).toEqual({ kind: 'agent', agentId: 1 });
  });
  it('the 4px margin counts', () => {
    // The margin is 4 / zoom art px, i.e. 4 screen px.
    const left = px(5, 6.5);
    expect(hitTest(m, walkers, cam, view, { x: left.x - 3, y: left.y })).toEqual({ kind: 'agent', agentId: 1 });
    expect(hitTest(m, walkers, cam, view, { x: left.x - 6, y: left.y })).toEqual({ kind: 'room', division: 'engineering' });
  });
  it('front-most agent wins where boxes overlap', () => {
    const two = [walker(1, 5, 6), walker(2, 5, 6.5)];
    const s = px(5.5, 6.4); // inside both boxes
    expect(hitTest(m, two, cam, view, s)).toEqual({ kind: 'agent', agentId: 2 });
  });
  it('hiring desk, board, room, nothing', () => {
    const c = (r: { x: number; y: number; w: number; h: number }) => px(r.x + r.w / 2, r.y + r.h / 2);
    expect(hitTest(m, [], cam, view, c(m.hiringDesk))).toEqual({ kind: 'hiring' });
    expect(hitTest(m, [], cam, view, c(m.projectBoard))).toEqual({ kind: 'board' });
    expect(hitTest(m, [], cam, view, px(8.5, 6.5))).toEqual({ kind: 'room', division: 'engineering' });
    expect(hitTest(m, [], cam, view, { x: 2, y: 2 })).toBeNull();
    expect(hitTest(m, [], cam, view, px(16.5, 13.5))).toBeNull(); // lobby floor
  });
});
