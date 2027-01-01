import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CEO_DIVISION, formatResetTime, RESUME_PROMPT, RUN_STEP_LIMIT, type CreateTaskBody, type Provider, type ServerEvent, type TaskStatus } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Approvals } from '../../src/approvals/approvals.js';
import { RESET_GRACE_MS } from '../../src/claude/limits.js';
import { PlanUsageStore } from '../../src/claude/plan-usage.js';
import { appPaths } from '../../src/config/paths.js';
import { ConflictError, NotFoundError } from '../../src/errors.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { Projects } from '../../src/projects/projects.js';
import { FakeEngine, type FakeStep } from '../../src/runner/fake-engine.js';
import { SIGN_IN_EXPIRED_MESSAGE, SUBSCRIPTION_ONLY_MESSAGE } from '../../src/runner/explain-error.js';
import { filesNote } from '../../src/automations/files-note.js';
import { AUTOMATED_RUN_NOTE, buildFirstPrompt } from '../../src/runner/persona.js';
import { Runner, type RunOutcome } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';
import type { Store, TaskRow } from '../../src/store/types.js';
import { Team } from '../../src/team/team.js';
import * as handoff from '../../src/tasks/handoff.js';
import { TaskScheduler } from '../../src/tasks/scheduler.js';

const T = '2026-12-01T10:00:00.000Z';
const HOLD: FakeStep[] = [{ waitForAbort: true }];
const COST = (costUsd: number): FakeStep[] => [{ result: { costUsd } }];
const STEP: FakeStep = { tool: 'Glob', input: { pattern: '*.md' } };

let base: string;
let home: string;
let folder: string;
let store: Store;
let bus: EventBus;
let engine: FakeEngine;
let runner: Runner;
let sched: TaskScheduler;
let plan: PlanUsageStore;
let projectId: number;
let agents: number[];
let concurrency: number;
let emitted: ServerEvent[];
let onSignInFailed: ReturnType<typeof vi.fn>;
let signedIn = true;
let nowDate: Date;

const roster = {
  get: () => undefined,
  divisions: () => [{ slug: 'engineering', label: 'Engineering Dept', color: '#fff', order: 0 }],
};

/** Builds the plan store, runner and scheduler around `engine` (a fresh set, as after a restart, on the same store). */
function wire(): void {
  plan = new PlanUsageStore({ store, events: bus, now: () => nowDate });
  runner = new Runner({
    engine, store, events: bus, approvals: approvalsRef, paths: appPaths(home), home, findings: SPIKE_FINDINGS,
    onTaskChanged: () => {}, onRateLimit: (m) => plan.record(m), now: () => nowDate,
  });
  sched = new TaskScheduler({
    store, runner, approvals: approvalsRef, events: bus,
    team: new Team({ store, roster, events: bus }),
    projects: new Projects({ store, events: bus, git: async () => {}, blockedRoots: [], home }),
    settings: () => ({ concurrency, providerOrder: [] }), // no fallback: Claude-only tests
    signedIn: () => signedIn, onSignInFailed: (message) => onSignInFailed(message), now: () => nowDate, plan,
  });
}
function build(scripts: FakeStep[][]) {
  engine = new FakeEngine(scripts, { now: () => nowDate.getTime() });
  wire();
}
let approvalsRef: Approvals;

const body = (agentId = 0): CreateTaskBody => ({ agentId: agents[agentId]!, projectId, instructions: 'do it' });
const row = (o: Partial<TaskRow> = {}): TaskRow =>
  store.tasks.insert({
    projectId, agentId: agents[0]!, instructions: 'do it', status: 'done', budgetUsd: 5, costUsd: 0.5, sessionId: 's1',
    error: null, createdAt: T, startedAt: T, finishedAt: T, nextPrompt: null, ...o,
  });
const status = (id: number): TaskStatus => sched.view(id).status;
const newAutomation = (deletedAt: string | null = null): number =>
  store.automations.insert({
    name: 'Daily', enabled: true, startJson: '{"kind":"daily","time":"09:00"}', nextRunAt: T, offReason: null, createdAt: T, updatedAt: T, deletedAt,
  }).id;
const newRun = (automationId: number): number =>
  store.automationRuns.insert({
    automationId, trigger: 'schedule', dueAt: T, createdAt: T, skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false,
  }).id;

