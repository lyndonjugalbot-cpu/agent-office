import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FOLLOW_ONS_MAX, nextRun, type Automation, type AutomationRun, type Start } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, ValidationError } from '../../src/errors.js';
import type { AutomationFileRow } from '../../src/store/types.js';
import { DAILY, DONE, FILES, Harness } from './harness.js';

/** Runs once after the clock's next listing, before the check goes on: what can happen while a folder is being listed. */
const listed = vi.hoisted(() => ({ then: (): void => {} }));
vi.mock('../../src/automations/watched-folder.js', async (original) => {
  const real = await original<typeof import('../../src/automations/watched-folder.js')>();
  const list: typeof real.list = async (...a) => {
    const found = await real.list(...a);
    const { then } = listed;
    listed.then = () => {};
    then();
    return found;
  };
  return { ...real, list };
});

let h: Harness;
beforeEach(() => { h = new Harness(); });
afterEach(async () => { vi.restoreAllMocks(); await h.close(); });

const files = (o: Parameters<Harness['body']>[0] = {}): Automation => h.automations.create(h.body({ start: FILES, ...o }));
const inFolder = (folder: string): Start => ({ kind: 'files', folder, internet: false });
const rows = (id: number): AutomationFileRow[] => h.store.automationFiles.list(id);
/** Each record as `name`, or `name!` while it waits for a run. */
const seen = (id: number): string[] => rows(id).map((r) => `${r.name}${r.handled ? '' : '!'}`).sort();
const row = (id: number) => h.store.automations.get(id)!;
/** A file that the clock has seen and no run has had yet. */
const wait = (id: number, name: string): void => {
  h.drop(name);
  h.store.automationFiles.put(id, { name, size: 1, modifiedMs: 1, firstSeenAt: h.now.toISOString(), handled: false, runId: null, duringRun: false });
};
/** As after some runs, so a change that should start over can be seen to. */
const used = (id: number): void => {
  h.store.automations.update(id, { followOns: 3 });
  wait(id, 'waiting.txt');
  h.store.automationFiles.put(id, { name: 'had.txt', size: 1, modifiedMs: 1, firstSeenAt: h.now.toISOString(), handled: true, runId: 7, duringRun: true });
  h.drop('had.txt');
};

