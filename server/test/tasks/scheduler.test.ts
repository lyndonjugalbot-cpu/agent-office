import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RESUME_PROMPT, type CreateTaskBody, type ServerEvent, type TaskStatus } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Approvals } from '../../src/approvals/approvals.js';
import { appPaths } from '../../src/config/paths.js';
import { ConflictError, NotFoundError } from '../../src/errors.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { Projects } from '../../src/projects/projects.js';
import { FakeEngine, type FakeStep } from '../../src/runner/fake-engine.js';
import { buildFirstPrompt } from '../../src/runner/persona.js';
import { Runner } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';
import type { Store, TaskRow } from '../../src/store/types.js';
import { Team } from '../../src/team/team.js';
import { TaskScheduler } from '../../src/tasks/scheduler.js';

const T = '2026-12-01T10:00:00.000Z';
const HOLD: FakeStep[] = [{ waitForAbort: true }];
const COST = (costUsd: number): FakeStep[] => [{ result: { costUsd } }];

let base: string;
let home: string;
let folder: string;
let store: Store;
let bus: EventBus;
let engine: FakeEngine;
let runner: Runner;
let sched: TaskScheduler;
let projectId: number;
let agents: number[];
let concurrency: number;
let emitted: ServerEvent[];
let onApiKeyRejected: ReturnType<typeof vi.fn>;
let nowDate: Date;
let schedKey: string | null = null;

const roster = {
  get: () => undefined,
  divisions: () => [{ slug: 'engineering', label: 'Engineering Dept', color: '#fff', order: 0 }],
};

function build(scripts: FakeStep[][], o: { paused?: boolean } = {}) {
  engine = new FakeEngine(scripts);
  runner = new Runner({
    engine, store, events: bus, approvals: approvalsRef, paths: appPaths(home), home, findings: SPIKE_FINDINGS,
    apiKey: () => 'sk-test', onTaskChanged: () => {}, now: () => new Date(T),
  });
  sched = new TaskScheduler({
    store, runner, approvals: approvalsRef, events: bus,
    team: new Team({ store, roster, events: bus }),
    projects: new Projects({ store, events: bus, git: async () => {}, blockedRoots: [], home }),
    settings: () => ({ concurrency, defaultBudgetUsd: 5 }),
    apiKey: () => schedKey, onApiKeyRejected: () => onApiKeyRejected(), now: () => nowDate, ...o,
  });
}
let approvalsRef: Approvals;

const body = (agentId = 0): CreateTaskBody => ({ agentId: agents[agentId]!, projectId, instructions: 'do it' });
const row = (o: Partial<TaskRow> = {}): TaskRow =>
  store.tasks.insert({
    projectId, agentId: agents[0]!, instructions: 'do it', status: 'done', budgetUsd: 5, costUsd: 0.5, sessionId: 's1',
    error: null, createdAt: T, startedAt: T, finishedAt: T, nextPrompt: null, ...o,
  });
const status = (id: number): TaskStatus => sched.view(id).status;