const newFileRun = (): number => store.automationRuns.update(newRun(newAutomation()), {
  trigger: 'files', filesJson: '{"folder":"Inbox","names":["a.pdf"]}', internet: false,
}).id;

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
  onSignInFailed = vi.fn();
  signedIn = true;
  approvalsRef = new Approvals({ store, events: bus, onPendingChanged: (id, n) => sched.onPendingChanged(id, n) });
  agents = [0, 1, 2].map(
    (i) =>
      store.agents.insert({
        rosterSlug: `a${i}`, division: 'engineering', nickname: `Agent${i}`, emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
        personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: i, hiredAt: T, firedAt: null,
      }).id,
  );
  projectId = store.projects.insert({ name: 'P', folderPath: folder, brief: 'the brief', createdAt: T }).id;
  build([HOLD, HOLD, HOLD, HOLD]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const t of store.tasks.list({ statuses: ['queued', 'working', 'waiting_for_you', 'waiting_for_plan'] })) sched.stop(t.id);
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

  it('create stores budget 0, whatever it was sent', () => {
    const t = sched.create({ ...body(0), budgetUsd: 7 } as CreateTaskBody);
    expect(store.tasks.get(t.id)!.budgetUsd).toBe(0);
    expect(t).not.toHaveProperty('budgetUsd');
    expect(sched.view(t.id)).not.toHaveProperty('budgetUsd');
  });

  it("refuses an ordinary task for the CEO: it only takes jobs", () => {
    const ceo = store.agents.update(agents[2]!, { division: CEO_DIVISION });
    expect(() => sched.create({ agentId: ceo.id, projectId, instructions: 'x' })).toThrow(new ConflictError('Give the CEO a job instead.'));
    expect(store.tasks.list()).toEqual([]);
  });

  it("keeps a job's task, step and handover, and sends the handover after the instructions", () => {
    const job = store.jobs.insert({
      projectId, text: 'j', automationRunId: null, phase: 'approved', planJson: null, planError: null, stepsJson: null, hold: null,
      autoReplied: false, createdAt: T, approvedAt: T, endedAt: null,
    });
    const t = sched.create(body(), { jobId: job.id, jobStep: 1, handover: 'The job, in the owner\'s words:\nj' });
    expect(t).toMatchObject({ jobId: job.id, jobStep: 1 });
    expect(store.tasks.get(t.id)).toMatchObject({ instructions: 'do it', handover: 'The job, in the owner\'s words:\nj' });
    expect(engine.calls[0]!.prompt).toBe(buildFirstPrompt('the brief', 'do it\n\nThe job, in the owner\'s words:\nj'));
  });

  it("puts the CEO in the Executive department and lets it plan a job", () => {
    const ceo = store.agents.update(agents[2]!, { division: CEO_DIVISION });
    const job = store.jobs.insert({
      projectId, text: 'j', automationRunId: null, phase: 'planning', planJson: null, planError: null, stepsJson: null, hold: null,
      autoReplied: false, createdAt: T, approvedAt: null, endedAt: null,
    });
    sched.create({ agentId: ceo.id, projectId, instructions: 'j' }, { jobId: job.id, handover: 'team' });
    expect(engine.calls[0]!.systemPromptAppend).toContain('in the Executive department');
    expect(engine.calls[0]!.readOnly).toBe(true);
  });

  it('adds hidden text to a reply\'s prompt but not to the activity', async () => {
    build([COST(0.1), COST(0.1)]);
    const t = sched.create(body());
    await settle();
    sched.reply(t.id, 'Plan it again', { hidden: 'The team now:\n- 4 Maya' });
    await settle();
    expect(engine.calls[1]!.prompt).toBe('Plan it again\n\nThe team now:\n- 4 Maya');
    expect(store.events.list(t.id).filter((e) => e.kind === 'replied').map((e) => e.summary)).toEqual(['Plan it again']);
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

  it('continue resumes the session with nothing added', async () => {
    build([COST(0.1)]);
    const t = row({ status: 'limit_reached', budgetUsd: 0, costUsd: 0.4 });
    sched.resume(t.id);
    await settle();
    expect(engine.calls.at(-1)).toMatchObject({ prompt: RESUME_PROMPT, resumeSessionId: 's1' });
    expect(status(t.id)).toBe('done');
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

  it('a reply is kept in the task\'s history', () => {
    const done = row({ sessionId: 's1' });
    sched.reply(done.id, 'make it blue');
    expect(store.events.list(done.id).find((e) => e.kind === 'replied')).toMatchObject({ summary: 'make it blue' });
  });

  it('broadcasts the reply before the queue and run updates it triggers', () => {
    const done = row();
    sched.reply(done.id, 'Check the edits');
    const timeline = emitted.map((e) => e.type === 'task.event' ? e.event.kind : e.type);
    expect(timeline.slice(0, 2)).toEqual(['replied', 'task.updated']);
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

  it('a 401 error asks for a sign-in re-check, with the refusal', async () => {
    build([[{ throw: '401 authentication_error' }]]);
    const t = sched.create(body());
    await settle();
    expect(onSignInFailed).toHaveBeenCalledTimes(1);
    expect(onSignInFailed).toHaveBeenCalledWith(SIGN_IN_EXPIRED_MESSAGE);
    expect(sched.view(t.id)).toMatchObject({ status: 'failed', error: SIGN_IN_EXPIRED_MESSAGE });
  });

  it('I2: an is_error result with status 401 takes the sign-in failure path', async () => {
    build([[{ result: { costUsd: 0, isError: true, apiErrorStatus: 401, errorText: 'Invalid API key' } }]]);
    const t = sched.create(body());
    await settle();
    expect(onSignInFailed).toHaveBeenCalledTimes(1);
    expect(sched.view(t.id)).toMatchObject({ status: 'failed', error: SIGN_IN_EXPIRED_MESSAGE });
  });

  it('a run not on the subscription fails and asks for a sign-in re-check, with the refusal', async () => {
    build([[{ init: { apiKeySource: 'ANTHROPIC_API_KEY' } }, { say: 'hello' }, { result: { costUsd: 0 } }]]);
    const t = sched.create(body());
    await settle();
    expect(onSignInFailed).toHaveBeenCalledTimes(1);
    expect(onSignInFailed).toHaveBeenCalledWith(SUBSCRIPTION_ONLY_MESSAGE);
    expect(sched.view(t.id)).toMatchObject({ status: 'failed', error: SUBSCRIPTION_ONLY_MESSAGE });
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

  describe('automation run tasks', () => {
    it('adds the note to the prompt but not to the instructions', () => {
      const runId = newRun(newAutomation());
      const t = sched.create(body(), { automationRunId: runId });
      expect(engine.calls[0]!.prompt).toBe(buildFirstPrompt('the brief', `do it\n\n${AUTOMATED_RUN_NOTE}`));
      expect(sched.view(t.id)).toMatchObject({ instructions: 'do it', automationRunId: runId });
    });

    it('a run for files says which ones after that note, also when it starts over without a session', () => {
      const runId = newFileRun();
      const prompt = buildFirstPrompt('the brief', `do it\n\n${AUTOMATED_RUN_NOTE}\n\n${filesNote(store.automationRuns.get(runId)!, null)}`);
      const t = sched.create(body(), { automationRunId: runId });
      expect(engine.calls[0]!.prompt).toBe(prompt);
      expect(prompt).toContain('- "Inbox/a.pdf"');
      expect(sched.view(t.id).instructions).toBe('do it');
      sched.resume(row({ status: 'interrupted', sessionId: null, automationRunId: runId, agentId: agents[1]! }).id);
      expect(engine.calls[1]!.prompt).toBe(prompt);
    });

    it('does not add it to an ordinary task', () => {
      const t = sched.create(body());
      expect(engine.calls[0]!.prompt).not.toContain(AUTOMATED_RUN_NOTE);
      expect(sched.view(t.id).automationRunId).toBeNull();
    });

    it('keeps the note when the run starts over without a session', () => {
      const t = row({ status: 'interrupted', sessionId: null, automationRunId: newRun(newAutomation()) });
      sched.resume(t.id);
      expect(engine.calls[0]!.prompt).toBe(buildFirstPrompt('the brief', `do it\n\n${AUTOMATED_RUN_NOTE}`));
    });

    it('lists only the owner\'s own tasks, or only run tasks', () => {
      const mine = row();
      const auto = row({ automationRunId: newRun(newAutomation()) });
      expect(sched.list({ agentId: agents[0]!, automated: false }).map((t) => t.id)).toEqual([mine.id]);
      expect(sched.list({ automated: true }).map((t) => t.id)).toEqual([auto.id]);
      expect(sched.list()).toHaveLength(2);
    });

    it('60 ended runs do not push the owner\'s tasks out of the snapshot, and only the newest run is in it', () => {
      const ownerIds = Array.from({ length: 50 }, () => row().id);
      const daily = newAutomation();
      const runTaskIds = Array.from({ length: 60 }, () => row({ automationRunId: newRun(daily) }).id);
      const ids = sched.snapshotTasks().map((t) => t.id);
      expect(ownerIds.every((id) => ids.includes(id))).toBe(true);
      expect(ids.filter((id) => runTaskIds.includes(id))).toEqual([runTaskIds.at(-1)]);
    });

    it('the snapshot has every unfinished run once, and nothing ended from a deleted automation', () => {
      concurrency = 0;
      const daily = newAutomation();
      row({ automationRunId: newRun(newAutomation(T)) });
      const live = row({ status: 'queued', nextPrompt: 'x', automationRunId: newRun(daily) });
      expect(sched.snapshotTasks().map((t) => t.id)).toEqual([live.id]);
    });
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

  it('a task left at its old budget limit, with the budget spent, continues and takes a reply (no-budgets spec §7)', () => {
    const a = row({ status: 'limit_reached', budgetUsd: 1, costUsd: 3 });
    expect(sched.resume(a.id).status).toBe('working');
    const b = row({ agentId: agents[1]!, status: 'limit_reached', budgetUsd: 1, costUsd: 3 });
    expect(sched.reply(b.id, 'carry on').status).toBe('working');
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
    vi.spyOn(runner, 'run').mockRejectedValueOnce(new Error('bad sk-ant-api03-abc token'));
    const t = sched.create(body());
    await settle();
    expect(sched.view(t.id).error).toBe('bad [redacted] token');
  });

  it('starts nothing while not signed in', async () => {
    build([[{ say: 'hi' }, { result: { costUsd: 0.01 } }]]);
    signedIn = false;
    const t = sched.create(body());
    await settle();
    expect(status(t.id)).toBe('queued');
    signedIn = true;
    sched.kick();
    await settle();
    expect(status(t.id)).toBe('done');
  });

  it('a sign-in failure asks for a re-check once', async () => {
    build([[{ throw: 'authentication_failed' }]]);
    const t = sched.create(body());
    await settle();
    expect(sched.view(t.id)).toMatchObject({ status: 'failed', error: SIGN_IN_EXPIRED_MESSAGE });
    expect(onSignInFailed).toHaveBeenCalledTimes(1);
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

  it('round 2: a throw after an is_error 401 result is a sign-in failure', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 'x', apiKeySource: 'none' };
      yield { kind: 'error', code: 'authentication_failed', text: 'Invalid API key' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: true, apiErrorStatus: 401, errorText: 'Invalid API key' };
      throw new Error('Claude Code returned an error result: Invalid API key');
    };
    concurrency = 1;
    const t1 = sched.create(body(0));
    await vi.waitFor(() => expect(status(t1.id)).toBe('failed'));
    expect(sched.view(t1.id).error).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(onSignInFailed).toHaveBeenCalledTimes(1);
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
});

describe('TaskScheduler group C minors', () => {
  it.each<[string, TaskStatus, (id: number) => unknown]>([
    ['Continue', 'limit_reached', (id) => sched.resume(id)],
    ['Retry', 'failed', (id) => sched.resume(id)],
    ['a reply', 'done', (id) => sched.reply(id, 'and the footer')],
  ])('%s starts the step limit again', async (_name, from, go) => {
    build([COST(0)]);
    const t = row({ status: from, stepsUsed: RUN_STEP_LIMIT });
    go(t.id);
    await settle();
    expect(engine.calls.map((c) => c.stepLimit)).toEqual([RUN_STEP_LIMIT]);
    expect(store.tasks.get(t.id)!.stepsUsed).toBe(0);
  });

  it('a reply to a finished task needs no budget, whatever the task used', () => {
    const t = row({ status: 'done', costUsd: 5 });
    expect(sched.reply(t.id, 'more').status).toBe('working');
  });
});

describe('TaskScheduler: waiting for the plan (spec §6.2)', () => {
  /** The limit's reset, in epoch seconds: two hours after the test's now. */
  let E: number;
  const LIMIT_THEN = (costUsd = 0.01): FakeStep[] => [{ limit: { resetsAt: E } }, { result: { costUsd } }];
  const waitingText = (at: Date) => `Waiting for your Claude plan · resets ${formatResetTime(at, nowDate)}`;
  /** Moves the test's clock to `ms` and runs the timers due by then (the fake timer clock moves by the same step). */
  async function clockTo(ms: number): Promise<void> {
    const step = ms - nowDate.getTime();
    nowDate = new Date(ms);
    await vi.advanceTimersByTimeAsync(step);
  }
  /** A new process on the same store: the old one shut down (stopAll), then a fresh plan store, runner and scheduler. */
  function restart(): void {
    sched.stopAll();
    wire();
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    E = Math.floor(nowDate.getTime() / 1000) + 2 * 3600;
  });
  afterEach(() => {
    vi.restoreAllMocks(); // before the real timers come back: a spy on setTimeout must not outlive the fake one
    vi.useRealTimers();
  });

  it('a run at the limit waits: session and cost kept, the limit set, a waiting event, no slot held, new work held', async () => {
    build([LIMIT_THEN(), COST(0.02)]);
    const a = row({ status: 'queued', costUsd: 0.5, sessionId: 's1', nextPrompt: 'go', startedAt: null, finishedAt: null });
    sched.kick();
    await settle();
    expect(store.tasks.get(a.id)).toMatchObject({
      status: 'waiting_for_plan', sessionId: 's1', costUsd: 0.5, error: null, finishedAt: null, nextPrompt: RESUME_PROMPT,
    });
    expect(plan.limitedUntil()).toEqual(new Date(E * 1000));
    const last = store.events.list(a.id).at(-1)!;
    expect(last).toMatchObject({ kind: 'waiting', summary: waitingText(new Date(E * 1000)), detail: { resetsAt: new Date(E * 1000).toISOString() } });
    expect(emitted).toContainEqual({ type: 'task.event', event: last });
    expect(emitted).toContainEqual({ type: 'task.updated', task: expect.objectContaining({ id: a.id, status: 'waiting_for_plan' }) });
    expect(sched.activeCount()).toBe(0);
    const b = sched.create(body(1));
    expect(status(b.id)).toBe('queued');
    expect(engine.calls).toHaveLength(1);
  });

  it("M1: the work resumes a minute after the reset shown, so a clock a little ahead of Claude's meets no new limit", async () => {
    expect(RESET_GRACE_MS).toBe(60_000);
    build([LIMIT_THEN(), COST(0.02)]);
    const a = sched.create(body(0));
    await settle();
    expect(plan.limitedUntil()).toEqual(new Date(E * 1000)); // the reset shown is Claude's
    expect(store.events.list(a.id).at(-1)!.summary).toBe(waitingText(new Date(E * 1000)));
    await clockTo(E * 1000);
    sched.kick(); // a kick at the reset itself starts nothing yet
    expect(status(a.id)).toBe('waiting_for_plan');
    await clockTo(E * 1000 + RESET_GRACE_MS - 1);
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(engine.calls).toHaveLength(1);
    await clockTo(E * 1000 + RESET_GRACE_MS); // the timer alone
    await settle();
    expect(status(a.id)).toBe('done');
    expect(plan.limitedUntil()).toBeNull();
  });

  it("a restart after the plan's reset gets only the steps the task has left", async () => {
    build([[STEP, STEP, ...LIMIT_THEN()], COST(0.02)]);
    const a = sched.create(body(0));
    await settle();
    expect(status(a.id)).toBe('waiting_for_plan');
    await clockTo(E * 1000 + RESET_GRACE_MS);
    await settle();
    expect(engine.calls.map((c) => c.stepLimit)).toEqual([RUN_STEP_LIMIT, RUN_STEP_LIMIT - 2]);
  });

  it('a task that used all its steps before the reset stops at its limit, runs nothing, and continues with a full limit', async () => {
    build([LIMIT_THEN(), COST(0.02)]);
    const a = sched.create(body(0));
    await settle();
    store.tasks.update(a.id, { stepsUsed: RUN_STEP_LIMIT });
    await clockTo(E * 1000 + RESET_GRACE_MS);
    await settle();
    expect(status(a.id)).toBe('limit_reached');
    expect(engine.calls).toHaveLength(1);
    sched.resume(a.id);
    await settle();
    expect(engine.calls[1]!.stepLimit).toBe(RUN_STEP_LIMIT);
  });

  it('the snapshot keeps a waiting task however many tasks came after it', () => {
    const w = row({ status: 'waiting_for_plan', nextPrompt: RESUME_PROMPT });
    Array.from({ length: 55 }, () => row({ status: 'done' }));
    expect(sched.snapshotTasks().map((t) => t.id)).toContain(w.id);
  });

  it('a waiting task cannot be resumed or replied to by hand, and its agent stays busy for the fire check', async () => {
    build([LIMIT_THEN()]);
    const a = sched.create(body(0));
    await settle();
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(() => sched.resume(a.id)).toThrow(new ConflictError('Task cannot be resumed from its current state'));
    expect(() => sched.reply(a.id, 'x')).toThrow(ConflictError);
    expect(() => new Team({ store, roster, events: bus }).fire(agents[0]!)).toThrow(new ConflictError('Agent has queued or active tasks'));
  });

  it('a minute after the reset the timer alone resumes the waiting task in its own session, then the queue runs', async () => {
    concurrency = 1;
    build([LIMIT_THEN(), COST(0.02)]);
    const a = sched.create(body(0));
    await settle();
    const session = store.tasks.get(a.id)!.sessionId;
    expect(session).toBe('fake-session-1');
    const b = sched.create(body(1));
    const starts: Array<[number, TaskStatus]> = [];
    bus.subscribe((e) => {
      if (e.type === 'task.updated' && (e.task.status === 'working' || e.task.status === 'done')) starts.push([e.task.id, e.task.status]);
    });
    await clockTo(E * 1000 + RESET_GRACE_MS - 1);
    expect([status(a.id), status(b.id)]).toEqual(['waiting_for_plan', 'queued']);
    expect(engine.calls).toHaveLength(1);
    await clockTo(E * 1000 + RESET_GRACE_MS); // the timer clock moved from when A waited to then in all, and nothing called kick()
    await settle();
    expect(engine.calls[1]).toMatchObject({ prompt: RESUME_PROMPT, resumeSessionId: session });
    expect(starts).toEqual([[a.id, 'working'], [a.id, 'done'], [b.id, 'working'], [b.id, 'done']]);
    expect(sched.view(a.id)).toMatchObject({ status: 'done', costUsd: 0.01 });
    expect(plan.limitedUntil()).toBeNull();
  });

  it('waiting tasks resume oldest first, all before the queue', async () => {
    build([LIMIT_THEN(), LIMIT_THEN(), COST(0.02)]);
    const a = sched.create(body(0));
    const c = sched.create(body(1));
    await settle();
    expect([status(a.id), status(c.id)]).toEqual(['waiting_for_plan', 'waiting_for_plan']);
    concurrency = 1;
    const b = sched.create(body(2));
    const starts: number[] = [];
    bus.subscribe((e) => {
      if (e.type === 'task.updated' && e.task.status === 'working') starts.push(e.task.id);
    });
    await clockTo(E * 1000 + RESET_GRACE_MS);
    await settle();
    expect(starts).toEqual([a.id, c.id, b.id]);
    expect([a.id, c.id, b.id].map(status)).toEqual(['done', 'done', 'done']);
  });

  it('a waiting task goes before a newer queued task of its own agent', async () => {
    build([LIMIT_THEN(), COST(0.02)]);
    const a = sched.create(body(0));
    await settle();
    const b = sched.create(body(0));
    const starts: number[] = [];
    bus.subscribe((e) => {
      if (e.type === 'task.updated' && e.task.status === 'working') starts.push(e.task.id);
    });
    await clockTo(E * 1000 + RESET_GRACE_MS);
    await settle();
    expect(starts).toEqual([a.id, b.id]);
    expect([status(a.id), status(b.id)]).toEqual(['done', 'done']);
  });

  it('Stop moves a waiting task to stopped, and the reset leaves it stopped', async () => {
    build([LIMIT_THEN()]);
    const a = sched.create(body(0));
    await settle();
    expect(sched.stop(a.id)).toMatchObject({ status: 'stopped' });
    expect(store.tasks.get(a.id)).toMatchObject({ nextPrompt: null, finishedAt: nowDate.toISOString() });
    await clockTo(E * 1000 + RESET_GRACE_MS);
    await settle();
    expect(status(a.id)).toBe('stopped');
    expect(engine.calls).toHaveLength(1);
    expect(plan.limitedUntil()).toBeNull();
  });

  it("an owner Stop during a run that then hits the limit stays stopped, and the limit still holds", async () => {
    build([HOLD]);
    let finishRun!: (o: RunOutcome) => void;
    vi.spyOn(runner, 'run').mockImplementationOnce(() => new Promise<RunOutcome>((r) => { finishRun = r; }));
    const a = sched.create(body(0));
    sched.stop(a.id);
    finishRun({ status: 'waiting_for_plan', costUsd: 0.1, error: null, resetsAt: new Date(E * 1000) });
    await settle();
    expect(sched.view(a.id)).toMatchObject({ status: 'stopped', costUsd: 0.1, error: null });
    expect(plan.limitedUntil()).toEqual(new Date(E * 1000));
    expect(store.events.list(a.id).some((e) => e.kind === 'waiting')).toBe(false);
  });

  describe('extra usage stops every run (R21)', () => {
    /** Extra usage starts (still allowed): the run stops and waits for the reset at E. */
    const OVERAGE = (): FakeStep[] => [{ rateLimit: { status: 'allowed', isUsingOverage: true, resetsAt: E } }, { result: { costUsd: 0.01 } }];

    it('a run that reaches extra usage stops the others at once; each waits for the plan and all resume after the reset, waiting first', async () => {
      concurrency = 2;
      build([OVERAGE(), HOLD, COST(0.02), COST(0.03), COST(0.04)]);
      const a = sched.create(body(0));
      const b = sched.create(body(1));
      const c = sched.create(body(2));
      expect([status(a.id), status(b.id), status(c.id)]).toEqual(['working', 'working', 'queued']);
      await settle();
      expect(store.tasks.get(a.id)).toMatchObject({ status: 'waiting_for_plan', finishedAt: null, nextPrompt: RESUME_PROMPT, sessionId: 'fake-session-1' });
      expect(store.tasks.get(b.id)).toMatchObject({ status: 'waiting_for_plan', finishedAt: null, nextPrompt: RESUME_PROMPT, sessionId: 'fake-session-2' });
      expect(store.events.list(b.id).at(-1)).toMatchObject({ kind: 'waiting', summary: waitingText(new Date(E * 1000)) });
      expect(status(c.id)).toBe('queued');
      expect(plan.limitedUntil()).toEqual(new Date(E * 1000));
      expect(engine.calls).toHaveLength(2);
      const starts: number[] = [];
      bus.subscribe((e) => {
        if (e.type === 'task.updated' && e.task.status === 'working') starts.push(e.task.id);
      });
      await clockTo(E * 1000 + RESET_GRACE_MS);
      await settle();
      expect(starts).toEqual([a.id, b.id, c.id]);
      expect(engine.calls.slice(2, 4)).toMatchObject([
        { prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-1' },
        { prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-2' },
      ]);
      expect([a.id, b.id, c.id].map(status)).toEqual(['done', 'done', 'done']);
    });

    it('a plain rejected limit leaves the other runs going (spec §6.2.3)', async () => {
      concurrency = 2;
      build([LIMIT_THEN(), HOLD]);
      const a = sched.create(body(0));
      const b = sched.create(body(1));
      await vi.waitFor(() => expect(status(a.id)).toBe('waiting_for_plan'));
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      expect(status(b.id)).toBe('working');
      expect(engine.calls[1]!.abortSignal.aborted).toBe(false);
    });

    it("an owner Stop still wins over the stop for extra usage", async () => {
      concurrency = 2;
      build([OVERAGE()]);
      const realRun = runner.run.bind(runner);
      let finishB!: (o: RunOutcome) => void;
      vi.spyOn(runner, 'run')
        .mockImplementationOnce(() => new Promise<RunOutcome>((r) => { finishB = r; }))
        .mockImplementationOnce(realRun);
      const b = sched.create(body(1));
      const a = sched.create(body(0));
      await vi.waitFor(() => expect(status(a.id)).toBe('waiting_for_plan'));
      sched.stop(b.id);
      finishB({ status: 'stopped', costUsd: 0.1, error: null });
      await settle();
      expect(sched.view(b.id)).toMatchObject({ status: 'stopped', costUsd: 0.1 });
      expect(store.events.list(b.id).some((e) => e.kind === 'waiting')).toBe(false);
    });

    it('a shutdown while the others stop leaves them waiting for the plan, not interrupted', async () => {
      concurrency = 2;
      build([OVERAGE()]);
      const realRun = runner.run.bind(runner);
      let finishB!: (o: RunOutcome) => void;
      vi.spyOn(runner, 'run')
        .mockImplementationOnce(() => new Promise<RunOutcome>((r) => { finishB = r; }))
        .mockImplementationOnce(realRun);
      const b = sched.create(body(1));
      const a = sched.create(body(0));
      await vi.waitFor(() => expect(status(a.id)).toBe('waiting_for_plan'));
      sched.stopAll();
      finishB({ status: 'stopped', costUsd: 0, error: null });
      await settle();
      expect(status(b.id)).toBe('waiting_for_plan');
    });
  });

  it('a reset time already past waits 30 minutes, and nothing runs before then (Review Focus 1)', async () => {
    build([[{ limit: { resetsAt: Math.floor(nowDate.getTime() / 1000) - 60 } }, { result: { costUsd: 0.01 } }]]);
    const a = sched.create(body(0));
    await settle();
    const until = new Date(nowDate.getTime() + 30 * 60_000);
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(plan.limitedUntil()).toEqual(until);
    expect(store.events.list(a.id).at(-1)!.summary).toBe(waitingText(until));
    await clockTo(until.getTime() + RESET_GRACE_MS - 1000);
    sched.kick();
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(engine.calls).toHaveLength(1);
    await clockTo(until.getTime() + RESET_GRACE_MS);
    await settle();
    expect(engine.calls).toHaveLength(2);
    expect(status(a.id)).toBe('done');
  });

  it('a run that hits an earlier limit than the one in force waits for the later one, and its text says so (P9)', async () => {
    build([HOLD]);
    let finishRun!: (o: RunOutcome) => void;
    vi.spyOn(runner, 'run').mockImplementationOnce(() => new Promise<RunOutcome>((r) => { finishRun = r; }));
    const a = sched.create(body(0));
    plan.limit(new Date(E * 1000 + 3_600_000)); // another run's limit, set while this one was still going
    finishRun({ status: 'waiting_for_plan', costUsd: 0, error: null, resetsAt: new Date(E * 1000) });
    await settle();
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(plan.limitedUntil()).toEqual(new Date(E * 1000 + 3_600_000));
    expect(store.events.list(a.id).at(-1)).toMatchObject({
      kind: 'waiting', summary: waitingText(new Date(E * 1000 + 3_600_000)), detail: { resetsAt: new Date(E * 1000 + 3_600_000).toISOString() },
    });
  });

  it('one timer at a time, cleared by stopAll; a far reset never overflows the timer', async () => {
    build([LIMIT_THEN()]);
    sched.create(body(0));
    await settle();
    sched.kick();
    sched.kick();
    expect(vi.getTimerCount()).toBe(1);
    sched.stopAll();
    expect(vi.getTimerCount()).toBe(0);

    wire();
    const timeouts = vi.spyOn(globalThis, 'setTimeout');
    plan.limit(new Date(nowDate.getTime() + 40 * 24 * 3_600_000));
    sched.kick();
    expect(timeouts).toHaveBeenCalledTimes(1);
    expect(timeouts.mock.calls[0]![1]).toBe(2 ** 31 - 1);
  });

  it('a kick that finds the limit past clears the reset timer too', async () => {
    build([LIMIT_THEN()]);
    const a = sched.create(body(0));
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    nowDate = new Date(E * 1000 + RESET_GRACE_MS);
    sched.kick();
    expect(status(a.id)).toBe('working');
    expect(plan.limitedUntil()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    await settle();
  });

  it('a reset beyond the longest timer re-arms when the capped timer fires, and the work starts after the real reset', async () => {
    const start = nowDate.getTime();
    const reset = start + 40 * 24 * 3_600_000;
    build([[{ limit: { resetsAt: reset / 1000 } }, { result: { costUsd: 0.01 } }]]);
    const timeouts = vi.spyOn(globalThis, 'setTimeout');
    const a = sched.create(body(0));
    await settle();
    expect(plan.limitedUntil()).toEqual(new Date(reset));
    expect(timeouts.mock.calls.at(-1)![1]).toBe(2 ** 31 - 1);
    await clockTo(start + 2 ** 31 - 1); // the capped timer fires early
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(engine.calls).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    expect(timeouts.mock.calls.at(-1)![1]).toBe(reset + RESET_GRACE_MS - nowDate.getTime());
    await clockTo(reset + RESET_GRACE_MS - 1);
    expect(status(a.id)).toBe('waiting_for_plan');
    await clockTo(reset + RESET_GRACE_MS);
    await settle();
    expect(engine.calls).toHaveLength(2);
    expect(status(a.id)).toBe('done');
  });

  it('nothing double-starts when a kick and the timer both come at the reset', async () => {
    build([[{ limit: { resetsAt: E } }, ...HOLD]]);
    const a = sched.create(body(0));
    await settle();
    nowDate = new Date(E * 1000 + RESET_GRACE_MS);
    sched.kick();
    expect(status(a.id)).toBe('working');
    await vi.advanceTimersByTimeAsync(E * 1000);
    sched.kick();
    expect(engine.calls).toHaveLength(2);
    expect(sched.activeCount()).toBe(1);
  });

  it('nothing starts at the reset while not signed in; the sign-in kick starts it', async () => {
    build([LIMIT_THEN()]);
    const a = sched.create(body(0));
    await settle();
    signedIn = false;
    await clockTo(E * 1000 + RESET_GRACE_MS);
    expect(status(a.id)).toBe('waiting_for_plan');
    signedIn = true;
    sched.kick();
    await settle();
    expect(status(a.id)).toBe('done');
  });

  it('a restart while limited keeps the task waiting, starts nothing before the saved reset, and resumes at it (Review Focus 2)', async () => {
    build([LIMIT_THEN()]);
    const a = sched.create(body(0));
    await settle();
    restart();
    sched.recoverOnStartup();
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(plan.limitedUntil()).toEqual(new Date(E * 1000));
    sched.kick();
    await clockTo(E * 1000 + RESET_GRACE_MS - 1);
    sched.kick();
    expect(engine.calls).toHaveLength(1);
    expect(status(a.id)).toBe('waiting_for_plan');
    await clockTo(E * 1000 + RESET_GRACE_MS);
    await settle();
    expect(engine.calls[1]).toMatchObject({ prompt: RESUME_PROMPT, resumeSessionId: 'fake-session-1' });
    expect(status(a.id)).toBe('done');
    expect(plan.limitedUntil()).toBeNull();
  });

  it('a restart after the saved reset resumes the waiting task at the first kick, and clears the limit (Review Focus 2)', async () => {
    build([LIMIT_THEN()]);
    const a = sched.create(body(0));
    await settle();
    sched.stopAll();
    nowDate = new Date(E * 1000 + RESET_GRACE_MS);
    wire();
    sched.recoverOnStartup();
    expect(status(a.id)).toBe('waiting_for_plan');
    expect(engine.calls).toHaveLength(1);
    sched.kick();
    expect(status(a.id)).toBe('working');
    expect(plan.limitedUntil()).toBeNull();
    expect(store.settings.get('limitedUntil')).toBe('');
    await settle();
    expect(status(a.id)).toBe('done');
  });
});

describe('the task view', () => {
  it('never shows how many steps are used (internal)', () => {
    expect(sched.view(sched.create(body()).id)).not.toHaveProperty('stepsUsed');
  });

  it('never shows which provider owns the saved session (internal)', () => {
    const t = sched.create(body());
    store.tasks.update(t.id, { sessionProvider: 'chatgpt' });
    expect(sched.view(t.id)).not.toHaveProperty('sessionProvider');
    expect(sched.view(t.id).runningOn).toBeNull();
    store.tasks.update(t.id, { runProvider: 'chatgpt' });
    expect(sched.view(t.id)).not.toHaveProperty('runProvider');
    expect(sched.view(t.id).runningOn).toBe('chatgpt');
  });
});

describe('TaskScheduler: limits and sign-in per provider', () => {
  let claudeEngine: FakeEngine;
  let gptEngine: FakeEngine;
  let gptSignedIn: boolean;
  /** The fallback order; empty (fallback off) except in the fallback tests. */
  let order: Provider[];
  let E: number;
  const LIMIT_THEN = (): FakeStep[] => [{ limit: { resetsAt: E } }, { result: { costUsd: 0 } }];
  function wireBoth(claude: FakeStep[][], gpt: FakeStep[][]): void {
    claudeEngine = new FakeEngine(claude, { now: () => nowDate.getTime() });
    gptEngine = new FakeEngine(gpt, { now: () => nowDate.getTime() });
    plan = new PlanUsageStore({ store, events: bus, now: () => nowDate });
    runner = new Runner({
      engineFor: (p) => (p === 'chatgpt' ? gptEngine : claudeEngine), store, events: bus, approvals: approvalsRef, paths: appPaths(home), home,
      findings: SPIKE_FINDINGS, onTaskChanged: () => {}, onRateLimit: (m) => plan.record(m), now: () => nowDate,
    });
    sched = new TaskScheduler({
      store, runner, approvals: approvalsRef, events: bus,
      team: new Team({ store, roster, events: bus }),
      projects: new Projects({ store, events: bus, git: async () => {}, blockedRoots: [], home }),
      settings: () => ({ concurrency, providerOrder: order }),
      signedIn: (p) => (p === 'chatgpt' ? gptSignedIn : signedIn), onSignInFailed: (message) => onSignInFailed(message), now: () => nowDate, plan,
    });
  }
  /** Waits by the clock: a move between providers runs git, which takes as long as the computer needs. */
  async function until(cond: () => boolean): Promise<void> {
    const end = performance.now() + 4_000;
    while (performance.now() < end) {
      if (cond()) return;
      await new Promise((r) => setImmediate(r));
    }
    throw new Error('until: never true');
  }
  async function clockTo(ms: number): Promise<void> {
    const step = ms - nowDate.getTime();
    nowDate = new Date(ms);
    await vi.advanceTimersByTimeAsync(step);
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    E = Math.floor(nowDate.getTime() / 1000) + 2 * 3600;
    gptSignedIn = true;
    order = [];
    for (const i of [1, 2]) store.agents.update(agents[i]!, { provider: 'chatgpt', model: 'default' });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('a Claude limit holds only Claude work: ChatGPT work keeps starting', async () => {
    wireBoth([LIMIT_THEN()], [COST(0)]);
    const a = sched.create(body(0));
    await until(() => status(a.id) === 'waiting_for_plan');
    const b = sched.create(body(1));
    await until(() => status(b.id) === 'done');
    expect(plan.limitedUntil('claude')).toEqual(new Date(E * 1000));
    expect(plan.limitedUntil('chatgpt')).toBeNull();
  });

  it('a ChatGPT limit holds only ChatGPT work, says ChatGPT, and resumes by itself at its reset', async () => {
    wireBoth([COST(0.01)], [LIMIT_THEN(), COST(0)]);
    const b = sched.create(body(1));
    await until(() => status(b.id) === 'waiting_for_plan');
    expect(store.events.list(b.id).at(-1)!.summary).toBe(`Waiting for your ChatGPT plan · resets ${formatResetTime(new Date(E * 1000), nowDate)}`);
    expect(plan.limitedUntil('chatgpt')).toEqual(new Date(E * 1000));
    expect(plan.limitedUntil()).toBeNull();
    const a = sched.create(body(0));
    await until(() => status(a.id) === 'done');
    const c = sched.create(body(2));
    expect(status(c.id)).toBe('queued'); // another ChatGPT agent's work waits for ChatGPT too
    await clockTo(E * 1000 + RESET_GRACE_MS);
    await until(() => status(b.id) === 'done');
  });

  it('a Claude limit saved before providers existed still holds Claude work', async () => {
    store.settings.set('limitedUntil', new Date(E * 1000).toISOString());
    wireBoth([COST(0)], [COST(0)]);
    const a = sched.create(body(0));
    const b = sched.create(body(1));
    await until(() => status(b.id) === 'done');
    expect(status(a.id)).toBe('queued');
  });

  it('paid extra usage on ChatGPT parks only ChatGPT runs', async () => {
    wireBoth([HOLD], [HOLD, [{ rateLimit: { status: 'allowed', resetsAt: E, isUsingOverage: true } }, { result: { costUsd: 0 } }]]);
    const a = sched.create(body(0));
    const c = sched.create(body(2));
    await until(() => status(c.id) === 'working' && status(a.id) === 'working');
    const b = sched.create(body(1));
    await until(() => status(b.id) === 'waiting_for_plan' && status(c.id) === 'waiting_for_plan');
    expect(status(a.id)).toBe('working');
  });

  it('a task whose session is another provider\'s starts over with its brief, not a bare "continue"', async () => {
    wireBoth([], [COST(0)]);
    const t = row({ agentId: agents[1]!, status: 'queued', sessionId: 's1', nextPrompt: RESUME_PROMPT, startedAt: null, finishedAt: null, instructions: 'Build the page' });
    sched.kick();
    await until(() => status(t.id) === 'done');
    expect(gptEngine.calls[0]!.prompt).toBe(buildFirstPrompt('the brief', 'Build the page'));
    expect(gptEngine.calls[0]!.resumeSessionId).toBeUndefined();
  });

  it('a reply to such a task keeps the reply after the brief', async () => {
    wireBoth([], [COST(0)]);
    const t = row({ agentId: agents[1]!, status: 'queued', sessionId: 's1', nextPrompt: 'Use blue', startedAt: null, finishedAt: null, instructions: 'Build the page' });
    sched.kick();
    await until(() => status(t.id) === 'done');
    expect(gptEngine.calls[0]!.prompt).toBe(`${buildFirstPrompt('the brief', 'Build the page')}\n\nUse blue`);
  });

  it('a ChatGPT task at its step limit resumes', () => {
    wireBoth([], [HOLD]);
    const t = row({ agentId: agents[1]!, status: 'limit_reached', sessionId: 'th_1', sessionProvider: 'chatgpt' });
    expect(sched.resume(t.id).status).toBe('working');
  });

  describe('falling back (spec §6)', () => {
    beforeEach(() => {
      order = ['claude', 'chatgpt', 'gemini'];
    });
    const lastProviderEvent = (id: number) => store.events.list(id).filter((e) => e.kind === 'provider').at(-1)?.summary;

    it('recovers a handoff after sign-in checks without double charging or starting during startup', async () => {
      wireBoth([], [COST(0)]);
      plan.limit(new Date(E * 1000));
      const t = row({ status: 'waiting_for_plan', costUsd: 0.75, finishedAt: null, nextPrompt: null });
      store.events.append(t.id, 'said', 'Page edited');
      gptSignedIn = false;
      sched.recoverOnStartup();
      sched.recoverOnStartup();
      expect(store.events.list(t.id).filter((e) => e.kind === 'waiting')).toHaveLength(1);
      expect(store.events.list(t.id).at(-1)!.summary).toContain('Waiting for your Claude plan');
      sched.kick();
      expect(status(t.id)).toBe('waiting_for_plan');
      expect(gptEngine.calls).toHaveLength(0);
      gptSignedIn = true;
      sched.kick();
      sched.kick();
      await until(() => status(t.id) === 'done');
      expect(gptEngine.calls).toHaveLength(1);
      expect(gptEngine.calls[0]!.prompt).toContain('Agent: Page edited');
      expect(store.tasks.get(t.id)!.costUsd).toBe(0.75);
      expect(lastProviderEvent(t.id)).toBe('Continued on ChatGPT (Claude reached its limit)');
    });

    it('resumes the original session if the limit expired before recovery', async () => {
      wireBoth([COST(0)], []);
      plan.limit(new Date(E * 1000));
      nowDate = new Date(E * 1000 + RESET_GRACE_MS);
      const t = row({ status: 'waiting_for_plan', finishedAt: null, nextPrompt: null });
      sched.recoverOnStartup();
      expect(claudeEngine.calls).toHaveLength(0);
      sched.kick();
      await until(() => status(t.id) === 'done');
      expect(claudeEngine.calls[0]).toMatchObject({ resumeSessionId: 's1', prompt: RESUME_PROMPT });
      expect(store.events.list(t.id).some((e) => e.kind === 'waiting' || e.kind === 'provider')).toBe(false);
    });

    it('records the new reset time on recovery after consecutive limits with no intervening event', () => {
      wireBoth([], []);
      const earlier = new Date(E * 1000);
      const later = new Date((E + 3600) * 1000);
      plan.limit(later);
      const t = row({ status: 'waiting_for_plan', finishedAt: null, nextPrompt: null });
      store.events.append(t.id, 'waiting', 'Waiting for your Claude plan · resets earlier', { resetsAt: earlier.toISOString() });
      sched.recoverOnStartup();
      sched.recoverOnStartup();
      const waits = store.events.list(t.id).filter((e) => e.kind === 'waiting');
      expect(waits).toHaveLength(2);
      expect((waits[1]!.detail as { resetsAt?: string } | null)?.resetsAt).toBe(later.toISOString());
      expect(waits[1]!.summary).toContain('Waiting for your Claude plan');
    });

    it('git is not run in the folder when the run was kept off the internet: its files may be hostile', async () => {
      const git = vi.spyOn(handoff, 'gitChanges');
      try {
        wireBoth([], [COST(0), COST(0)]);
        plan.limit(new Date(E * 1000));
        const a = store.automations.insert({
          name: 'Files', enabled: true, startJson: JSON.stringify({ kind: 'files', folder: 'Inbox', internet: false }), nextRunAt: null, offReason: null,
          createdAt: nowDate.toISOString(), updatedAt: nowDate.toISOString(), deletedAt: null,
        });
        const run = (internet: boolean) => store.automationRuns.insert({
          automationId: a.id, trigger: 'files', dueAt: nowDate.toISOString(), createdAt: nowDate.toISOString(), skipReason: null, skipCount: 0, resumed: false,
          unattended: true, asksClosed: false, internet,
        });
        for (const [internet, calls] of [[false, 0], [true, 1]] as const) {
          const t = row({ status: 'waiting_for_plan', finishedAt: null, nextPrompt: null, automationRunId: run(internet).id });
          sched.kick();
          await until(() => status(t.id) === 'done');
          expect(git, `internet: ${internet}`).toHaveBeenCalledTimes(calls);
        }
        expect(gptEngine.calls[0]!.prompt).toContain('No git summary of the project folder is available.');
      } finally {
        git.mockRestore();
      }
    });

    it('a Claude limit moves the task to ChatGPT, from a handoff, and finishes there', async () => {
      wireBoth([[{ say: 'I edited the page' }, ...LIMIT_THEN()]], [COST(0)]);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'done');
      expect(lastProviderEvent(a.id)).toBe('Continued on ChatGPT (Claude reached its limit)');
      const prompt = gptEngine.calls[0]!.prompt;
      expect(prompt).toContain('Claude worked on this task before you and reached its plan limit.');
      expect(prompt).toContain('Agent: I edited the page');
      expect(gptEngine.calls[0]).toMatchObject({ model: 'default', resumeSessionId: undefined });
      expect(sched.view(a.id).runningOn).toBe('chatgpt');
      expect(store.agents.get(agents[0]!)!.provider).toBe('claude'); // the agent's own provider never changes
    });

    it('an automation run for files that moves still says which files, and stays offline (file triggers spec §7, §8.1)', async () => {
      wireBoth([LIMIT_THEN()], [COST(0)]);
      const runId = newFileRun();
      const t = sched.create(body(0), { automationRunId: runId });
      await until(() => status(t.id) === 'done');
      const { prompt, offline } = gptEngine.calls[0]!;
      expect(prompt).toContain('reached its plan limit');
      expect(prompt).toContain(`${AUTOMATED_RUN_NOTE}\n\n${filesNote(store.automationRuns.get(runId)!, null)}`);
      expect(offline).toBe(true);
      expect(store.tasks.get(t.id)!.instructions).toBe('do it');
    });

    it('resumes a stopped, queued fallback with the original handoff exactly once', async () => {
      wireBoth([[{ say: 'I edited the page' }, ...LIMIT_THEN()]], [HOLD, COST(0)]);
      const a = sched.create(body(0));
      concurrency = 0; // Hold the next run in the queue after the first provider reaches its limit.
      await until(() => status(a.id) === 'queued' && sched.view(a.id).runningOn === 'chatgpt');
      const handoff = store.tasks.get(a.id)!.nextPrompt;
      expect(handoff).toContain('Agent: I edited the page');
      expect(sched.stop(a.id).status).toBe('stopped');
      expect(gptEngine.calls).toHaveLength(0);

      concurrency = 1;
      sched.resume(a.id);
      await until(() => store.tasks.get(a.id)!.sessionId !== null);
      expect(gptEngine.calls[0]!.prompt).toBe(handoff);
      expect(store.tasks.get(a.id)!.nextPrompt).toBeNull();
      const session = store.tasks.get(a.id)!.sessionId;
      sched.stop(a.id);
      await until(() => status(a.id) === 'stopped');
      sched.resume(a.id);
      await until(() => status(a.id) === 'done');
      expect(gptEngine.calls).toHaveLength(2);
      expect(gptEngine.calls[1]).toMatchObject({ prompt: RESUME_PROMPT, resumeSessionId: session });
    });

    it('preserves a queued return handoff when stopped before the primary provider starts', async () => {
      wireBoth([COST(0)], []);
      concurrency = 0;
      const t = row({ status: 'queued', runProvider: 'chatgpt', sessionId: 'th_1', sessionProvider: 'chatgpt', finishedAt: null });
      store.events.append(t.id, 'said', 'The tests are ready');
      sched.kick();
      await until(() => lastProviderEvent(t.id) === 'Back on Claude');
      const handoff = store.tasks.get(t.id)!.nextPrompt;
      expect(handoff).toContain('Agent: The tests are ready');
      expect(sched.view(t.id).runningOn).toBeNull();
      sched.stop(t.id);
      concurrency = 1;
      sched.resume(t.id);
      await until(() => status(t.id) === 'done');
      expect(claudeEngine.calls[0]!.prompt).toBe(handoff);
    });

    it('keeps the note when an automation\'s run falls back', async () => {
      wireBoth([LIMIT_THEN()], [COST(0)]);
      const a = sched.create(body(0), { automationRunId: newRun(newAutomation()) });
      await until(() => status(a.id) === 'done');
      expect(gptEngine.calls[0]!.prompt).toContain(AUTOMATED_RUN_NOTE);
    });

    it('keeps the queued fallback handoff and owner reply across another stop', async () => {
      wireBoth([[{ say: 'I edited the page' }, ...LIMIT_THEN()]], [COST(0)]);
      const a = sched.create(body(0));
      concurrency = 0;
      await until(() => status(a.id) === 'queued' && sched.view(a.id).runningOn === 'chatgpt');
      const handoff = store.tasks.get(a.id)!.nextPrompt;
      expect(handoff).toContain('Agent: I edited the page');
      sched.stop(a.id);
      sched.reply(a.id, 'Check the links');
      sched.stop(a.id);
      concurrency = 1;
      sched.resume(a.id);
      await until(() => status(a.id) === 'done');
      expect(gptEngine.calls[0]!.prompt).toBe(`${handoff}\n\nCheck the links`);
    });

    it('with ChatGPT signed out it waits for Claude', async () => {
      gptSignedIn = false;
      wireBoth([LIMIT_THEN()], []);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'waiting_for_plan');
      await settle();
      expect(status(a.id)).toBe('waiting_for_plan');
      expect(lastProviderEvent(a.id)).toBeUndefined();
    });

    it('a provider that cannot run yet (Gemini) is skipped, even first in the order', async () => {
      order = ['gemini', 'chatgpt', 'claude'];
      wireBoth([LIMIT_THEN()], [COST(0)]);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'done');
      expect(lastProviderEvent(a.id)).toBe('Continued on ChatGPT (Claude reached its limit)');
    });

    it('with every provider limited it waits, without bouncing between them', async () => {
      wireBoth([LIMIT_THEN()], [LIMIT_THEN()]);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'waiting_for_plan' && gptEngine.calls.length === 1);
      await settle();
      expect(status(a.id)).toBe('waiting_for_plan');
      expect(claudeEngine.calls).toHaveLength(1);
      expect(store.events.list(a.id).filter((e) => e.kind === 'provider')).toHaveLength(1);
    });

    it('when Claude resets, the next step goes back to Claude from a handoff', async () => {
      wireBoth([LIMIT_THEN(), COST(0)], [[{ say: 'half done' }, ...LIMIT_THEN()]]);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'waiting_for_plan' && gptEngine.calls.length === 1);
      await settle();
      await clockTo(E * 1000 + RESET_GRACE_MS);
      await until(() => status(a.id) === 'done');
      expect(lastProviderEvent(a.id)).toBe('Back on Claude');
      expect(claudeEngine.calls).toHaveLength(2);
      expect(claudeEngine.calls[1]!.prompt).toContain('ChatGPT worked on this task while Claude was at its plan limit.');
      expect(claudeEngine.calls[1]!.prompt).toContain('Agent: half done');
      expect(sched.view(a.id).runningOn).toBeNull();
    });

    it('a move to another provider and back never starts the step limit again', async () => {
      wireBoth([[STEP, ...LIMIT_THEN()], COST(0)], [[STEP, STEP, ...LIMIT_THEN()]]);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'waiting_for_plan' && gptEngine.calls.length === 1);
      await settle();
      await clockTo(E * 1000 + RESET_GRACE_MS);
      await until(() => status(a.id) === 'done');
      expect(gptEngine.calls.map((c) => c.stepLimit)).toEqual([RUN_STEP_LIMIT - 1]);
      expect(claudeEngine.calls.map((c) => c.stepLimit)).toEqual([RUN_STEP_LIMIT, RUN_STEP_LIMIT - 3]);
    });

    it('keeps the fallback session if Claude signs out while preparing the return handoff', async () => {
      wireBoth([], [COST(0)]);
      const t = row({
        status: 'queued', runProvider: 'chatgpt', sessionId: 'th_1', sessionProvider: 'chatgpt',
        nextPrompt: 'Check the page', finishedAt: null,
      });
      sched.kick();
      // The return started synchronously, but reading the project changes yields to the event loop.
      signedIn = false;
      await until(() => status(t.id) === 'done' || lastProviderEvent(t.id) !== undefined);
      expect(lastProviderEvent(t.id)).toBeUndefined();
      expect(claudeEngine.calls).toHaveLength(0);
      expect(gptEngine.calls[0]).toMatchObject({ resumeSessionId: 'th_1', prompt: 'Check the page' });
      expect(status(t.id)).toBe('done');
    });

    it('a fallback run that is working is never interrupted to go back', async () => {
      wireBoth([LIMIT_THEN()], [HOLD]);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'working' && gptEngine.calls.length === 1);
      await clockTo(E * 1000 + RESET_GRACE_MS);
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      expect(status(a.id)).toBe('working');
      expect(sched.view(a.id).runningOn).toBe('chatgpt');
      expect(claudeEngine.calls).toHaveLength(1);
    });

    it('the owner\'s Stop is never turned into a fallback', async () => {
      wireBoth([HOLD], []);
      const a = sched.create(body(0));
      await until(() => status(a.id) === 'working');
      sched.stop(a.id);
      await until(() => status(a.id) === 'stopped');
      expect(gptEngine.calls).toHaveLength(0);
    });
  });

  it('with ChatGPT signed out its work stays queued while Claude work runs', async () => {
    gptSignedIn = false;
    wireBoth([COST(0.01)], [COST(0)]);
    const b = sched.create(body(1));
    const a = sched.create(body(0));
    await until(() => status(a.id) === 'done');
    expect(status(b.id)).toBe('queued');
    expect(gptEngine.calls).toHaveLength(0);
  });
});
