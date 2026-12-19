import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { emptyFloor, layoutBuilding, type FloorMap } from '../src/office/layout';
import { FAST_TIMING, NORMAL_TIMING, Wander, type WanderOptions } from '../src/office/wander';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', provider: 'claude', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept = (division: string, order: number, ids: number[]): Department => ({
  division, label: division.toUpperCase(), color: '#123456', order, agentIds: ids,
});
/** The first department floor of a building with one department per list of ids. */
const mapOf = (...rooms: number[][]): FloorMap =>
  layoutBuilding(rooms.map((ids, i) => dept(`d${i}`, i, ids)), rooms.flat().map(agent))[1];
const m = mapOf([1, 2, 3]);
const chairs = m.desks.map((d) => d.chair);
const run = (w: Wander, ms: number, each?: () => void): void => {
  for (let t = 0; t < ms; t += 50) { w.step(50); each?.(); }
};
const find = (w: Wander, id: number) => w.walkers().find((a) => a.agentId === id)!;
const FAST = { waitMinMs: 100, waitMaxMs: 300, stayMinMs: 500, stayMaxMs: 1000 };
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };

describe('Wander', () => {
  it('starts everyone seated at their chair', () =>
    expect(new Wander(m).walkers().map((w) => [w.mode, w.x, w.y])).toEqual(chairs.map((c) => ['seated', c.x, c.y])));

  it('an idle agent leaves after its wait and comes back', () => {
    const w = new Wander(m, { rng: () => 0, timing: NORMAL_TIMING });
    run(w, 20_050);
    expect(find(w, 1).mode).toBe('walking');
    let back = false;
    for (let t = 0; t < 60_000 && !back; t += 50) { w.step(50); back = find(w, 1).mode === 'seated'; }
    expect(back).toBe(true);
    expect([find(w, 1).x, find(w, 1).y]).toEqual([chairs[0].x, chairs[0].y]);
  });

  it('a busy agent never leaves', () => {
    const w = new Wander(m, { rng: () => 0 });
    w.setBusy(new Set([1]));
    run(w, 120_000);
    expect(find(w, 1).mode).toBe('seated');
  });

  it('becoming busy sends an away agent back', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const away = w.walkers().find((a) => a.mode !== 'seated')!;
    expect(away.spotId).not.toBeNull();
    w.setBusy(new Set([away.agentId]));
    const now = find(w, away.agentId);
    expect([now.mode, now.spotId]).toEqual(['walking', null]);
    run(w, 30_000);
    const chair = chairs[m.desks.findIndex((d) => d.agentId === away.agentId)];
    const end = find(w, away.agentId);
    expect([end.mode, end.x, end.y]).toEqual(['seated', chair.x, chair.y]);
  });

  it('becoming busy while staying at a spot also sends them back', () => {
    const w = new Wander(m, { rng: () => 0 });
    let who = -1;
    for (let t = 0; t < 60_000 && who < 0; t += 50) { w.step(50); who = w.walkers().find((a) => a.mode === 'staying')?.agentId ?? -1; }
    expect(who).toBeGreaterThan(0);
    w.setBusy(new Set([who]));
    expect(find(w, who).mode).toBe('walking');
    run(w, 30_000);
    expect(find(w, who).mode).toBe('seated');
  });

  it('at most a third of idle agents are away', () => {
    const big = mapOf([1, 2, 3, 4, 5, 6]);
    const w = new Wander(big, { rng: () => 0 });
    run(w, 20_050);
    expect(w.walkers().filter((a) => a.mode !== 'seated')).toHaveLength(2);
  });

  it('a returning busy agent does not count toward the cap', () => {
    const big = mapOf([1, 2, 3, 4, 5, 6]);
    const w = new Wander(big, { rng: () => 0 });
    run(w, 20_050);
    const away = w.walkers().filter((a) => a.mode !== 'seated').map((a) => a.agentId);
    w.setBusy(new Set(away)); // both return; 4 idle left -> cap 2, so 2 more may leave
    run(w, 20_050);
    const idleAway = w.walkers().filter((a) => !away.includes(a.agentId) && a.mode !== 'seated');
    expect(idleAway).toHaveLength(2);
  });

  it('no two agents share a spot', () => {
    const big = mapOf([1, 2, 3, 4, 5, 6]);
    let s = 12345;
    const rng = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 2 ** 32; };
    const w = new Wander(big, { rng, timing: { waitMinMs: 100, waitMaxMs: 300, stayMinMs: 500, stayMaxMs: 1500 } });
    let sawAway = false;
    run(w, 600_000, () => {
      const ids = w.walkers().filter((a) => a.spotId !== null).map((a) => a.spotId);
      if (ids.length > 0) sawAway = true;
      expect(new Set(ids).size).toBe(ids.length);
    });
    expect(sawAway).toBe(true);
  });

  it('reduced motion keeps everyone seated', () => {
    const w = new Wander(m, { reducedMotion: true });
    run(w, 120_000);
    expect(w.walkers().every((a) => a.mode === 'seated')).toBe(true);
  });

  it('setReducedMotion(true) seats everyone and (false) resumes wandering', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    w.setReducedMotion(true);
    expect(w.walkers().every((a) => a.mode === 'seated')).toBe(true);
    run(w, 120_000);
    expect(w.walkers().every((a) => a.mode === 'seated')).toBe(true);
    w.setReducedMotion(false);
    run(w, 20_050);
    expect(w.walkers().some((a) => a.mode === 'walking')).toBe(true);
  });

  const withHire = mapOf([1, 2, 3, 9]);
  it('a new hire walks in from the lift', () => {
    const w = new Wander(m);
    w.setMap(withHire);
    const n = find(w, 9);
    expect([n.mode, Math.round(n.x), Math.round(n.y), n.spotId]).toEqual(['walking', withHire.lift.x, withHire.lift.y, null]);
    // Stop at the arrival: with a random wait, the agent may set off wandering again later in a long run.
    for (let t = 0; t < 30_000 && find(w, 9).mode !== 'seated'; t += 50) w.step(50);
    const chair = withHire.desks.find((d) => d.agentId === 9)!.chair;
    expect([find(w, 9).mode, find(w, 9).x, find(w, 9).y]).toEqual(['seated', chair.x, chair.y]);
  });

  it('a new hire is seated under reduced motion', () => {
    const w = new Wander(m, { reducedMotion: true });
    w.setMap(withHire);
    expect(find(w, 9).mode).toBe('seated');
  });

  it('a same-layout setMap changes nothing', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const before = JSON.stringify(w.walkers());
    w.setMap(mapOf([1, 2, 3]));
    expect(JSON.stringify(w.walkers())).toBe(before);
  });

  it('setMap reseats away walkers when the layout changes', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const away = w.walkers().find((a) => a.mode !== 'seated')!;
    const two = mapOf([3, 1, 2]); // desks reassigned: every chair moves
    w.setMap(two);
    const chair = two.desks.find((d) => d.agentId === away.agentId)!.chair;
    const now = find(w, away.agentId);
    expect([now.mode, now.x, now.y, now.spotId]).toEqual(['seated', chair.x, chair.y, null]);
  });

  it('firing frees the spot', () => {
    const w = new Wander(m, { rng: () => 0 }); // rng 0 always picks the first candidate: coffee
    run(w, 20_050);
    const first = w.walkers().find((a) => a.spotId === 'coffee')!;
    expect(first).toBeDefined();
    const without = mapOf([...[1, 2, 3].filter((id) => id !== first.agentId)]);
    w.setMap(without);
    run(w, 20_050);
    expect(w.walkers().some((a) => a.spotId === 'coffee')).toBe(true);
  });

  it('only candidate spots for the own division are used', () => {
    const w = new Wander(m, { rng: seq(0.99) });
    const seen = new Set<string>();
    run(w, 200_000, () => w.walkers().forEach((a) => a.spotId && seen.add(`${a.agentId}|${a.spotId}`)));
    expect(seen.size).toBeGreaterThan(0);
    for (const key of seen) {
      const [id, spot] = key.split('|');
      const s = m.spots.find((x) => x.id === spot)!;
      expect(s.division === null || s.division === m.division).toBe(true);
      expect(s.besideAgentId).not.toBe(Number(id));
    }
  });

  it('only picks spots on its own floor', () => {
    const floor = mapOf([1, 2, 3, 4, 5, 6]);
    const w = new Wander(floor, { rng: seq(0.1, 0.9, 0.5, 0.3), timing: FAST });
    const ids = new Set(floor.spots.map((s) => s.id));
    let saw = 0;
    run(w, 100_000, () => w.walkers().forEach((a) => { if (a.spotId) { saw++; expect(ids.has(a.spotId)).toBe(true); } }));
    expect(saw).toBeGreaterThan(0);
  });

  it('walks a new hire out of the lift', () => {
    const w = new Wander(m, { rng: seq(0.5) });
    w.setMap(withHire);
    const j = find(w, 9);
    expect([j.x, j.y]).toEqual([17, 0]);
    expect(j.mode).toBe('walking');
  });

  it('walks a leaver to the lift and then removes them', () => {
    const w = new Wander(m, { rng: seq(0.5) });
    w.setMap(mapOf([1, 2]));
    expect(w.leaving()).toBe(1);
    expect(w.walkers().some((x) => x.agentId === 3)).toBe(true);
    expect(find(w, 3).mode).toBe('walking');
    for (let i = 0; i < 200; i++) w.step(100);
    expect(w.leaving()).toBe(0);
    expect(w.walkers().some((x) => x.agentId === 3)).toBe(false);
  });

  it('a leaver ignores busy, takes no spot and does not count toward the cap', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const away = w.walkers().find((a) => a.spotId !== null)!;
    w.setMap(mapOf([1, 2, 3].filter((id) => id !== away.agentId)));
    expect(find(w, away.agentId)).toMatchObject({ mode: 'walking', spotId: null });
    w.setBusy(new Set([away.agentId]));
    expect(w.leaving()).toBe(1);
    expect(find(w, away.agentId).mode).toBe('walking');
  });

  it('removes a leaver at once with reduced motion', () => {
    const w = new Wander(m, { reducedMotion: true });
    w.setMap(mapOf([1, 2]));
    expect(w.leaving()).toBe(0);
    expect(w.walkers().some((x) => x.agentId === 3)).toBe(false);
  });

  it('walks the last agent out of an emptied floor', () => {
    const w = new Wander(m, { rng: seq(0.5) });
    w.setMap(emptyFloor(m));
    expect(w.leaving()).toBe(m.desks.length);
    for (let i = 0; i < 300; i++) w.step(100);
    expect(w.leaving()).toBe(0);
    expect(w.walkers()).toHaveLength(0);
  });

  it('unreachable spot is skipped', () => {
    const sealed = mapOf([1, 2, 3]);
    const { x, y } = sealed.spots.find((s) => s.id === 'coffee')!.at;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sealed.tiles[(y + dy) * sealed.width + (x + dx)] = 'wall';
    const w = new Wander(sealed, { rng: () => 0 }); // always picks coffee first
    run(w, 20_050);
    expect(w.walkers().every((a) => a.mode === 'seated')).toBe(true);
    run(w, 19_900); // new timers are 20 s after the first expiry
    expect(w.walkers().every((a) => a.mode === 'seated')).toBe(true);
  });

  it('step caps dt', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const a0 = w.walkers().find((a) => a.mode === 'walking')!;
    w.step(10_000);
    const a1 = find(w, a0.agentId);
    expect(Math.hypot(a1.x - a0.x, a1.y - a0.y)).toBeLessThanOrEqual(0.3 + 1e-9);
  });

  it('a non-finite dt is ignored', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const a0 = w.walkers().find((a) => a.mode === 'walking')!;
    for (const dt of [NaN, Infinity, -Infinity]) w.step(dt);
    const a1 = find(w, a0.agentId);
    expect([a1.x, a1.y]).toEqual([a0.x, a0.y]);
    expect(Number.isFinite(a1.x) && Number.isFinite(a1.y)).toBe(true);
    // The clock is not poisoned: the walk carries on.
    run(w, 500);
    expect(Number.isFinite(find(w, a0.agentId).x)).toBe(true);
    expect([find(w, a0.agentId).x, find(w, a0.agentId).y]).not.toEqual([a0.x, a0.y]);
  });

  it('facing follows the path in all four directions', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const id = w.walkers().find((a) => a.mode === 'walking')!.agentId;
    const seen = new Set<string>();
    let p = find(w, id);
    for (let i = 0; i < 4000 && (find(w, id).mode === 'walking' || seen.size === 0); i++) {
      w.step(10);
      const a = find(w, id);
      const dx = a.x - p.x, dy = a.y - p.y;
      if (a.mode === 'walking' && (dx !== 0 || dy !== 0)) {
        const want = Math.abs(dx) > 1e-9 ? (dx > 0 ? 'right' : 'left') : dy < 0 ? 'up' : 'down';
        // A step can cross a corner; only judge steps along one axis.
        if (Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9) expect(a.facing).toBe(want);
        seen.add(a.facing);
      }
      p = a;
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
  });

  it('every one of the four facings occurs on some walk', () => {
    const w = new Wander(mapOf([1, 2, 3, 4, 5, 6]), { rng: seq(0, 0.5, 0.99) });
    const seen = new Set<string>();
    for (let i = 0; i < 40_000; i++) {
      w.step(50);
      for (const a of w.walkers()) if (a.mode === 'walking') seen.add(a.facing);
    }
    expect([...seen].sort()).toEqual(['down', 'left', 'right', 'up']);
  });

  it('a seated walker faces its desk', () => {
    const w = new Wander(m);
    expect(w.walkers().map((a) => a.facing)).toEqual(m.desks.map((d) => d.facing));
  });

  describe('sitting and facing', () => {
    const draw = (w: Wander, id: number) => { const a = find(w, id); return [a.drawX, a.drawY]; };

    it('seats an agent at its desk seat, facing the desk', () => {
      const w = new Wander(m);
      expect([find(w, 1).facing, find(w, 1).sitting, ...draw(w, 1)]).toEqual(['down', false, 3, 2.55]);
      expect([find(w, 3).facing, ...draw(w, 3)]).toEqual(['up', 3, 5.45]);
    });

    // One agent: the candidates are the nine plan spots, and rng 0.25 picks the third, tv:0.
    const solo = mapOf([1]);
    const toTv = (): Wander => {
      const w = new Wander(solo, { rng: () => 0.25, timing: FAST_TIMING });
      for (let t = 0; t < 60_000 && find(w, 1).mode !== 'staying'; t += 50) w.step(50);
      return w;
    };

    it('sits on the sofa at the tv spot, facing the screen', () => {
      const w = toTv();
      const a = find(w, 1);
      expect([a.spotId, a.mode, a.sitting, a.facing, a.drawX, a.drawY]).toEqual(['tv:0', 'staying', true, 'up', 17.2, 12.4]);
    });

    it('stands up to walk back and is seated at its desk again', () => {
      const w = toTv();
      for (let t = 0; t < 60_000 && find(w, 1).mode !== 'seated'; t += 50) {
        w.step(50);
        const a = find(w, 1);
        if (a.mode === 'walking') {
          expect(a.sitting).toBe(false);
          expect([a.drawX, a.drawY]).toEqual([a.x + 0.5, a.y + 0.5]);
        }
      }
      expect([find(w, 1).mode, find(w, 1).facing, ...draw(w, 1)]).toEqual(['seated', 'down', 3, 2.55]);
    });

    it.each([
      ['the floor goes', () => emptyFloor(solo)],
      ['the agent is fired', () => mapOf([2])],
    ])('leaves the sofa for the lift when %s', (_, next) => {
      const w = toTv();
      w.setMap(next());
      let a = find(w, 1);
      expect([a.mode, a.sitting]).toEqual(['walking', false]);
      const one = () => w.walkers().find((x) => x.agentId === 1);
      for (let t = 0; t < 60_000 && one(); t += 50) {
        w.step(50);
        a = one() ?? a;
        expect(Number.isFinite(a.drawX) && Number.isFinite(a.drawY)).toBe(true);
        expect(a.drawX).toBeGreaterThanOrEqual(0);
        expect(a.drawY).toBeGreaterThanOrEqual(0);
        expect(a.drawX).toBeLessThanOrEqual(solo.width);
        expect(a.drawY).toBeLessThanOrEqual(solo.height);
      }
      expect(one()).toBeUndefined();
    });
  });
});


describe('generic wander spots', () => {
  it('a walker goes to a stand spot named for its place', () => {
    const base = mapOf([1]);
    const gong = { id: 'gong', kind: 'stand' as const, at: { x: 16, y: 4 }, facing: 'up' as const, sit: false, seat: null, division: base.division, besideAgentId: null };
    const only: FloorMap = { ...base, spots: [gong] };
    const w = new Wander(only, { rng: () => 0.5, timing: FAST_TIMING });
    for (let t = 0; t < 60_000 && find(w, 1).mode !== 'staying'; t += 50) w.step(50);
    expect([find(w, 1).spotId, find(w, 1).x, find(w, 1).y]).toEqual(['gong', 16, 4]);
  });
});
