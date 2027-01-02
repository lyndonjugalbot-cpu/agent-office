import { mkdirSync, rmSync } from 'node:fs';
import { nextRun, type Schedule } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESULT_MAX_CHARS, RUNS_KEPT } from '../../src/automations/automations.js';
import { ConflictError, NotFoundError } from '../../src/errors.js';
import { DAILY, DONE, FAIL, Harness, LIMIT } from './harness.js';

let h: Harness;
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const iso = (day: number, hour: number, minute = 0) => local(day, hour, minute).toISOString();
const view = (id: number) => h.automations.list().find((a) => a.id === id)!;
const runs = (id: number) => h.automations.runs(id);
const announced = () => h.events.filter((e) => e.type === 'automation.updated').length;
/** Makes the automation due and starts it. */
const due = (id: number, at: Date) => { h.now = at; h.automations.fireDue(id); };

beforeEach(() => { h = new Harness(); });
afterEach(async () => { vi.restoreAllMocks(); await h.close(); });

describe('create and edit', () => {
  it('works out the next run and announces it', () => {
    const a = h.automations.create(h.body());
    expect(a).toEqual({
      id: a.id, name: 'Daily report', enabled: true, start: DAILY, nextRunAt: nextRun(DAILY, h.now).toISOString(), offReason: null,
      steps: [{ agentId: h.agents[0], projectId: h.projectId, instructions: 'Write the report', checkAfter: false }],
      lastRun: null, lastTaskId: null, waitingFiles: 0, repo: null, waitingPulls: 0, newReviews: 0, problem: null,
    });
    expect(h.automations.list()).toEqual([a]);
    expect(h.events.at(-1)).toEqual({ type: 'automation.updated', automations: [a] });
  });
  it('one created off has no next run, and a budget sent with a step is dropped', () => {
    const steps = [{ agentId: h.agents[0]!, projectId: h.projectId, instructions: 'x', budgetUsd: 2 }];
    const a = h.automations.create(h.body({ enabled: false, steps }));
    expect(a).toMatchObject({ enabled: false, nextRunAt: null });
    expect(a.steps).toEqual([{ agentId: h.agents[0], projectId: h.projectId, instructions: 'x', checkAfter: false }]);
    expect(h.store.automations.steps(a.id).map((s) => s.budgetUsd)).toEqual([0]);
    const sent = { ...steps[0]!, budgetUsd: 1000 };
    const edited = h.automations.edit(a.id, { steps: [sent] });
    expect(edited.steps[0]).not.toHaveProperty('budgetUsd');
    expect(h.store.automations.steps(a.id).map((s) => s.budgetUsd)).toEqual([0]);
  });
  it('an automation saved with step budgets runs, and its view has none (no-budgets spec §7)', async () => {
    h.script(DONE);
    const { id } = h.automations.create(h.body());
    // As 0.3.0 saved it: the step carries the budget its owner set.
    const saved = { agentId: h.agents[0]!, projectId: h.projectId, instructions: 'Write the report', budgetUsd: 5, checkAfter: false };
    h.store.automations.setSteps(id, [saved]);
    expect(h.store.automations.steps(id)[0]!.budgetUsd).toBe(5);
    expect(h.automations.list().find((a) => a.id === id)!.steps).toEqual([{ agentId: h.agents[0], projectId: h.projectId, instructions: 'Write the report', checkAfter: false }]);
    const { taskId } = h.automations.runNow(id);
    expect(h.store.tasks.get(taskId!)!.budgetUsd).toBe(0);
    await h.ended(taskId!);
    expect(h.store.tasks.get(taskId!)!.status).toBe('done');
  });
  it('turning off clears the next run; turning on works it out from now', () => {
    const { id } = h.automations.create(h.body());
    expect(h.automations.edit(id, { enabled: false })).toMatchObject({ enabled: false, nextRunAt: null });
    h.now = local(29, 12);
    expect(h.automations.edit(id, { enabled: true })).toMatchObject({ enabled: true, nextRunAt: iso(30, 9) });
  });
  it('a changed schedule counts from now; other edits leave the next run alone', () => {
    const { id } = h.automations.create(h.body());
    h.now = local(29, 12); // 09:00 passed without a check, so it is still due
    expect(h.automations.edit(id, { name: 'New name', start: DAILY, enabled: true })).toMatchObject({ name: 'New name', nextRunAt: iso(29, 9) });
    expect(h.automations.edit(id, { start: { kind: 'daily', time: '10:00' } }).nextRunAt).toBe(iso(30, 10));
  });
  it('a schedule changed while off leaves it off', () => {
    const { id } = h.automations.create(h.body({ enabled: false }));
    const weekly: Schedule = { kind: 'weekly', day: 1, time: '08:00' };
    expect(h.automations.edit(id, { start: weekly })).toMatchObject({ enabled: false, nextRunAt: null, start: weekly });
  });
  it('turning off stops a scheduled run that has not started yet', () => {
    h.sched.create({ agentId: h.agents[0]!, projectId: h.projectId, instructions: 'mine' }); // the agent is busy, so the run queues
    const { id } = h.automations.create(h.body());
    for (const [day, status] of [[29, 'queued'], [30, 'waiting_for_plan']] as const) {
      h.automations.edit(id, { enabled: true });
      due(id, local(day, 9));
      h.store.tasks.update(h.task(id).id, { status });
      h.automations.edit(id, { name: 'Still on' });
      expect(h.task(id).status).toBe(status);
      h.automations.edit(id, { enabled: false });
      expect(h.task(id)).toMatchObject({ status: 'stopped', startedAt: null });
    }
    expect(view(id)).toMatchObject({ enabled: false, lastRun: { status: 'stopped' }, problem: null });
  });
  it('turning off leaves a run that started, or that the owner started or took over', () => {
    const working = h.automations.create(h.body()).id;
    due(working, local(29, 9));
    h.automations.edit(working, { enabled: false });
    expect(h.task(working).status).toBe('working');
    // It started, then reached the plan's limit: it still finishes.
    h.store.tasks.update(h.task(working).id, { status: 'waiting_for_plan' });
    h.automations.edit(working, { enabled: true });
    h.automations.edit(working, { enabled: false });
    expect(h.task(working).status).toBe('waiting_for_plan');
    h.store.tasks.update(h.task(working).id, { status: 'working' }); // as it really is, for the cleanup

    const byHand = h.automations.create(h.body()).id;
    h.automations.runNow(byHand);
    h.automations.edit(byHand, { enabled: false });
    expect(h.task(byHand).status).toBe('queued');

    const taken = h.automations.create(h.body()).id;
    due(taken, local(30, 9));
    h.automations.takeOver(h.task(taken).id);
    h.automations.edit(taken, { enabled: false });
    expect(h.task(taken).status).toBe('queued');
  });
  it('refuses an unknown or fired agent and an unknown project', () => {
    const step = { agentId: h.agents[0]!, projectId: h.projectId, instructions: 'x' };
    const { id } = h.automations.create(h.body());
    h.team.fire(h.agents[1]!);
    for (const [bad, error] of [[{ agentId: 99 }, NotFoundError], [{ agentId: h.agents[1]! }, ConflictError], [{ projectId: 99 }, NotFoundError]] as const) {
      expect(() => h.automations.create(h.body({ steps: [{ ...step, ...bad }] }))).toThrow(error);
      expect(() => h.automations.edit(id, { steps: [{ ...step, ...bad }] })).toThrow(error);
    }
    expect(h.automations.list()).toHaveLength(1);
    expect(view(id).steps[0]!.agentId).toBe(h.agents[0]);
  });
  it('refuses the CEO in a step: it only takes jobs', () => {
    const ceo = h.team.ensureCeo();
    const step = { agentId: ceo.id, projectId: h.projectId, instructions: 'x' };
    expect(() => h.automations.create(h.body({ steps: [step] }))).toThrow(new ConflictError('The CEO only takes jobs.'));
  });
  it('an unknown or deleted automation is not found', () => {
    const { id } = h.automations.create(h.body());
    h.automations.remove(id);
    for (const x of [id, 99]) {
      expect(() => h.automations.edit(x, { name: 'x' })).toThrow(NotFoundError);
      expect(() => h.automations.runNow(x)).toThrow(NotFoundError);
      expect(() => h.automations.runs(x)).toThrow(NotFoundError);
      expect(() => h.automations.remove(x)).toThrow(NotFoundError);
    }
  });
});

