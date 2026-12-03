import type { Department, HiredAgent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { layoutOffice, type OfficeMap } from '../src/office/layout';
import { NORMAL_TIMING, Wander, type WanderOptions } from '../src/office/wander';

const agent = (id: number): HiredAgent => ({
  id, rosterSlug: `slug-${id}`, division: 'x', nickname: `A${id}`, emoji: '🤖', color: '#888888', model: 'claude-haiku-5-5',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-01-01T00:00:00Z', firedAt: null,
  personaUpdateAvailable: false,
});
const dept = (division: string, order: number, ids: number[]): Department => ({
  division, label: division.toUpperCase(), color: '#123456', order, agentIds: ids,
});
const mapOf = (...rooms: number[][]): OfficeMap =>
  layoutOffice(rooms.map((ids, i) => dept(`d${i}`, i, ids)), rooms.flat().map(agent));
const m = mapOf([1, 2, 3]);
const chairs = m.rooms[0].desks.map((d) => d.chair);
const run = (w: Wander, ms: number, each?: () => void): void => {
  for (let t = 0; t < ms; t += 50) { w.step(50); each?.(); }
};
const find = (w: Wander, id: number) => w.walkers().find((a) => a.agentId === id)!;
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
    const chair = chairs[m.rooms[0].desks.findIndex((d) => d.agentId === away.agentId)];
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
  it('a new hire walks in from the entrance', () => {
    const w = new Wander(m);
    w.setMap(withHire);
    const n = find(w, 9);
    expect([n.mode, Math.round(n.x), Math.round(n.y), n.spotId]).toEqual(['walking', withHire.entrance.x, withHire.entrance.y, null]);
    // Stop at the arrival: with a random wait, the agent may set off wandering again later in a long run.
    for (let t = 0; t < 30_000 && find(w, 9).mode !== 'seated'; t += 50) w.step(50);
    const chair = withHire.rooms[0].desks.find((d) => d.agentId === 9)!.chair;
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
    const two = mapOf([1, 2, 3], [7]);
    w.setMap(two);
    const chair = two.rooms[0].desks.find((d) => d.agentId === away.agentId)!.chair;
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

  it('only candidate spots for the own room are used', () => {
    const two = mapOf([1, 2], [3, 4]);
    const w = new Wander(two, { rng: seq(0.99) });
    const seen = new Set<string>();
    run(w, 200_000, () => w.walkers().forEach((a) => a.spotId && seen.add(`${a.agentId}|${a.spotId}`)));
    for (const key of seen) {
      const [id, spot] = key.split('|');
      const room = two.rooms.find((r) => r.desks.some((d) => d.agentId === Number(id)))!;
      const s = two.spots.find((x) => x.id === spot)!;
      expect(s.division === null || s.division === room.division).toBe(true);
      expect(s.besideAgentId).not.toBe(Number(id));
    }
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

  it('walking toggles frame every 150 ms and faces the step direction', () => {
    const o: WanderOptions = { rng: () => 0 };
    const w = new Wander(m, o);
    run(w, 20_000); // the agent starts walking on the step that reaches its timer
    w.step(50);
    const id = w.walkers().find((a) => a.mode === 'walking')!.agentId;
    const frames: number[] = [find(w, id).frame];
    for (let i = 0; i < 6; i++) { w.step(50); frames.push(find(w, id).frame); }
    // samples at 50, 100, ... 350 ms of walking: toggles at 150 and 300
    expect(frames).toEqual([0, 0, 1, 1, 1, 0, 0]);
    // chair 0 -> coffee at the far left: x decreases at some point, so facing is left; vertical steps keep it
    const faces = new Set<string>();
    for (let i = 0; i < 400; i++) { w.step(50); const a = find(w, id); if (a.mode === 'walking') faces.add(a.facing); }
    expect(faces.has('left') || faces.has('right')).toBe(true);
  });

  it('facing follows horizontal steps and is kept on vertical ones', () => {
    const w = new Wander(m, { rng: () => 0 });
    run(w, 20_050);
    const id = w.walkers().find((a) => a.mode === 'walking')!.agentId;
    let px = find(w, id).x;
    let facing = find(w, id).facing;
    for (let i = 0; i < 2000 && find(w, id).mode === 'walking'; i++) {
      w.step(50);
      const a = find(w, id);
      if (a.x < px - 1e-9) facing = 'left'; else if (a.x > px + 1e-9) facing = 'right';
      expect(a.facing).toBe(facing);
      px = a.x;
    }
  });
});