describe('saving an automation that starts from files (file triggers spec §5)', () => {
  it('created on: makes the folder, and leaves what is there alone', () => {
    h.drop('old.pdf');
    h.drop('.DS_Store');
    const a = files();
    expect(a).toMatchObject({ enabled: true, start: FILES, nextRunAt: null, waitingFiles: 0, problem: null });
    expect(seen(a.id)).toEqual(['old.pdf']);
    expect(rows(a.id)[0]).toMatchObject({ runId: null, duringRun: false, size: 1, firstSeenAt: h.now.toISOString() });
    expect(row(a.id)).toMatchObject({ filesPath: join(h.folder, 'Inbox'), followOns: 0 });

    const b = files({ start: inFolder('Clients/New') });
    expect(existsSync(join(h.folder, 'Clients', 'New'))).toBe(true);
    expect(seen(b.id)).toEqual([]);
  });
  it('created off: makes the folder and records nothing', () => {
    h.drop('old.pdf');
    const a = files({ enabled: false });
    expect(a).toMatchObject({ enabled: false, nextRunAt: null, waitingFiles: 0 });
    expect(seen(a.id)).toEqual([]);
    expect(row(a.id).filesPath).toBe(join(h.folder, 'Inbox'));
    const b = files({ enabled: false, start: inFolder('Later') });
    expect(existsSync(join(h.folder, 'Later'))).toBe(true);
    expect(row(b.id).followOns).toBe(0);
  });
  it('a schedule has no folder', () => {
    const a = h.automations.create(h.body());
    expect(row(a.id).filesPath).toBeNull();
    expect(a.waitingFiles).toBe(0);
  });
  it('turned on: everything there now is left alone, and what runs had is remembered', () => {
    const { id } = files({ enabled: false });
    used(id);
    rmSync(join(h.folder, 'Inbox'), { recursive: true }); // it is made again
    for (const n of ['had.txt', 'waiting.txt', 'new.txt']) h.drop(n);
    expect(h.automations.edit(id, { enabled: true })).toMatchObject({ enabled: true, nextRunAt: null, waitingFiles: 0 });
    expect(seen(id)).toEqual(['had.txt', 'new.txt', 'waiting.txt']);
    expect(rows(id).find((r) => r.name === 'had.txt')!.runId).toBe(7);
    expect(row(id).followOns).toBe(0);
  });
  it('turned on: files that are gone are forgotten', () => {
    const { id } = files({ enabled: false });
    used(id);
    rmSync(join(h.folder, 'Inbox', 'had.txt'));
    h.automations.edit(id, { enabled: true });
    expect(seen(id)).toEqual(['waiting.txt']);
  });
  it('another folder while on: starts over there', () => {
    const { id } = files();
    used(id);
    mkdirSync(join(h.folder, 'Other'));
    writeFileSync(join(h.folder, 'Other', 'had.txt'), 'x'); // the same name, but another file
    expect(h.automations.edit(id, { start: inFolder('Other') })).toMatchObject({ start: inFolder('Other'), waitingFiles: 0, nextRunAt: null });
    expect(seen(id)).toEqual(['had.txt']);
    expect(rows(id)[0]!.runId).toBeNull();
    expect(row(id)).toMatchObject({ filesPath: join(h.folder, 'Other'), followOns: 0 });
  });
  it('another project while on: starts over there', () => {
    const { id } = files();
    used(id);
    const folderPath = join(h.base, 'second');
    mkdirSync(folderPath);
    const projectId = h.store.projects.insert({ name: 'Q', folderPath, brief: '', createdAt: h.now.toISOString() }).id;
    h.automations.edit(id, { steps: [{ agentId: h.agents[0]!, projectId, instructions: 'x' }] });
    expect(existsSync(join(folderPath, 'Inbox'))).toBe(true);
    expect(seen(id)).toEqual([]);
    expect(row(id)).toMatchObject({ filesPath: join(folderPath, 'Inbox'), followOns: 0 });
  });
  it('another folder while off: forgets the files of the old one', () => {
    const { id } = files({ enabled: false });
    used(id);
    h.automations.edit(id, { start: inFolder('Other') });
    expect(existsSync(join(h.folder, 'Other'))).toBe(true);
    expect(seen(id)).toEqual([]);
    expect(row(id)).toMatchObject({ filesPath: join(h.folder, 'Other'), followOns: 0, enabled: false });
  });
  it('from a schedule to files: no next run, and the files there are left alone', () => {
    h.drop('old.pdf');
    const { id } = h.automations.create(h.body());
    expect(row(id).nextRunAt).not.toBeNull();
    expect(h.automations.edit(id, { start: FILES })).toMatchObject({ enabled: true, start: FILES, nextRunAt: null });
    expect(seen(id)).toEqual(['old.pdf']);
    expect(row(id).filesPath).toBe(join(h.folder, 'Inbox'));
  });
  it('from files to a schedule: forgets the files, and the next run counts from now', () => {
    const { id } = files();
    used(id);
    expect(h.automations.edit(id, { start: DAILY })).toMatchObject({ start: DAILY, waitingFiles: 0, nextRunAt: nextRun(DAILY, h.now).toISOString() });
    expect(rows(id)).toEqual([]);
    expect(row(id)).toMatchObject({ filesPath: null, followOns: 0 });

    const off = files({ enabled: false });
    used(off.id);
    expect(h.automations.edit(off.id, { start: DAILY }).nextRunAt).toBeNull();
    expect(rows(off.id)).toEqual([]);
  });
  it('a change of name, agent, instructions or internet leaves waiting files waiting', () => {
    const { id } = files();
    used(id);
    const before = rows(id);
    h.automations.edit(id, { name: 'Invoices' });
    h.automations.edit(id, { steps: [{ agentId: h.agents[1]!, projectId: h.projectId, instructions: 'Other words' }] });
    expect(h.automations.edit(id, { start: { ...FILES, internet: true } as Start })).toMatchObject({ waitingFiles: 1, nextRunAt: null, start: { internet: true } });
    expect(rows(id)).toEqual(before);
    expect(row(id).followOns).toBe(3);
  });
  it('turned off: keeps its records, and says nothing of waiting files', () => {
    const { id } = files();
    used(id);
    const before = rows(id);
    expect(h.automations.edit(id, { enabled: false })).toMatchObject({ enabled: false, waitingFiles: 0, nextRunAt: null });
    expect(rows(id)).toEqual(before);
    expect(row(id).followOns).toBe(3);
  });
  it('deleted: its records go', () => {
    const { id } = files();
    used(id);
    h.automations.remove(id);
    expect(rows(id)).toEqual([]);
    expect(existsSync(join(h.folder, 'Inbox', 'waiting.txt'))).toBe(true);
  });
  it('two automations on one folder each keep their own records', () => {
    const [a, b] = [files(), files()];
    wait(a.id, 'x.txt');
    expect([seen(a.id), seen(b.id)]).toEqual([['x.txt!'], []]);
  });
});