describe('run now', () => {
  it('works while off and leaves the next run alone', () => {
    const { id } = h.automations.create(h.body({ enabled: false }));
    const run = h.automations.runNow(id);
    expect(run).toMatchObject({ automationId: id, trigger: 'manual', dueAt: h.now.toISOString(), createdAt: h.now.toISOString(), skipReason: null, status: 'working' });
    expect(run.taskId).toBe(h.task(id).id);
    expect(view(id)).toMatchObject({ enabled: false, nextRunAt: null, lastTaskId: run.taskId, lastRun: { id: run.id } });
    expect(h.calls[0]!.prompt).toContain('Write the report');
  });
  it('is refused while a run is going, and records nothing', () => {
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    expect(() => h.automations.runNow(id)).toThrow(new ConflictError('This automation is still running'));
    expect(runs(id)).toHaveLength(1);
  });
  it('is refused for a missing folder or a fired agent', () => {
    const { id } = h.automations.create(h.body());
    rmSync(h.folder, { recursive: true });
    expect(() => h.automations.runNow(id)).toThrow(new ConflictError('Project folder not found'));
    h.team.fire(h.agents[0]!);
    expect(() => h.automations.runNow(id)).toThrow(new ConflictError('This agent has left the team.'));
    expect(runs(id)).toHaveLength(0);
  });
  it('a task that cannot be created marks the run and passes the error on', () => {
    const { id } = h.automations.create(h.body());
    vi.spyOn(h.sched, 'create').mockImplementation(() => { throw new Error('disk full'); });
    expect(() => h.automations.runNow(id)).toThrow('disk full');
    expect(runs(id)).toMatchObject([{ skipReason: 'could_not_start', skipCount: 1, taskId: null, status: null }]);
  });
});

