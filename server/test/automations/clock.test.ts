import { rmSync } from 'node:fs';
import { SHARE_ENV, Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationClock, CLOCK_MS, SLEEP_GAP_MS, WAKE_FAILURE_MS, WAKE_PAUSE_MS } from '../../src/automations/clock.js';
import { DONE, FAIL, FILES, Harness, HOLD } from './harness.js';

let h: Harness;
let clock: AutomationClock;
const local = (day: number, hour: number, minute = 0, second = 0) => new Date(2026, 11, day, hour, minute, second);
const iso = (day: number, hour: number, minute = 0) => local(day, hour, minute).toISOString();
const view = (id: number) => h.automations.list().find((a) => a.id === id)!;
const runs = (id: number) => h.automations.runs(id);
const tickAt = (at: Date) => { h.now = at; clock.tick(); };
/** Lets `ms` pass with the clock ticking as it does in the app. */
const pass = (ms: number) => { for (let left = ms; left > 0; left -= CLOCK_MS) tickAt(new Date(h.now.getTime() + Math.min(left, CLOCK_MS))); };
const newClock = () => {
  clock?.stop();
  clock = new AutomationClock({ automations: h.automations, store: h.store, scheduler: h.sched, events: h.bus, now: () => h.now });
  clock.start();
};
const restart = async () => { await h.restart(); newClock(); };
const running = () => h.store.automationRuns;

beforeEach(() => {
  h = new Harness();
  newClock();
});
afterEach(async () => { vi.restoreAllMocks(); clock.stop(); await h.close(); });

it('has the agreed timings', () => expect([CLOCK_MS, SLEEP_GAP_MS, WAKE_PAUSE_MS, WAKE_FAILURE_MS]).toEqual([30_000, 90_000, 60_000, 300_000]));

