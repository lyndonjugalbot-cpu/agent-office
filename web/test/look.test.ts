import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/office/art';
import { hashId, lookFor, screenState, SCREEN_COLOURS, typingBob } from '../src/office/look';
import { agentVisual, type AgentVisual } from '../src/office/visual';

const fnv1a = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
};
const vis = (over: Partial<AgentVisual>): AgentVisual => ({ status: 'idle', action: null, alert: false, tick: false, ...over });

describe('lookFor', () => {
  it('hashId is FNV-1a', () => {
    for (const id of [0, 1, 42, 1000]) expect(hashId(id)).toBe(fnv1a(`agent:${id}`));
  });
  it('the same id always gives the same character', () => {
    for (let id = 1; id < 50; id++) expect(lookFor(id)).toBe(lookFor(id));
    expect(lookFor(3)).toBe(CHARACTERS[hashId(3) % CHARACTERS.length]);
  });
  it('only listed (human) characters are chosen', () => {
    for (let id = 1; id <= 500; id++) expect(CHARACTERS).toContain(lookFor(id));
  });
  it('spreads ids over at least half the characters', () => {
    const used = new Set(Array.from({ length: 200 }, (_, i) => lookFor(i + 1)));
    expect(used.size).toBeGreaterThanOrEqual(CHARACTERS.length / 2);
  });
  it('takes a custom list', () => expect(lookFor(5, ['a', 'b'])).toBe(['a', 'b'][hashId(5) % 2]));
});

describe('screenState', () => {
  it('alert beats waiting beats working; idle, queued and done are off', () => {
    expect(screenState(vis({ status: 'working', alert: true }))).toBe('alert');
    expect(screenState(vis({ status: 'waiting_for_you' }))).toBe('waiting');
    expect(screenState(vis({ status: 'working' }))).toBe('on');
    for (const status of ['idle', 'queued', 'done'] as const) expect(screenState(vis({ status }))).toBe('off');
  });
  it('waiting for the plan has its screen off (P17)', () => {
    const t = { id: 1, projectId: 1, agentId: 1, instructions: 'x', status: 'waiting_for_plan' as const, budgetUsd: 5, costUsd: 0, sessionId: null,
      error: null, createdAt: '2026-01-01T00:00:00Z', startedAt: null, finishedAt: null, currentAction: null };
    expect(screenState(agentVisual(1, [t], {}, 0))).toBe('off');
  });
  it('has the four colours', () => {
    expect(SCREEN_COLOURS).toEqual({ off: '#2b2f36', on: '#dbeafe', waiting: '#f59e0b', alert: '#ef4444' });
  });
});

describe('typingBob', () => {
  it('alternates 0 and 0.03 every 250 ms, and is 0 under reduced motion', () => {
    expect([0, 249, 250, 499, 500, 750].map((t) => typingBob(t, false))).toEqual([0, 0, 0.03, 0.03, 0, 0.03]);
    expect(typingBob(250, true)).toBe(0);
  });
});