describe('a due automation', () => {
  it('moves the next run on and starts', () => {
    const { id } = h.automations.create(h.body());
    due(id, local(29, 9, 1));
    expect(view(id).nextRunAt).toBe(iso(30, 9));
    expect(runs(id)).toMatchObject([{ trigger: 'schedule', dueAt: iso(29, 9), createdAt: iso(29, 9, 1), status: 'working', skipReason: null }]);
    h.automations.fireDue(id); // not due any more
    expect(runs(id)).toHaveLength(1);
  });
  it('does nothing before it is due, or when off, deleted or unknown', () => {
    const { id } = h.automations.create(h.body());
    h.automations.fireDue(id);
    h.automations.edit(id, { enabled: false });
    due(id, local(29, 10));
    h.automations.fireDue(99);
    expect(runs(id)).toHaveLength(0);
  });
  it('skips while the last run is going, counting skips in one row', () => {
    const { id } = h.automations.create(h.body());
    for (const day of [29, 30, 31]) due(id, local(day, 9));
    expect(runs(id)).toMatchObject([
      { skipReason: 'still_running', skipCount: 2, dueAt: iso(30, 9), taskId: null, status: null },
      { skipReason: null, status: 'working' },
    ]);
  });
  it('skips a missing folder, one row for skips in a row; a good run in between starts a new row', async () => {
    h.script(DONE);
    const { id } = h.automations.create(h.body());
    rmSync(h.folder, { recursive: true });
    for (const day of [29, 30, 31]) due(id, local(day, 9));
    expect(runs(id)).toMatchObject([{ skipReason: 'folder_missing', skipCount: 3 }]);
    mkdirSync(h.folder);
    due(id, local(32, 9));
    await h.ended(h.task(id).id);
    rmSync(h.folder, { recursive: true });
    due(id, local(33, 9));
    expect(runs(id).map((r) => [r.skipReason, r.skipCount])).toEqual([['folder_missing', 1], [null, 0], ['folder_missing', 3]]);
  });
  it('turns off when its agent was fired, and records no run', () => {
    const { id } = h.automations.create(h.body());
    h.store.agents.update(h.agents[0]!, { firedAt: h.now.toISOString() }); // unseen: no team event
    due(id, local(29, 9));
    expect(view(id)).toMatchObject({ enabled: false, offReason: 'agent_fired', nextRunAt: null });
    expect(runs(id)).toHaveLength(0);
  });
  it('records a run that could not start, never throws, and counts repeats in one row', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id } = h.automations.create(h.body());
    vi.spyOn(h.sched, 'create').mockImplementation(() => { throw new Error('disk full'); });
    for (const day of [29, 30]) due(id, local(day, 9));
    expect(runs(id)).toMatchObject([{ skipReason: 'could_not_start', skipCount: 2, dueAt: iso(29, 9) }]);
    expect(logged).toHaveBeenCalled();
    vi.spyOn(h.store.automations, 'get').mockImplementation(() => { throw new Error('db'); });
    expect(() => h.automations.fireDue(id)).not.toThrow();
  });
});