describe('starting on time', () => {
  it('notices a new time zone without a restart', async () => {
    const before = process.env.TZ;
    // Another thread changes the process's zone: this one keeps the old zone, just as when the computer's zone changes.
    const move = (zone: string) => new Promise((done) => new Worker(`process.env.TZ = '${zone}'`, { eval: true, env: SHARE_ENV }).once('exit', done));
    try {
      process.env.TZ = 'America/New_York';
      const nine = new Date('2026-12-29T14:00:00.000Z');
      expect(nine.getHours()).toBe(9);
      await move('America/Los_Angeles');
      expect(nine.getHours()).toBe(9);
      clock.tick();
      expect(nine.getHours()).toBe(6);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
  it('starts a due automation once', () => {
    const { id } = h.automations.create(h.body());
    h.now = local(29, 8, 58);
    newClock();
    pass(90_000);
    expect(runs(id)).toHaveLength(0);
    tickAt(local(29, 9, 0, 10));
    expect(runs(id)).toMatchObject([{ trigger: 'schedule', dueAt: iso(29, 9), status: 'working' }]);
    tickAt(local(29, 9, 0, 40));
    expect(runs(id)).toHaveLength(1);
  });
  it('starts one late run after several missed ones', () => {
    const { id } = h.automations.create(h.body());
    tickAt(local(29, 8, 1));
    tickAt(local(32, 14)); // three days asleep: it notices the gap and pauses
    expect(runs(id)).toHaveLength(0);
    pass(WAKE_PAUSE_MS);
    expect(runs(id)).toMatchObject([{ trigger: 'schedule', dueAt: iso(29, 9), skipReason: null }]);
    expect(view(id).nextRunAt).toBe(iso(33, 9));
    pass(WAKE_PAUSE_MS);
    expect(runs(id)).toHaveLength(1);
  });
  it('waits a minute after the app starts', () => {
    const { id } = h.automations.create(h.body());
    h.now = local(29, 12);
    newClock();
    pass(WAKE_PAUSE_MS - CLOCK_MS);
    expect(runs(id)).toHaveLength(0);
    pass(CLOCK_MS);
    expect(runs(id)).toHaveLength(1);
  });
  it('a computer clock set back by hours does not stop it', () => {
    const { id } = h.automations.create(h.body());
    tickAt(local(29, 23)); // the clock was wrong when it woke
    tickAt(local(29, 8, 58));
    pass(3 * 60_000);
    expect(runs(id)).toHaveLength(1);
  });
  it('queues behind the owner\'s own task instead of skipping', () => {
    const own = h.sched.create({ agentId: h.agents[0]!, projectId: h.projectId, instructions: 'mine' });
    const { id } = h.automations.create(h.body());
    h.now = local(29, 9);
    newClock();
    pass(WAKE_PAUSE_MS);
    expect(h.store.tasks.get(own.id)!.status).toBe('working');
    expect(runs(id)).toMatchObject([{ status: 'queued', skipReason: null }]);
  });
  it('looks in watched folders last, never in the minute after a start or a wake', async () => {
    const order: string[] = [];
    vi.spyOn(h.automations, 'checkFiles').mockImplementation(async (id) => { order.push(`files ${id}`); });
    vi.spyOn(h.automations, 'fireDue').mockImplementation((id) => { order.push(`due ${id}`); });
    vi.spyOn(h.automations, 'startTask').mockImplementation((r) => { order.push(`broken ${r.automationId}`); });
    const watching = h.automations.create(h.body({ start: FILES }));
    const off = h.automations.create(h.body({ start: FILES, enabled: false }));
    const timed = h.automations.create(h.body());
    h.store.automationRuns.insert({
      automationId: timed.id, trigger: 'schedule', dueAt: iso(29, 7), createdAt: iso(29, 7), skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false,
    });
    h.now = local(29, 9);
    newClock();
    pass(WAKE_PAUSE_MS - CLOCK_MS);
    expect(order).toEqual([]);
    pass(CLOCK_MS);
    expect(order).toEqual([`broken ${timed.id}`, `due ${timed.id}`, `files ${watching.id}`]);
    order.length = 0;
    tickAt(local(29, 12)); // asleep for three hours
    pass(WAKE_PAUSE_MS - CLOCK_MS);
    expect(order).toEqual([]);
    pass(CLOCK_MS);
    expect(order).toContain(`files ${watching.id}`);
    expect(order).not.toContain(`files ${off.id}`);
  });
  it('a run for files that was recorded without its task is started once, with its files', async () => {
    const { id } = h.automations.create(h.body({ start: FILES }));
    h.store.automationRuns.insert({
      automationId: id, trigger: 'files', dueAt: iso(29, 8), createdAt: iso(29, 8), skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false,
      filesJson: '{"folder":"Inbox","names":["a.pdf"]}', internet: false,
    });
    await restart();
    pass(WAKE_PAUSE_MS * 2);
    expect(runs(id)).toMatchObject([{ trigger: 'files', files: ['a.pdf'], status: 'working' }]);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]!.offline).toBe(true);
  });
  it('runs two automations for one agent one after the other', async () => {
    h.script(DONE, DONE);
    const ids = ['a', 'b'].map((name) => h.automations.create(h.body({ name })).id);
    h.now = local(29, 9);
    newClock();
    pass(WAKE_PAUSE_MS);
    expect(ids.map((id) => runs(id)[0]!.status)).toEqual(['working', 'queued']);
    await h.until(() => ids.every((id) => runs(id)[0]!.status === 'done'));
  });
  it('one automation that breaks does not stop the others', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ids = [0, 1].map((agent) => h.automations.create(h.body({ agent })).id);
    h.store.automations.update(ids[0]!, { startJson: '{"kind":"never"}' });
    h.now = local(29, 9);
    newClock();
    pass(WAKE_PAUSE_MS);
    expect(running().latest(ids[1]!)).toMatchObject({ skipReason: null });
    expect(logged).toHaveBeenCalled();
    h.store.automations.update(ids[0]!, { startJson: '{"kind":"daily","time":"09:00"}' });
  });
  it('the interval ticks by itself, and stop ends it', async () => {
    const { id } = h.automations.create(h.body());
    clock.stop();
    h.now = local(29, 9);
    clock = new AutomationClock({ automations: h.automations, store: h.store, scheduler: h.sched, events: h.bus, now: () => h.now, tickMs: 2, pauseMs: 0 });
    const size = h.bus.size;
    clock.start();
    await h.until(() => runs(id).length === 1);
    clock.stop();
    expect(h.bus.size).toBe(size);
    h.now = local(30, 9);
    await new Promise((r) => setTimeout(r, 20));
    expect(runs(id)).toHaveLength(1);
  });
});