describe('a folder that cannot be used', () => {
  const projectGone = (): void => renameSync(h.folder, join(h.base, 'away'));
  const refusal = (run: () => unknown): Error => {
    try { run(); } catch (e) { return e as Error; }
    throw new Error('it was not refused');
  };

  it('a missing project folder refuses to save or turn on, and is never made', () => {
    const { id } = files({ enabled: false });
    projectGone();
    for (const run of [() => files(), () => files({ enabled: false }), () => h.automations.edit(id, { enabled: true }), () => h.automations.edit(id, { start: inFolder('Other') })]) {
      const e = refusal(run);
      expect(e).toBeInstanceOf(ConflictError);
      expect(e.message).toBe('Project folder not found');
    }
    expect(existsSync(h.folder)).toBe(false);
    expect(h.automations.list()).toHaveLength(1);
    expect(h.automations.list()[0]).toMatchObject({ enabled: false, start: FILES });
    mkdirSync(h.folder); // for the clean-up
  });
  it.skipIf(process.getuid?.() === 0)('one that cannot be read refuses to turn on: later every old file would look new', () => {
    const { id } = files({ enabled: false });
    chmodSync(join(h.folder, 'Inbox'), 0o000);
    const e = refusal(() => h.automations.edit(id, { enabled: true, name: 'New name' }));
    chmodSync(join(h.folder, 'Inbox'), 0o755);
    expect(e).toBeInstanceOf(ConflictError);
    expect(e.message).toBe("The folder Inbox can't be read.");
    expect(h.automations.list()[0]).toMatchObject({ enabled: false, name: 'Daily report' });
  });
  it('one that leads outside the project is refused, and changes nothing', () => {
    const { id } = files();
    used(id);
    const before = [row(id), rows(id)];
    mkdirSync(join(h.base, 'outside'));
    symlinkSync(join(h.base, 'outside'), join(h.folder, 'Link'));
    const e = refusal(() => h.automations.edit(id, { start: inFolder('Link'), name: 'New name' }));
    expect(e).toBeInstanceOf(ValidationError);
    expect(e.message).toBe('The folder must be inside the project.');
    expect([row(id), rows(id)]).toEqual(before);
  });
  it('a new name, and turning it off, work while the project folder is missing', () => {
    const { id } = files();
    wait(id, 'x.txt');
    projectGone();
    expect(h.automations.edit(id, { name: 'Invoices' })).toMatchObject({ name: 'Invoices', enabled: true, waitingFiles: 1 });
    expect(h.automations.edit(id, { enabled: false }).enabled).toBe(false);
    expect(seen(id)).toEqual(['x.txt!']);
    mkdirSync(h.folder);
  });
});

