import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextRun, type Automation, type Start } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, ValidationError } from '../../src/errors.js';
import type { AutomationFileRow } from '../../src/store/types.js';
import { DAILY, FILES, Harness } from './harness.js';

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