describe('after a restart', () => {
  it('an interrupted run resumes once, after the pause', async () => {
    const { id } = h.automations.create(h.body());
    const { taskId } = h.automations.runNow(id);
    await restart();
    expect(runs(id)[0]!.status).toBe('interrupted');
    pass(WAKE_PAUSE_MS - CLOCK_MS);
    expect(runs(id)[0]!.status).toBe('interrupted');
    pass(CLOCK_MS);
    expect(runs(id)).toMatchObject([{ status: 'working', taskId }]);
    expect(running().latest(id)!.resumed).toBe(true);
    await restart();
    pass(2 * WAKE_PAUSE_MS);
    expect(runs(id)[0]!.status).toBe('interrupted');
  });
  it('resumes behind runs that were only skipped', async () => {
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    h.now = local(29, 9);
    h.automations.fireDue(id);
    expect(runs(id)[0]!.skipReason).toBe('still_running');
    await restart();
    pass(WAKE_PAUSE_MS);
    expect(h.task(id).status).toBe('working');
  });
  it.each<[string, (id: number) => void]>([
    ['the owner took it over', (id) => h.automations.takeOver(h.task(id).id)],
    ['its automation was deleted', (id) => h.store.automations.update(id, { deletedAt: iso(29, 8) })],
    ['a newer run exists', (id) => {
      const run = h.store.automationRuns.insert({ ...running().latest(id)!, resumed: false });
      h.store.tasks.insert({ ...h.task(id), status: 'done', automationRunId: run.id });
    }],
  ])('does not resume when %s', async (_name, change) => {
    const { id } = h.automations.create(h.body());
    const { taskId } = h.automations.runNow(id);
    change(id);
    await restart();
    pass(2 * WAKE_PAUSE_MS);
    expect(h.store.tasks.get(taskId!)!.status).toBe('interrupted');
  });
  it('a scheduled run does not resume when its automation was turned off; one started by hand does', async () => {
    const scheduled = h.automations.create(h.body()).id;
    const manual = h.automations.create(h.body({ agent: 1 })).id;
    h.now = local(29, 9);
    h.automations.fireDue(scheduled);
    h.automations.runNow(manual);
    for (const id of [scheduled, manual]) h.automations.edit(id, { enabled: false });
    await restart();
    pass(WAKE_PAUSE_MS);
    expect(h.task(scheduled).status).toBe('interrupted');
    expect(h.task(manual).status).toBe('working');
  });
  it('resumes before it starts what is due, which is then skipped', async () => {
    const { id } = h.automations.create(h.body());
    const { taskId } = h.automations.runNow(id);
    await restart();
    h.now = local(29, 9);
    pass(WAKE_PAUSE_MS);
    pass(WAKE_PAUSE_MS);
    expect(runs(id)).toMatchObject([{ skipReason: 'still_running', skipCount: 1 }, { taskId, status: 'working' }]);
  });
  it('a run recorded without its task gets one, unless its automation is off', async () => {
    const on = h.automations.create(h.body()).id;
    const off = h.automations.create(h.body({ enabled: false, agent: 1 })).id;
    const row = { trigger: 'schedule', dueAt: iso(29, 7), createdAt: iso(29, 7), skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false } as const;
    for (const automationId of [on, off]) h.store.automationRuns.insert({ ...row, automationId });
    await restart();
    pass(WAKE_PAUSE_MS);
    expect(runs(on)).toMatchObject([{ dueAt: iso(29, 7), status: 'working' }]);
    expect(runs(off)).toMatchObject([{ taskId: null }]);
  });
  it('a resume that is refused leaves the task as it was, and the rest still runs', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id } = h.automations.create(h.body());
    const other = h.automations.create(h.body({ agent: 1 })).id;
    const { taskId } = h.automations.runNow(id);
    await restart();
    // Its agent left without the automation hearing of it, so the scheduler refuses the resume.
    h.store.agents.update(h.agents[0]!, { firedAt: iso(29, 8) });
    h.now = local(29, 9);
    pass(2 * WAKE_PAUSE_MS);
    expect(h.store.tasks.get(taskId!)).toMatchObject({ status: 'interrupted' });
    expect(runs(other)).toHaveLength(1);
  });
});