describe('firing and removing', () => {
  it('firing an agent turns off its automations at once, and only those', () => {
    const mine = h.automations.create(h.body()).id;
    const other = h.automations.create(h.body({ agent: 1 })).id;
    h.team.fire(h.agents[0]!);
    expect(view(mine)).toMatchObject({ enabled: false, offReason: 'agent_fired', nextRunAt: null });
    expect(view(other).enabled).toBe(true);
    expect(() => h.automations.edit(mine, { enabled: true })).toThrow(ConflictError);
    const steps = [{ agentId: h.agents[1]!, projectId: h.projectId, instructions: 'x' }];
    expect(h.automations.edit(mine, { steps, enabled: true })).toMatchObject({ enabled: true, offReason: null, problem: null });
  });
  it('cannot be removed while its run is going; afterwards its tasks remain', async () => {
    const { id } = h.automations.create(h.body());
    const { taskId } = h.automations.runNow(id);
    expect(() => h.automations.remove(id)).toThrow(ConflictError);
    h.sched.stop(taskId!);
    await h.ended(taskId!);
    h.automations.remove(id);
    expect(h.automations.list()).toEqual([]);
    expect(h.store.tasks.get(taskId!)).toBeDefined();
    expect(h.events.at(-1)).toEqual({ type: 'automation.updated', automations: [] });
  });
});

it('cannot be removed while the owner has an older run going again', async () => {
  const { id } = h.automations.create(h.body());
  const older = h.automations.runNow(id).taskId!;
  h.sched.stop(older);
  await h.ended(older);
  const newer = h.automations.runNow(id).taskId!;
  h.sched.stop(newer);
  await h.ended(newer);
  h.sched.resume(older);
  expect(h.store.tasks.get(older)!.status).toBe('working');
  expect(() => h.automations.remove(id)).toThrow(ConflictError);
  h.sched.stop(older);
  await h.ended(older);
  expect(() => h.automations.remove(id)).not.toThrow();
});

describe('while the owner is away', () => {
  it('a run is unattended until it is taken over; the owner\'s own task never is', () => {
    const { id } = h.automations.create(h.body());
    const { taskId } = h.automations.runNow(id);
    expect(h.automations.unattended(taskId!)).toMatchObject({ asksClosed: false });
    h.automations.unattended(taskId!)!.closeAsks();
    expect(h.automations.unattended(taskId!)).toMatchObject({ asksClosed: true });
    h.automations.takeOver(taskId!);
    expect(h.automations.unattended(taskId!)).toBeNull();
    const own = h.sched.create({ agentId: h.agents[1]!, projectId: h.projectId, instructions: 'mine' });
    expect(h.automations.unattended(own.id)).toBeNull();
    expect(() => h.automations.takeOver(own.id)).not.toThrow();
  });
  it('risky steps are declined, only the first after waiting, and the run still finishes', async () => {
    await h.close();
    h = new Harness({ waitMs: 20 });
    const install = { tool: 'Bash', input: { command: 'npm install left-pad' } };
    h.script([install, install, ...DONE]);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    expect(runs(id)[0]).toMatchObject({ status: 'done', declined: 2, result: 'All good' });
    expect(h.events.filter((e) => e.type === 'approval.created')).toHaveLength(1);
  });
});