/** Waits (macrotask turns, no fixed sleep) until no task is running. */
async function settle(): Promise<void> {
  for (let i = 0; i < 500; i++) {
    await new Promise((r) => setImmediate(r));
    if (store.tasks.list({ statuses: ['working', 'waiting_for_you'] }).length === 0) return;
  }
  throw new Error('settle: tasks still running');
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sched-'));
  home = join(base, 'home');
  folder = join(base, 'proj');
  mkdirSync(home);
  mkdirSync(folder);
  store = openStore(':memory:');
  bus = new EventBus();
  emitted = [];
  bus.subscribe((e) => emitted.push(e));
  concurrency = 3;
  nowDate = new Date(2026, 11, 1, 15, 30);
  onApiKeyRejected = vi.fn();
  schedKey = null;
  approvalsRef = new Approvals({ store, events: bus, onPendingChanged: (id, n) => sched.onPendingChanged(id, n) });
  agents = [0, 1, 2].map(
    (i) =>
      store.agents.insert({
        rosterSlug: `a${i}`, division: 'engineering', nickname: `Agent${i}`, emoji: 'x', color: '#fff', model: 'claude-opus-5-5',
        personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: i, hiredAt: T, firedAt: null,
      }).id,
  );
  projectId = store.projects.insert({ name: 'P', folderPath: folder, brief: 'the brief', createdAt: T }).id;
  build([HOLD, HOLD, HOLD, HOLD]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const t of store.tasks.list({ statuses: ['queued', 'working', 'waiting_for_you'] })) sched.stop(t.id);
  await settle();
  store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('TaskScheduler', () => {
  it('create starts immediately when there is capacity', () => {
    const t = sched.create(body());
    expect(sched.view(t.id).status).toBe('working');
    expect(sched.view(t.id).startedAt).not.toBeNull();
    expect(store.tasks.get(t.id)!.nextPrompt).toBeNull();
  });

  it('create uses the default budget unless one is given', () => {
    expect(sched.create(body(0)).budgetUsd).toBe(5);
    expect(sched.create({ ...body(1), budgetUsd: 2 }).budgetUsd).toBe(2);
  });

  it('create sends the first prompt', () => {
    sched.create(body());
    expect(engine.calls[0]!.prompt).toBe(buildFirstPrompt('the brief', 'do it'));
  });

  it('passes the division label as the department', () => {
    sched.create(body());
    expect(engine.calls[0]!.systemPromptAppend).toContain('in the Engineering Dept department');
  });

  it('concurrency limit queues the rest', () => {
    concurrency = 2;
    const ids = [0, 1, 2].map((a) => sched.create(body(a)).id);
    expect(ids.map((i) => status(i))).toEqual(['working', 'working', 'queued']);
  });

  it('one task per agent', () => {
    const t1 = sched.create(body());
    const t2 = sched.create(body());
    expect([status(t1.id), status(t2.id)]).toEqual(['working', 'queued']);
  });

  it('a queued task starts when a slot frees up', async () => {
    build([COST(0.1), HOLD]);
    const t1 = sched.create(body());
    const t2 = sched.create(body());
    expect(status(t2.id)).toBe('queued');
    await vi.waitFor(() => expect(status(t1.id)).toBe('done'));
    expect(status(t2.id)).toBe('working');
  });

  it('pending approval -> waiting_for_you and back', () => {
    const t = sched.create(body());
    sched.onPendingChanged(t.id, 1);
    expect(status(t.id)).toBe('waiting_for_you');
    sched.onPendingChanged(t.id, 0);
    expect(status(t.id)).toBe('working');
  });

  it('onPendingChanged ignores tasks that are not active', async () => {
    build([COST(0.1)]);
    const t = sched.create(body());
    await settle();
    expect(status(t.id)).toBe('done');
    sched.onPendingChanged(t.id, 0);
    sched.onPendingChanged(t.id, 1);
    expect(status(t.id)).toBe('done');
    const q = row({ status: 'queued', nextPrompt: 'x', agentId: agents[1]! });
    concurrency = 0;
    sched.onPendingChanged(q.id, 1);
    expect(status(q.id)).toBe('queued');
  });

  it('stop a queued task without running it', () => {
    sched.create(body());
    const queued = sched.create(body());
    expect(sched.stop(queued.id).status).toBe('stopped');
    expect(engine.calls).toHaveLength(1);
  });

  it('stop a running task ends it as stopped', async () => {
    const t = sched.create(body());
    expect(sched.stop(t.id).status).toBe('working');
    await settle();
    expect(status(t.id)).toBe('stopped');
    expect(sched.view(t.id).finishedAt).not.toBeNull();
  });

  it('stop on a finished task returns it unchanged', () => {
    const d = row();
    expect(sched.stop(d.id)).toMatchObject({ id: d.id, status: 'done' });
    expect(() => sched.stop(9999)).toThrow(NotFoundError);
  });

  it('continue with extra budget resumes the session', async () => {
    build([COST(0.1)]);
    const t = row({ status: 'budget_reached', budgetUsd: 5, costUsd: 5 });
    sched.resume(t.id, 2);
    await settle();
    expect(engine.calls.at(-1)).toMatchObject({ prompt: RESUME_PROMPT, resumeSessionId: 's1' });
    expect(sched.view(t.id).budgetUsd).toBe(7);
  });

  it('reply resumes with the reply text', async () => {
    build([COST(0.1)]);
    const done = row({ sessionId: 's1' });
    sched.reply(done.id, 'make it blue');
    await settle();
    expect(engine.calls.at(-1)).toMatchObject({ prompt: 'make it blue', resumeSessionId: 's1' });
    expect(status(done.id)).toBe('done');
  });

  it('reply without a session starts over with the first prompt plus the text', () => {
    const done = row({ sessionId: null, instructions: 'orig' });
    sched.reply(done.id, 'more');
    expect(engine.calls.at(-1)!.prompt).toBe(buildFirstPrompt('the brief', 'orig') + '\n\nmore');
  });

  it('reply queues while agent busy', () => {
    sched.create(body());
    const done = row();
    expect(sched.reply(done.id, 'x').status).toBe('queued');
  });

  it('reply on a running task -> ConflictError', () => {
    const working = sched.create(body());
    expect(() => sched.reply(working.id, 'x')).toThrow(ConflictError);
    expect(() => sched.reply(working.id, 'x')).toThrow('Task is still running');
  });

  it('resume on done -> ConflictError', () => {
    expect(() => sched.resume(row().id)).toThrow(ConflictError);
  });

  it('recovery marks interrupted and cancels approvals', () => {
    const w = row({ status: 'working' });
    const wf = row({ status: 'waiting_for_you', agentId: agents[1]! });
    store.approvals.insert({
      taskId: w.id, toolName: 'Bash', input: {}, summary: 's', rule: 1, status: 'pending', note: null, createdAt: T, resolvedAt: null,
    });
    sched.recoverOnStartup();
    expect(store.tasks.get(w.id)!.status).toBe('interrupted');
    expect(store.tasks.get(wf.id)!.status).toBe('interrupted');
    expect(store.approvals.list({ status: 'pending' })).toHaveLength(0);
  });

  it('M3: recovery does not start queued tasks; the kick() after listen does', () => {
    const q = row({ status: 'queued', nextPrompt: 'go', sessionId: null });
    sched.recoverOnStartup();
    expect(status(q.id)).toBe('queued');
    expect(engine.calls).toHaveLength(0);
    sched.kick();
    expect(status(q.id)).toBe('working');
  });

  it('missing folder at create -> ConflictError', () => {
    const p = store.projects.insert({ name: 'gone', folderPath: join(base, 'nope'), brief: '', createdAt: T });
    expect(() => sched.create({ ...body(), projectId: p.id })).toThrow(new ConflictError('Project folder not found'));
  });

  it('a folder deleted while queued fails the task at pump time', () => {
    const p = store.projects.insert({ name: 'gone', folderPath: join(base, 'nope'), brief: '', createdAt: T });
    const q = row({ status: 'queued', nextPrompt: 'go', projectId: p.id });
    sched.kick();
    expect(sched.view(q.id)).toMatchObject({ status: 'failed', error: 'Project folder not found.' });
  });

  it('unknown agent or project -> NotFoundError', () => {
    expect(() => sched.create({ ...body(), agentId: 999 })).toThrow(NotFoundError);
    expect(() => sched.create({ ...body(), projectId: 999 })).toThrow(NotFoundError);
  });

  it('a fired agent cannot get new work', () => {
    const done = row();
    store.agents.update(agents[0]!, { firedAt: T });
    expect(() => sched.create(body())).toThrow(new ConflictError('This agent has left the team.'));
    expect(() => sched.reply(done.id, 'x')).toThrow(new ConflictError('This agent has left the team.'));
  });

  it('cost accumulates across runs', async () => {
    build([COST(0.1), COST(0.05)]);
    const t = sched.create(body());
    await settle();
    sched.reply(t.id, 'again');
    await settle();
    expect(sched.view(t.id).costUsd).toBeCloseTo(0.15);
  });

  it('I1: run, reply, reply with cumulative session totals 1.0, 1.5, 2.0 cost 2.0 in all, also in today\'s spend', async () => {
    nowDate = new Date(T);
    build([COST(1.0), COST(1.5), COST(2.0)]);
    const t = sched.create(body());
    await settle();
    sched.reply(t.id, 'again');
    await settle();
    sched.reply(t.id, 'and again');
    await settle();
    expect(sched.view(t.id).costUsd).toBeCloseTo(2.0);
    expect(sched.todaySpendUsd()).toBeCloseTo(2.0);
    expect(store.tasks.get(t.id)!.sessionCostUsd).toBeCloseTo(2.0);
    expect(sched.view(t.id)).not.toHaveProperty('sessionCostUsd');
  });

  it('a rejected key notifies settings', async () => {
    build([[{ throw: '401 authentication_error' }]]);
    const t = sched.create(body());
    await settle();
    expect(onApiKeyRejected).toHaveBeenCalledTimes(1);
    expect(status(t.id)).toBe('failed');
  });

  it('I2: an is_error result with status 401 takes the rejected-key path', async () => {
    build([[{ result: { costUsd: 0, isError: true, apiErrorStatus: 401, errorText: 'Invalid API key' } }]]);
    const t = sched.create(body());
    await settle();
    expect(onApiKeyRejected).toHaveBeenCalledTimes(1);
    expect(sched.view(t.id)).toMatchObject({ status: 'failed', error: 'The API key was rejected. Check it in Settings.' });
  });

  it('a rejecting runner.run becomes failed and the queue still pumps', async () => {
    build([HOLD]);
    vi.spyOn(runner, 'run').mockRejectedValueOnce(new Error('boom\nstack'));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const t1 = sched.create(body());
    const t2 = sched.create(body());
    await vi.waitFor(() => expect(status(t2.id)).toBe('working'));
    process.off('unhandledRejection', unhandled);
    expect(sched.view(t1.id)).toMatchObject({ status: 'failed', error: 'boom' });
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('every status change emits task.updated with the view', () => {
    const t = sched.create(body());
    sched.onPendingChanged(t.id, 1);
    const updates = emitted.filter((e) => e.type === 'task.updated').map((e) => (e as { task: { id: number; status: string } }).task);
    expect(updates.map((u) => u.status)).toEqual(['queued', 'working', 'waiting_for_you']);
    expect(updates.every((u) => u.id === t.id)).toBe(true);
  });

  it('snapshotTasks has all live tasks plus the 50 newest others, newest first', () => {
    const old = Array.from({ length: 55 }, () => row({ status: 'done' }));
    const live = row({ status: 'queued', nextPrompt: 'x', agentId: agents[2]! });
    concurrency = 0;
    const snap = sched.snapshotTasks();
    expect(snap).toHaveLength(51);
    expect(snap[0]!.id).toBe(live.id);
    expect(snap.map((t) => t.id)).toEqual([live.id, ...old.slice(5).map((t) => t.id).reverse()]);
    expect(new Set(snap.map((t) => t.id)).size).toBe(51);
  });

  it('todaySpendUsd sums finished costs since local midnight', () => {
    const t = row();
    store.events.append(t.id, 'finished', '', { costUsd: 0.2 }, new Date(2026, 11, 1, 9, 0).toISOString());
    store.events.append(t.id, 'finished', '', { costUsd: 0.3 }, new Date(2026, 11, 1, 0, 0, 1).toISOString());
    store.events.append(t.id, 'finished', '', { costUsd: 9 }, new Date(2026, 10, 30, 23, 59).toISOString());
    expect(sched.todaySpendUsd()).toBeCloseTo(0.5);
  });

  it('list filters by project and agent', () => {
    const a = row();
    row({ agentId: agents[1]! });
    expect(sched.list({ agentId: agents[0]! }).map((t) => t.id)).toEqual([a.id]);
    expect(sched.list()).toHaveLength(2);
  });
  it('resume rejects a fired agent', () => {
    const t = row({ status: 'stopped' });
    store.agents.update(agents[0]!, { firedAt: T });
    expect(() => sched.resume(t.id)).toThrow(new ConflictError('This agent has left the team.'));
  });

  it('pump fails a queued task whose agent was fired, without starting it', () => {
    const q = row({ status: 'queued', nextPrompt: 'go' });
    store.agents.update(agents[0]!, { firedAt: T });
    sched.kick();
    expect(sched.view(q.id)).toMatchObject({ status: 'failed', error: 'This agent has left the team.' });
    expect(engine.calls).toHaveLength(0);
  });

  it('resume of a task with no session restarts with the first prompt', () => {
    concurrency = 1;
    sched.create(body(0));
    const q = sched.create(body(1));
    sched.stop(q.id);
    concurrency = 2;
    sched.resume(q.id);
    expect(status(q.id)).toBe('working');
    const call = engine.calls.at(-1)!;
    expect(call.prompt).toBe(buildFirstPrompt('the brief', 'do it'));
    expect(call.resumeSessionId).toBeUndefined();
  });

  it('resume with no budget left -> ConflictError', () => {
    const t = row({ status: 'budget_reached', budgetUsd: 5, costUsd: 5 });
    expect(() => sched.resume(t.id)).toThrow(new ConflictError('Add budget to continue this task'));
    expect(() => sched.resume(t.id, 0)).toThrow(ConflictError);
    expect(sched.resume(t.id, 1).status).toBe('working');
  });

  it('kick starts queued tasks after concurrency rises', () => {
    concurrency = 1;
    sched.create(body(0));
    const q = sched.create(body(1));
    expect(status(q.id)).toBe('queued');
    concurrency = 2;
    sched.kick();
    expect(status(q.id)).toBe('working');
  });

  it('a lookup failure at run start fails the task instead of leaving it working', () => {
    const real = Team.prototype.getRow;
    // Fails only once the task is running, whatever the number of earlier lookups.
    vi.spyOn(Team.prototype, 'getRow').mockImplementation(function (this: Team, id: number) {
      if (store.tasks.list({ statuses: ['working'] }).length > 0) throw new Error('lookup broke');
      return real.call(this, id);
    });
    const t = sched.create(body());
    expect(sched.view(t.id)).toMatchObject({ status: 'failed', error: 'lookup broke' });
  });

  it('redacts the api key from a rejected run error', async () => {
    schedKey = 'sk-secret';
    vi.spyOn(runner, 'run').mockRejectedValueOnce(new Error('bad sk-secret token'));
    const t = sched.create(body());
    await settle();
    expect(sched.view(t.id).error).toBe('bad [redacted] token');
  });

  it('a rejected key pauses the queue until kick()', async () => {
    concurrency = 1;
    build([[{ throw: '401 authentication_error' }], HOLD, HOLD]);
    const t1 = sched.create(body(0));
    const t2 = sched.create(body(1));
    const t3 = sched.create(body(2));
    await settle();
    expect(status(t1.id)).toBe('failed');
    expect([status(t2.id), status(t3.id)]).toEqual(['queued', 'queued']);
    expect(onApiKeyRejected).toHaveBeenCalledTimes(1);
    sched.kick();
    expect([status(t2.id), status(t3.id)]).toEqual(['queued', 'queued']);
    sched.apiKeyChanged();
    expect(status(t2.id)).toBe('working');
  });

  it('M2: a successful run does not lift the key-rejection pause; only apiKeyChanged() does', async () => {
    concurrency = 2;
    let finishT2: (o: { status: 'done'; costUsd: number; error: null }) => void = () => {};
    vi.spyOn(runner, 'run')
      .mockRejectedValueOnce(new Error('401 authentication_error'))
      .mockImplementationOnce(() => new Promise((res) => { finishT2 = res; }));
    const t1 = sched.create(body(0));
    const t2 = sched.create(body(1));
    const t3 = sched.create(body(2));
    await vi.waitFor(() => expect(status(t1.id)).toBe('failed'));
    expect(status(t3.id)).toBe('queued');
    finishT2({ status: 'done', costUsd: 0.1, error: null });
    await vi.waitFor(() => expect(status(t2.id)).toBe('done'));
    await settle();
    expect(status(t3.id)).toBe('queued');
    sched.apiKeyChanged();
    expect(status(t3.id)).toBe('working');
  });

  it('cost is added on a stopped or failed outcome that reports cost', async () => {
    vi.spyOn(runner, 'run').mockResolvedValueOnce({ status: 'stopped', costUsd: 0.2, error: null });
    const t = sched.create(body());
    await settle();
    expect(sched.view(t.id)).toMatchObject({ status: 'stopped', costUsd: 0.2 });
    vi.spyOn(runner, 'run').mockResolvedValueOnce({ status: 'failed', costUsd: 0.1, error: 'x' });
    sched.resume(t.id);
    await settle();
    expect(sched.view(t.id).costUsd).toBeCloseTo(0.3);
  });

  it('stopAll interrupts every running task (spec §12) and starts nothing new afterwards', async () => {
    concurrency = 1;
    const t1 = sched.create(body(0));
    const t2 = sched.create(body(1));
    expect(sched.activeCount()).toBe(1);
    sched.stopAll();
    await settle();
    expect(status(t1.id)).toBe('interrupted');
    expect(status(t2.id)).toBe('queued');
    expect(sched.activeCount()).toBe(0);
    sched.kick();
    sched.apiKeyChanged();
    expect(status(t2.id)).toBe('queued');
  });

  it('round 2: a shutdown stays interrupted even when the project folder has gone', async () => {
    const t = sched.create(body(0));
    expect(status(t.id)).toBe('working');
    rmSync(folder, { recursive: true });
    sched.stopAll();
    await settle();
    expect(sched.view(t.id)).toMatchObject({ status: 'interrupted', error: null });
    mkdirSync(folder);
  });

  it('round 2: a throw after an is_error 401 result pauses the queue as a rejected key', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 'x' };
      yield { kind: 'error', code: 'authentication_failed', text: 'Invalid API key' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: true, apiErrorStatus: 401, errorText: 'Invalid API key' };
      throw new Error('Claude Code returned an error result: Invalid API key');
    };
    concurrency = 1;
    const t1 = sched.create(body(0));
    const t2 = sched.create(body(1));
    await vi.waitFor(() => expect(status(t1.id)).toBe('failed'));
    expect(sched.view(t1.id).error).toBe('The API key was rejected. Check it in Settings.');
    expect(onApiKeyRejected).toHaveBeenCalledTimes(1);
    expect(status(t2.id)).toBe('queued');
  });

  it('an owner Stop stays stopped, even when shutdown follows before the run ends', async () => {
    const t1 = sched.create(body(0));
    const t2 = sched.create(body(1));
    sched.stop(t1.id);
    sched.stopAll();
    await settle();
    expect(status(t1.id)).toBe('stopped');
    expect(status(t2.id)).toBe('interrupted');
  });

  it('starts paused when asked (no usable key): recovery leaves queued tasks queued until a key is saved', async () => {
    build([HOLD, HOLD], { paused: true });
    const t1 = sched.create(body(0));
    expect(status(t1.id)).toBe('queued');
    const t2 = row({ status: 'working' });
    sched.recoverOnStartup();
    expect(status(t1.id)).toBe('queued');
    expect(status(t2.id)).toBe('interrupted');
    sched.kick();
    expect(status(t1.id)).toBe('queued');
    sched.apiKeyChanged();
    expect(status(t1.id)).toBe('working');
  });
});

describe('TaskScheduler group C minors', () => {
  it('M1: reply with no budget left -> 409 Add budget to continue this task', () => {
    const t = row({ status: 'done', costUsd: 5 });
    expect(() => sched.reply(t.id, 'more')).toThrow(new ConflictError('Add budget to continue this task'));
    expect(status(t.id)).toBe('done');
  });

  it('M1: a remainder under $0.01 counts as no budget for reply and resume', () => {
    const t = row({ status: 'stopped', costUsd: 4.995 });
    expect(() => sched.reply(t.id, 'more')).toThrow(new ConflictError('Add budget to continue this task'));
    expect(() => sched.resume(t.id)).toThrow(new ConflictError('Add budget to continue this task'));
    expect(status(t.id)).toBe('stopped');
  });
});