describe('a run that fails while the network may not be back', () => {
  const failAfter = async (ms: number): Promise<number> => {
    h.script(FAIL, HOLD);
    const { id } = h.automations.create(h.body());
    pass(ms);
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    expect(h.task(id).status).toBe('failed');
    return id;
  };

  it('resumes a minute later when it fails 4 minutes after the app started', async () => {
    const id = await failAfter(4 * 60_000);
    pass(WAKE_PAUSE_MS - CLOCK_MS);
    expect(h.task(id).status).toBe('failed');
    pass(CLOCK_MS);
    expect(h.task(id).status).toBe('working');
    expect(running().latest(id)!.resumed).toBe(true);
  });
  it('stays failed at 6 minutes', async () => {
    const id = await failAfter(6 * 60_000);
    pass(3 * WAKE_PAUSE_MS);
    expect(h.task(id).status).toBe('failed');
  });
  it('resumes only once', async () => {
    h.script(FAIL, FAIL, HOLD);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    pass(WAKE_PAUSE_MS);
    await h.ended(h.task(id).id);
    pass(2 * WAKE_PAUSE_MS);
    expect(h.task(id).status).toBe('failed');
  });
  it('counts a failure that arrives before the first check after a wake', async () => {
    pass(10 * 60_000);
    h.script([{ tool: 'Bash', input: { command: 'npm install left-pad' } }, ...FAIL], HOLD);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    await h.until(() => h.approvals.pending().length === 1);
    h.now = new Date(h.now.getTime() + 8 * 3_600_000); // asleep for 8 hours, no tick yet
    h.approvals.resolve(h.approvals.pending()[0]!.id, 'approve'); // the script then fails
    await h.ended(h.task(id).id);
    expect(h.task(id).status).toBe('failed');
    pass(WAKE_PAUSE_MS + CLOCK_MS);
    expect(h.task(id).status).toBe('working');
  });
  it('leaves the owner\'s own failed task alone', async () => {
    h.script(FAIL);
    const own = h.sched.create({ agentId: h.agents[0]!, projectId: h.projectId, instructions: 'mine' });
    await h.ended(own.id);
    pass(3 * WAKE_PAUSE_MS);
    expect(h.store.tasks.get(own.id)!.status).toBe('failed');
  });
  it('does not resume when the owner resumed it first', async () => {
    const id = await failAfter(60_000);
    h.automations.takeOver(h.task(id).id);
    pass(2 * WAKE_PAUSE_MS);
    expect(h.task(id).status).toBe('failed');
  });
  it('a folder that is still missing fails it again, once', async () => {
    const id = await failAfter(60_000);
    rmSync(h.folder, { recursive: true });
    pass(3 * WAKE_PAUSE_MS);
    expect(h.task(id)).toMatchObject({ status: 'failed', error: 'Project folder not found.' });
  });
});