describe('what a run shows', () => {
  it('the last message, declined steps and cost', async () => {
    h.script(DONE);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    for (const status of ['denied', 'denied', 'approved'] as const) {
      h.store.approvals.insert({ taskId: h.task(id).id, toolName: 'Bash', input: {}, summary: 's', rule: 1, status, note: null, createdAt: iso(29, 8), resolvedAt: iso(29, 8) });
    }
    expect(runs(id)[0]).toMatchObject({ status: 'done', result: 'All good', declined: 2, costUsd: 0.01 });
  });
  it('no result when the agent said nothing', async () => {
    h.script([{ result: { costUsd: 0 } }]);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    expect(runs(id)[0]!.result).toBeNull();
  });
  it('cuts a long result', async () => {
    h.script([{ say: 'x'.repeat(5_000) }, { result: { costUsd: 0 } }]);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    expect(RESULT_MAX_CHARS).toBe(2_000);
    expect(runs(id)[0]!.result).toHaveLength(2_000);
  });
  it('an edit during a run changes only the next one', async () => {
    const { id } = h.automations.create(h.body({ instructions: 'old text' }));
    const first = h.automations.runNow(id).taskId!;
    h.automations.edit(id, { steps: [{ agentId: h.agents[0]!, projectId: h.projectId, instructions: 'new text' }] });
    expect(h.store.tasks.get(first)!.instructions).toBe('old text');
    h.sched.stop(first);
    await h.ended(first);
    h.automations.runNow(id);
    expect(h.task(id).instructions).toBe('new text');
  });
  it('is announced once when its status changes, and not when only its current action does', async () => {
    h.script([{ tool: 'Read', input: { file_path: `${h.folder}/a.txt` } }, { tool: 'Read', input: { file_path: `${h.folder}/b.txt` } }, { result: { costUsd: 0 } }]);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    const before = announced();
    await h.ended(h.task(id).id);
    expect(announced()).toBe(before + 1);
    expect(h.events.findLast((e) => e.type === 'automation.updated')).toMatchObject({ automations: [{ lastRun: { status: 'done' } }] });
  });
  it('pages the runs, newest first', () => {
    const { id } = h.automations.create(h.body());
    const row = { automationId: id, trigger: 'manual', dueAt: iso(29, 8), createdAt: iso(29, 8), skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false } as const;
    const ids = Array.from({ length: 60 }, () => h.store.automationRuns.insert(row).id).reverse();
    expect(runs(id).map((r) => r.id)).toEqual(ids.slice(0, 50));
    expect(h.automations.runs(id, ids[49]).map((r) => r.id)).toEqual(ids.slice(50));
  });
  it('keeps the newest 200', () => {
    const { id } = h.automations.create(h.body());
    const row = { automationId: id, trigger: 'manual', dueAt: iso(29, 8), createdAt: iso(29, 8), skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false } as const;
    const ids = Array.from({ length: 200 }, () => h.store.automationRuns.insert(row).id);
    h.automations.runNow(id);
    expect(RUNS_KEPT).toBe(200);
    expect(h.store.automationRuns.get(ids[0]!)).toBeUndefined();
    expect(h.store.automationRuns.get(ids[1]!)).toBeDefined();
  });
});

