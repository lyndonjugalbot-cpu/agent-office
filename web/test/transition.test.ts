import { describe, expect, it } from 'vitest';
import { WALL_HIGH, WALL_LOW } from '../src/office/iso';
import { landTurn, pressTurn, stagingAt, type Move } from '../src/office/transition';

describe('stagingAt', () => {
  it('enter starts outside and ends inside', () => {
    const m: Move = { kind: 'enter', storey: 3, start: 1000 };
    const a = stagingAt(m, false, 1000);
    expect(a.drop).toBeCloseTo(0);
    expect(a.contents).toBeCloseTo(0);
    expect(a.nearWall).toBeCloseTo(WALL_HIGH);
    expect(a.others).toBeCloseTo(1);
    expect(a.done).toBe(false);
    const b = stagingAt(m, false, 1600);
    expect(b.drop).toBeCloseTo(-9);
    expect(b.lift).toBeCloseTo(6);
    expect(b.contents).toBeCloseTo(1);
    expect(b.nearWall).toBeCloseTo(WALL_LOW);
    expect(b.others).toBeCloseTo(0);
    expect(b.target).toBeCloseTo(0);
    expect(b.done).toBe(true);
    expect(b.tower).toBe(true);
    expect(b.floor).toBe(true);
  });

  it('leave mirrors enter', () => {
    const m: Move = { kind: 'leave', storey: 3, start: 0 };
    const a = stagingAt(m, true, 0);
    expect(a.contents).toBeCloseTo(1);
    expect(a.drop).toBeCloseTo(-9);
    expect(a.done).toBe(false);
    const b = stagingAt(m, true, 600);
    expect(b.contents).toBeCloseTo(0);
    expect(b.drop).toBeCloseTo(0);
    expect(b.others).toBeCloseTo(1);
    expect(b.done).toBe(true);
  });

  it('change swaps at the midpoint and slides the right way going up', () => {
    const m: Move = { kind: 'change', dir: 1, start: 0 };
    expect(stagingAt(m, true, 299).swapped).toBe(false);
    expect(stagingAt(m, true, 299).shift).toBeLessThan(0);
    expect(stagingAt(m, true, 301).swapped).toBe(true);
    expect(stagingAt(m, true, 301).shift).toBeGreaterThan(0);
    const end = stagingAt(m, true, 600);
    expect(end.contents).toBeCloseTo(1);
    expect(end.shift).toBeCloseTo(0);
    expect(end.done).toBe(true);
    expect(end.tower).toBe(false);
    expect(end.floor).toBe(true);
    expect(end.nearWall).toBeCloseTo(WALL_LOW);
  });

  it('rests in the building and in a floor', () => {
    const b = stagingAt(null, false, 0);
    expect(b.tower).toBe(true);
    expect(b.floor).toBe(false);
    expect(b.others).toBeCloseTo(1);
    expect(b.target).toBeCloseTo(1);
    expect(b.drop).toBeCloseTo(0);
    expect(b.lift).toBeCloseTo(0);
    expect(b.done).toBe(true);
    const f = stagingAt(null, true, 0);
    expect(f.tower).toBe(false);
    expect(f.floor).toBe(true);
    expect(f.contents).toBeCloseTo(1);
    expect(f.nearWall).toBeCloseTo(WALL_LOW);
    expect(f.others).toBeCloseTo(0);
    expect(f.done).toBe(true);
  });
});

describe('turn queue', () => {
  it('queues one turn at most', () => {
    let r = pressTurn({ running: false, queued: null }, 1);
    expect(r.start).toBe(1);
    r = pressTurn(r.q, 1);
    expect(r).toEqual({ q: { running: true, queued: 1 }, start: null });
    r = pressTurn(r.q, -1);
    expect(r.q.queued).toBe(1);
    r = landTurn(r.q);
    expect(r.start).toBe(1);
    r = landTurn(r.q);
    expect(r).toEqual({ q: { running: false, queued: null }, start: null });
  });
});