const CHECK_MS = 30_000;
/** The clock's next check, 30 seconds on. */
const check = async (...ids: number[]): Promise<void> => {
  h.now = new Date(h.now.getTime() + CHECK_MS);
  for (const id of ids) await h.automations.checkFiles(id);
};
const runs = (id: number): AutomationRun[] => h.automations.runs(id);
const view = (id: number): Automation => h.automations.list().find((a) => a.id === id)!;
const drops = (...names: string[]): void => { for (const n of names) h.drop(n); };
const numbered = (n: number, prefix = 'f'): string[] => Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(3, '0')}.txt`);
/** Ends the run that is working, a few seconds after the last check. */
const endRun = async (id: number): Promise<void> => {
  h.now = new Date(h.now.getTime() + 5_000);
  const task = h.task(id);
  h.sched.stop(task.id);
  await h.ended(task.id);
};
/** Has the clock see the files and start a run with them. */
const started = async (id: number, ...names: string[]): Promise<void> => {
  const before = runs(id).length;
  drops(...names);
  await check(id);
  await check(id);
  expect(runs(id)).toHaveLength(before + 1);
};

describe('starting a run when files arrive (file triggers spec §6)', () => {
  it('one run for one drop, once the files have stopped changing', async () => {
    h.drop('old.pdf');
    const { id } = files();
    await check(id);
    expect(view(id).waitingFiles).toBe(0);
    drops('b.pdf', 'a.pdf', 'c.pdf');
    await check(id);
    expect(runs(id)).toEqual([]);
    expect(view(id).waitingFiles).toBe(3);
    await check(id);
    expect(runs(id)).toMatchObject([{ trigger: 'files', files: ['a.pdf', 'b.pdf', 'c.pdf'], status: 'working', skipReason: null }]);
    expect(runs(id)[0]!.dueAt).toBe(runs(id)[0]!.createdAt); // never shown as late
    const stored = h.store.automationRuns.latest(id)!;
    expect(stored).toMatchObject({ internet: false, unattended: true });
    expect(JSON.parse(stored.filesJson!)).toEqual({ folder: 'Inbox', names: ['a.pdf', 'b.pdf', 'c.pdf'] });
    expect(h.calls[0]!.offline).toBe(true);
    expect(view(id)).toMatchObject({ waitingFiles: 0, enabled: true, nextRunAt: null, problem: null });
    expect(rows(id).filter((r) => r.runId === stored.id).map((r) => r.name)).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    await endRun(id);
    await check(id);
    await check(id);
    expect(runs(id)).toHaveLength(1);
  });
  it('tells every client when files wait and when they no longer do, and not otherwise', async () => {
    const { id } = files();
    const told = (): number[] => h.events.flatMap((e) => (e.type === 'automation.updated' ? [e.automations[0]!.waitingFiles] : []));
    h.events.length = 0;
    await check(id);
    await check(id);
    expect(told()).toEqual([]);
    h.drop('a.pdf');
    await check(id);
    expect(told()).toEqual([1]);
    await check(id);
    expect(told().at(-1)).toBe(0);
  });
  it('goes online only when the automation may', async () => {
    const { id } = files({ start: { ...FILES, internet: true } as Start });
    await started(id, 'a.pdf');
    expect(h.store.automationRuns.latest(id)!.internet).toBe(true);
    expect(h.calls[0]!.offline).toBeUndefined();
  });
  it('a multi-step automation starts its first step, with one run for the files', async () => {
    const step = { projectId: h.projectId, instructions: 'x' };
    const { id } = files({ steps: [{ ...step, agentId: h.agents[0]! }, { ...step, agentId: h.agents[1]! }] });
    await started(id, 'a.pdf');
    await h.until(() => h.calls.length === 1);
    expect(runs(id)[0]).toMatchObject({ files: ['a.pdf'], jobStatus: 'running' });
  });
  it('a file still being copied holds its drop back, but not for more than 10 minutes', async () => {
    const { id } = files();
    drops('a.pdf', 'movie.mov');
    await check(id);
    for (let size = 2; size <= 20; size++) { // 19 checks: 9.5 minutes after it was first seen
      h.drop('movie.mov', 'x'.repeat(size));
      await check(id);
      expect(runs(id)).toEqual([]);
    }
    h.drop('movie.mov', 'x'.repeat(21));
    await check(id);
    expect(runs(id)).toMatchObject([{ files: ['a.pdf'] }]);
    expect(seen(id)).toEqual(['a.pdf', 'movie.mov!']);
  });
  it.skipIf(process.getuid?.() === 0)('a file that cannot be opened yet is not ready', async () => {
    const { id } = files();
    h.drop('a.pdf');
    chmodSync(join(h.folder, 'Inbox', 'a.pdf'), 0o000);
    await check(id);
    await check(id);
    expect(runs(id)).toEqual([]);
    chmodSync(join(h.folder, 'Inbox', 'a.pdf'), 0o644);
    await check(id);
    expect(runs(id)).toHaveLength(1);
  });
  it('files dropped during a run wait for it to end, and no run is recorded as skipped', async () => {
    const { id } = files();
    await started(id, 'a.pdf');
    drops('b.pdf', 'c.pdf');
    for (let i = 0; i < 4; i++) await check(id);
    expect(runs(id)).toHaveLength(1);
    expect(view(id)).toMatchObject({ waitingFiles: 2, problem: null });
    await endRun(id);
    await check(id);
    expect(runs(id)).toMatchObject([{ files: ['b.pdf', 'c.pdf'], skipReason: null }, { files: ['a.pdf'] }]);
  });
  it('says why files wait when the earlier run waits for something', async () => {
    h.signedIn = false; // the run can't get its turn
    const { id } = files();
    await started(id, 'a.pdf');
    h.drop('b.pdf');
    await check(id);
    expect(view(id).problem).toBe('Files are waiting because an earlier run is still waiting to start.');
    const task = h.task(id);
    h.store.tasks.update(task.id, { status: 'waiting_for_you' });
    expect(view(id).problem).toBe('Files are waiting because an earlier run is waiting for you.');
    h.store.tasks.update(task.id, { status: 'waiting_for_plan' });
    expect(view(id).problem).toBe('Files are waiting because an earlier run is waiting for your plan to reset.');
    h.store.tasks.update(task.id, { status: 'queued' });
  });
  it('60 files take two runs, and the second is not a follow-on', async () => {
    const { id } = files();
    await started(id, ...numbered(60));
    expect(runs(id)[0]!.files).toEqual(numbered(60).slice(0, 50));
    expect(view(id).waitingFiles).toBe(10);
    await endRun(id);
    await check(id);
    expect(runs(id)[0]!.files).toEqual(numbered(60).slice(50));
    expect(row(id).followOns).toBe(0);
  });
  it('a file changed or replaced under its name starts nothing; one that left and came back does', async () => {
    h.drop('old.pdf');
    const { id } = files();
    h.drop('old.pdf', 'changed');
    await check(id);
    await check(id);
    rmSync(join(h.folder, 'Inbox', 'old.pdf'));
    h.drop('old.pdf', 'replaced between two checks');
    await check(id);
    await check(id);
    expect(runs(id)).toEqual([]);
    rmSync(join(h.folder, 'Inbox', 'old.pdf'));
    await check(id);
    expect(seen(id)).toEqual([]);
    await started(id, 'old.pdf');
  });
  it('checks nothing for a schedule, for one that is off or for one that is deleted', async () => {
    const off = files({ enabled: false });
    const gone = files();
    const timed = h.automations.create(h.body());
    h.automations.remove(gone.id);
    h.drop('a.pdf');
    await check(off.id, gone.id, timed.id, 99);
    await check(off.id, gone.id, timed.id, 99);
    for (const { id } of [off, gone, timed]) expect(rows(id)).toEqual([]);
    expect(h.calls).toEqual([]);
  });
  it('an agent that left turns it off', async () => {
    const { id } = files();
    h.store.agents.update(h.agents[0]!, { firedAt: h.now.toISOString() }); // without the event that would do it first
    await check(id);
    expect(view(id)).toMatchObject({ enabled: false, offReason: 'agent_fired', waitingFiles: 0 });
  });
  it("a run that couldn't start keeps its files handled and isn't tried again", async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id } = files();
    vi.spyOn(h.sched, 'create').mockImplementation(() => { throw new Error('disk full'); });
    await started(id, 'a.pdf');
    expect(runs(id)).toMatchObject([{ skipReason: 'could_not_start', files: ['a.pdf'], taskId: null }]);
    expect(view(id)).toMatchObject({ problem: "The last run couldn't start.", waitingFiles: 0 });
    await check(id);
    await check(id);
    expect(runs(id)).toHaveLength(1);
    await started(id, 'b.pdf'); // its own line, or the history would not say which files it was for
    expect(runs(id).map((r) => r.files)).toEqual([['b.pdf'], ['a.pdf']]);
    expect(errors).toHaveBeenCalled();
  });
  it('turning it off stops a run for files that has not started', async () => {
    h.signedIn = false;
    const { id } = files();
    await started(id, 'a.pdf');
    expect(h.task(id).status).toBe('queued');
    h.automations.edit(id, { enabled: false });
    expect(h.task(id).status).toBe('stopped');
  });
});

describe('after a restart', () => {
  it('picks up files dropped while the app was closed', async () => {
    const { id } = files();
    await check(id);
    await h.restart();
    await started(id, 'a.pdf');
    expect(runs(id)[0]!.files).toEqual(['a.pdf']);
  });
  it('files dropped during the last session are not taken for ones from a run', async () => {
    const { id } = files();
    await started(id, 'a.pdf');
    h.drop('b.pdf');
    await h.restart(); // its run is interrupted now
    await check(id);
    expect(rows(id).find((r) => r.name === 'b.pdf')!.duringRun).toBe(false);
  });
});

describe('a folder that goes away (Review Focus 1)', () => {
  it('its drive unplugged and back: nothing starts, and waiting files still wait', async () => {
    h.drop('old.pdf');
    const { id } = files();
    h.drop('new.pdf');
    await check(id);
    const before = rows(id);
    const away = join(h.base, 'away');
    renameSync(h.folder, away);
    await check(id);
    await check(id);
    expect(view(id)).toMatchObject({ problem: "The project folder wasn't found. Files will be picked up when it's back.", waitingFiles: 1, enabled: true });
    expect(rows(id)).toEqual(before);
    renameSync(away, h.folder);
    h.signedIn = false;
    await check(id);
    expect(view(id).problem).toBeNull();
    expect(runs(id)).toMatchObject([{ files: ['new.pdf'] }]); // the one that was waiting, and nothing else
    await check(id);
    expect(runs(id)).toHaveLength(1);
  });
  it('the folder itself deleted: says so until it is back, and remembers its files', async () => {
    h.drop('old.pdf');
    const { id } = files();
    const inbox = join(h.folder, 'Inbox');
    renameSync(inbox, join(h.folder, 'Elsewhere'));
    h.events.length = 0;
    await check(id);
    await check(id);
    expect(view(id).problem).toBe("The folder Inbox wasn't found in the project. Turn this off and on to create it again, or choose another.");
    expect(h.events.filter((e) => e.type === 'automation.updated')).toHaveLength(1);
    expect(seen(id)).toEqual(['old.pdf']);
    renameSync(join(h.folder, 'Elsewhere'), inbox);
    await check(id);
    await check(id);
    expect(view(id).problem).toBeNull();
    expect(runs(id)).toEqual([]);
  });
  it('turning it off and on makes the folder again and clears the problem', async () => {
    const { id } = files();
    rmSync(join(h.folder, 'Inbox'), { recursive: true });
    await check(id);
    expect(view(id).problem).toContain("wasn't found");
    expect(h.automations.edit(id, { enabled: false }).problem).toBeNull();
    expect(h.automations.edit(id, { enabled: true }).problem).toBeNull();
    expect(existsSync(join(h.folder, 'Inbox'))).toBe(true);
  });
  it('a project given another folder: everything there is left alone', async () => {
    const { id } = files();
    wait(id, 'waiting.txt');
    const second = join(h.base, 'second');
    mkdirSync(join(second, 'Inbox'), { recursive: true });
    for (const n of ['one.pdf', 'two.pdf']) writeFileSync(join(second, 'Inbox', n), 'x');
    h.store.projects.update(h.projectId, { folderPath: second });
    await check(id);
    await check(id);
    expect(runs(id)).toEqual([]);
    expect(seen(id)).toEqual(['one.pdf', 'two.pdf']);
    expect(row(id).filesPath).toBe(join(second, 'Inbox'));
    writeFileSync(join(second, 'Inbox', 'three.pdf'), 'x');
    await check(id);
    await check(id);
    expect(runs(id)).toMatchObject([{ files: ['three.pdf'] }]);
  });
});

describe('a change while the folder is being listed (Review Focus 3)', () => {
  /** A file is ready, and `change` happens during the check that would start its run. */
  const during = async (change: (id: number) => void): Promise<number> => {
    const { id } = files();
    h.drop('a.pdf');
    await check(id);
    listed.then = () => change(id);
    await check(id);
    return id;
  };
  it('turned off: no run', async () => {
    const id = await during((i) => h.automations.edit(i, { enabled: false }));
    expect(runs(id)).toEqual([]);
  });
  it('given another folder: no run, and none of the old folder\'s files', async () => {
    const id = await during((i) => h.automations.edit(i, { start: inFolder('Other') }));
    expect([runs(id), rows(id)]).toEqual([[], []]);
  });
  it('deleted: no run and no records', async () => {
    const id = await during((i) => h.automations.remove(i));
    expect(rows(id)).toEqual([]);
    expect(h.calls).toEqual([]);
  });
  it('turned off and on again: a file that came meanwhile is left alone, as the owner was told', async () => {
    const id = await during((i) => {
      h.drop('meanwhile.pdf'); // not in the listing that has just ended
      h.automations.edit(i, { enabled: false });
      h.automations.edit(i, { enabled: true });
    });
    await check(id);
    await check(id);
    expect(runs(id)).toEqual([]);
    expect(seen(id)).toEqual(['a.pdf', 'meanwhile.pdf']);
  });
  it('its files given to another run: they stay handled', async () => {
    const id = await during((i) => {
      const r = rows(i)[0]!;
      h.store.automationFiles.put(i, { ...r, handled: true, runId: 5 });
    });
    expect(runs(id)).toEqual([]);
    expect(rows(id)).toMatchObject([{ name: 'a.pdf', handled: true, runId: 5 }]);
  });
  it('the app closing: nothing more is read or started', async () => {
    const id = await during(() => h.automations.dispose());
    expect(runs(id)).toEqual([]);
    expect(seen(id)).toEqual(['a.pdf!']);
  });
  it('a second check at the same time does nothing', async () => {
    const { id } = files();
    h.drop('a.pdf');
    await check(id);
    h.now = new Date(h.now.getTime() + CHECK_MS);
    await Promise.all([h.automations.checkFiles(id), h.automations.checkFiles(id)]);
    expect(runs(id)).toHaveLength(1);
  });
});

describe('no endless loops (file triggers spec §8.3)', () => {
  const LOOP = 'Turned off: five runs in a row started from files that appeared while a run was working. '
    + 'Make sure results are saved outside Inbox, then turn it on. Run now handles the files that are in the folder.';
  /** The run working now leaves a file in the folder and ends; then the clock sees it. */
  const feeds = async (id: number, name: string): Promise<void> => {
    h.drop(name);
    await endRun(id);
    await check(id);
    await check(id);
  };

  it('five runs in a row may start from what a run left; the sixth turns it off', async () => {
    const { id } = files();
    await started(id, 'mine.pdf');
    expect(row(id).followOns).toBe(0);
    for (let n = 1; n <= FOLLOW_ONS_MAX; n++) {
      await feeds(id, `made ${n}.txt`);
      expect(runs(id)[0]!.files).toEqual([`made ${n}.txt`]);
      expect(row(id).followOns).toBe(n);
    }
    await feeds(id, 'made 6.txt');
    expect(runs(id)).toHaveLength(1 + FOLLOW_ONS_MAX);
    expect(view(id)).toMatchObject({ enabled: false, offReason: 'file_loop', problem: LOOP, waitingFiles: 0 });
    await check(id);
    expect(runs(id)).toHaveLength(1 + FOLLOW_ONS_MAX);

    expect(h.automations.edit(id, { enabled: true })).toMatchObject({ enabled: true, offReason: null, problem: null });
    expect(row(id).followOns).toBe(0);
    await started(id, 'mine too.pdf');
  });
  it('switching one that was turned off to a schedule forgets the loop; a new name does not', () => {
    const { id } = files({ enabled: false });
    h.store.automations.update(id, { offReason: 'file_loop' });
    expect(h.automations.edit(id, { name: 'New name' })).toMatchObject({ offReason: 'file_loop', problem: LOOP });
    expect(h.automations.edit(id, { start: DAILY })).toMatchObject({ enabled: false, offReason: null, problem: null });
  });
  it('a drop made while nothing works sets the count back', async () => {
    const { id } = files();
    await started(id, 'mine.pdf');
    await feeds(id, 'made.txt');
    expect(row(id).followOns).toBe(1);
    await endRun(id);
    await check(id); // the last one that can have seen that run
    await started(id, 'mine too.pdf');
    expect(row(id).followOns).toBe(0);
  });
  it('one of the owner\'s files among them is enough to count as the owner\'s', async () => {
    const { id } = files();
    await started(id, 'mine.pdf');
    h.drop('made.txt');
    await endRun(id);
    await check(id);
    h.drop('mine too.pdf'); // no run works now
    await check(id);
    await check(id);
    expect(runs(id)[0]!.files).toEqual(['made.txt', 'mine too.pdf']);
    expect(row(id).followOns).toBe(0);
  });
  it('the owner\'s own task in the project does not count as a run', async () => {
    const { id } = files();
    await check(id);
    h.sched.create({ agentId: h.agents[1]!, projectId: h.projectId, instructions: 'mine' });
    await started(id, 'a.pdf');
    expect(rows(id)[0]!.duringRun).toBe(false);
  });
  it('two automations that feed each other stop too', async () => {
    const a = files();
    const b = files({ start: inFolder('Outbox') });
    await started(a.id, 'mine.pdf');
    let last = a.id;
    for (let n = 1; n <= 20; n++) {
      const next = last === a.id ? b.id : a.id;
      writeFileSync(join(h.folder, next === a.id ? 'Inbox' : 'Outbox', `made ${n}.txt`), 'x');
      await endRun(last);
      await check(a.id, b.id);
      await check(a.id, b.id);
      if (!view(next).enabled) break;
      last = next;
    }
    expect([view(a.id).enabled, view(b.id).enabled].sort()).toEqual([false, true]);
    const total = h.calls.length;
    for (let i = 0; i < 4; i++) await check(a.id, b.id);
    expect(h.calls).toHaveLength(total);
  });
});

describe('Run now (file triggers spec §6)', () => {
  const now = (id: number): AutomationRun => h.automations.runNow(id);
  const names = (id: number): string[] => runs(id)[0]!.files;

  it('takes the files as they are, on or off, also those that were left alone', async () => {
    drops('a.pdf', 'b.pdf');
    const on = files();
    expect(now(on.id)).toMatchObject({ trigger: 'manual', files: ['a.pdf', 'b.pdf'], skipReason: null });
    expect(h.store.automationRuns.latest(on.id)!.internet).toBe(false);
    expect(h.calls[0]!.offline).toBe(true);
    expect(h.calls[0]!.prompt).toContain('Files for this run, in the folder "Inbox":\n- "Inbox/a.pdf"\n- "Inbox/b.pdf"');
    await endRun(on.id);
    await check(on.id);
    await check(on.id);
    expect(runs(on.id)).toHaveLength(1);

    const off = files({ enabled: false, start: { ...FILES, internet: true } as Start });
    expect(now(off.id).files).toEqual(['a.pdf', 'b.pdf']);
    expect(h.store.automationRuns.latest(off.id)!.internet).toBe(true);
  });
  it('a waiting file goes with it, so the clock does not start a second run', async () => {
    const { id } = files();
    h.drop('a.pdf');
    await check(id);
    now(id);
    expect(view(id).waitingFiles).toBe(0);
    await endRun(id);
    await check(id);
    await check(id);
    expect(runs(id)).toHaveLength(1);
  });
  it('goes through a folder of 120 files in three presses', async () => {
    drops(...numbered(120));
    const { id } = files({ enabled: false });
    const had: string[] = [];
    for (let i = 0; i < 3; i++) {
      now(id);
      had.push(...names(id));
      await endRun(id);
    }
    expect(had).toHaveLength(150);
    expect(new Set(had).size).toBe(120);
    expect(had.slice(0, 120)).toEqual(numbered(120)); // every file once before any twice
  });
  it('leaves out a waiting file that is still changing, and says so when there is no other', async () => {
    const { id } = files();
    h.drop('movie.mov');
    await check(id);
    h.drop('movie.mov', 'more of it');
    expect(() => now(id)).toThrow(new ConflictError('The files in Inbox are still being copied. Try again in a moment.'));
    h.drop('a.pdf');
    now(id);
    expect(names(id)).toEqual(['a.pdf']);
    expect(seen(id)).toEqual(['a.pdf', 'movie.mov!']);
  });
  it('says when there is nothing to take, or no folder', () => {
    const { id } = files();
    h.drop('.DS_Store');
    expect(() => now(id)).toThrow(new ConflictError('There are no files in Inbox.'));
    rmSync(join(h.folder, 'Inbox'), { recursive: true });
    expect(() => now(id)).toThrow(new ConflictError("The folder Inbox wasn't found in the project."));
    renameSync(h.folder, join(h.base, 'away'));
    expect(() => now(id)).toThrow(new ConflictError('Project folder not found'));
    mkdirSync(h.folder);
    expect(runs(id)).toEqual([]);
  });
  it('is refused while a run is going', async () => {
    const { id } = files();
    await started(id, 'a.pdf');
    h.drop('b.pdf');
    expect(() => now(id)).toThrow(new ConflictError('This automation is still running'));
  });
  it('sets the count of follow-on runs back', () => {
    const { id } = files();
    h.drop('a.pdf');
    h.store.automations.update(id, { followOns: 4 });
    now(id);
    expect(row(id).followOns).toBe(0);
  });
  it('one that could not be created keeps its files handled and shows the error', async () => {
    const { id } = files();
    h.drop('a.pdf');
    vi.spyOn(h.sched, 'create').mockImplementationOnce(() => { throw new Error('disk full'); });
    expect(() => now(id)).toThrow('disk full');
    expect(runs(id)).toMatchObject([{ skipReason: 'could_not_start', files: ['a.pdf'] }]);
    await check(id);
    await check(id);
    expect(runs(id)).toHaveLength(1);
  });
  it('pressed while the folder is being listed: every file gets one run (Review Focus 3)', async () => {
    const { id } = files();
    h.drop('a.pdf');
    await check(id);
    listed.then = () => {
      h.drop('b.pdf'); // the clock's listing, which has just ended, doesn't have it
      now(id);
    };
    await check(id);
    expect(names(id)).toEqual(['a.pdf', 'b.pdf']);
    await endRun(id);
    for (let i = 0; i < 3; i++) await check(id);
    expect(runs(id)).toHaveLength(1);
    expect(seen(id)).toEqual(['a.pdf', 'b.pdf']);
  });
  it('tells every step which files the run is for', async () => {
    h.script(DONE, DONE);
    h.drop('a.pdf');
    const step = { projectId: h.projectId, instructions: 'Read them' };
    const { id } = files({ steps: [{ ...step, agentId: h.agents[0]! }, { ...step, agentId: h.agents[1]! }] });
    now(id);
    await h.until(() => h.calls.length === 2);
    const [first, second] = h.calls.map((c) => c.prompt) as [string, string];
    for (const p of [first, second]) expect(p).toContain('Files for this run, in the folder "Inbox":\n- "Inbox/a.pdf"\n\n');
    expect(first).not.toContain('An earlier step may have moved or changed them.');
    expect(second.trimEnd().endsWith('This run has no internet access.')).toBe(true); // after its handover
    expect(second).toContain('An earlier step may have moved or changed them.');
    expect(h.calls.map((c) => c.offline)).toEqual([true, true]);
  });
});