describe('problem', () => {
  const problem = (id: number) => view(id).problem;

  it('agent fired', () => {
    const { id } = h.automations.create(h.body());
    h.team.fire(h.agents[0]!);
    expect(problem(id)).toBe('Turned off because its agent left the team. Choose another agent, then turn it on.');
  });
  it('folder missing, then could not start', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id } = h.automations.create(h.body());
    rmSync(h.folder, { recursive: true });
    due(id, local(29, 9));
    expect(problem(id)).toBe("The last run was skipped because the project folder wasn't found.");
    mkdirSync(h.folder);
    vi.spyOn(h.sched, 'create').mockImplementation(() => { throw new Error('x'); });
    due(id, local(30, 9));
    expect(problem(id)).toBe("The last run couldn't start.");
  });
  it('skipping behind an earlier run that waits, but not behind one that works', async () => {
    const { id } = h.automations.create(h.body());
    for (const day of [29, 30]) due(id, local(day, 9));
    const task = h.task(id).id;
    const at = (status: 'queued' | 'waiting_for_you' | 'waiting_for_plan' | 'working') => { h.store.tasks.update(task, { status }); return problem(id); };
    expect(at('queued')).toBe('Runs are being skipped because an earlier one is still waiting to start.');
    expect(at('waiting_for_you')).toBe('Runs are being skipped because an earlier one is waiting for you.');
    expect(at('waiting_for_plan')).toBe('Runs are being skipped because an earlier one is waiting for your plan to reset.');
    expect(at('working')).toBeNull();
  });
  it('how the last run ended, even when a skip came after it; a good run clears it', async () => {
    h.script(FAIL, DONE);
    const { id } = h.automations.create(h.body());
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    expect(problem(id)).toBe('The last run failed.');
    const task = h.task(id).id;
    h.store.tasks.update(task, { status: 'limit_reached' });
    expect(problem(id)).toBe('The last run reached its step limit.');
    h.store.tasks.update(task, { status: 'interrupted' });
    expect(problem(id)).toBe('The last run was interrupted.');
    h.store.tasks.update(task, { status: 'working' });
    due(id, local(29, 9));
    h.store.tasks.update(task, { status: 'failed' });
    expect(problem(id)).toBe('The last run failed.');
    due(id, local(30, 9));
    await h.ended(h.task(id).id);
    expect(problem(id)).toBeNull();
  });
});

it('dispose stops listening', () => {
  const size = h.bus.size;
  h.automations.dispose();
  expect(h.bus.size).toBe(size - 1);
});

describe('a run kept off the internet (file triggers spec §8.1)', () => {
  const offlineRun = (automationId: number) => h.store.automationRuns.insert({
    automationId, trigger: 'files', dueAt: iso(29, 8), createdAt: iso(29, 8), skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false,
    internet: false,
  });
  it('stays offline when it is continued and when the owner replies', async () => {
    h.script(LIMIT, DONE, DONE);
    const { id } = h.automations.create(h.body());
    h.automations.startTask(offlineRun(id));
    const taskId = h.task(id).id;
    await h.ended(taskId);
    expect(h.store.tasks.get(taskId)!.status).toBe('limit_reached');
    h.sched.resume(taskId);
    await h.ended(taskId);
    h.sched.reply(taskId, 'Now look it up online');
    await h.ended(taskId);
    expect(h.calls.map((c) => c.offline)).toEqual([true, true, true]);
  });
  it('covers every step', async () => {
    h.script(DONE, DONE);
    const step = { projectId: h.projectId, instructions: 'x' };
    const { id } = h.automations.create(h.body({ steps: [{ ...step, agentId: h.agents[0]! }, { ...step, agentId: h.agents[1]! }] }));
    h.automations.startTask(offlineRun(id));
    await h.until(() => h.calls.length === 2);
    expect(h.calls.map((c) => c.offline)).toEqual([true, true]);
  });
  it('a scheduled run and a run started by hand may go online, as before', async () => {
    h.script(DONE, DONE);
    const { id } = h.automations.create(h.body());
    due(id, local(29, 9));
    await h.ended(h.task(id).id);
    h.automations.runNow(id);
    await h.ended(h.task(id).id);
    expect(h.calls.map((c) => c.offline)).toEqual([undefined, undefined]);
  });
});
