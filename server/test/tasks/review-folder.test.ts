import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RESUME_PROMPT, REVIEW_NEEDS_CLAUDE, type CreateTaskBody, type Provider, type ServerEvent } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Approvals } from '../../src/approvals/approvals.js';
import { RESET_GRACE_MS } from '../../src/claude/limits.js';
import { PlanUsageStore } from '../../src/claude/plan-usage.js';
import { appPaths } from '../../src/config/paths.js';
import { AbortError, ConflictError } from '../../src/errors.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { Projects } from '../../src/projects/projects.js';
import { reviewNote } from '../../src/reviews/note.js';
import { FakeEngine, type FakeStep } from '../../src/runner/fake-engine.js';
import { Runner } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';
import type { Store, TaskRow } from '../../src/store/types.js';
import { TaskScheduler, type Workplace } from '../../src/tasks/scheduler.js';
import { Team } from '../../src/team/team.js';

const T = '2026-12-01T10:00:00.000Z';
const OK: FakeStep[] = [{ say: 'The review' }, { result: { costUsd: 0 } }];
const HOLD: FakeStep[] = [{ waitForAbort: true }];
const LIMIT: FakeStep[] = [{ limit: { resetsInS: 3600 } }, ...OK];

let base: string;
let store: Store;
let bus: EventBus;
let approvals: Approvals;
let plan: PlanUsageStore;
let engines: Record<'claude' | 'chatgpt', FakeEngine>;
let sched: TaskScheduler;
let projectId: number;
let agentId: number;
let otherId: number;
let now: number;
let order: Provider[];
let log: string[];
let events: ServerEvent[];
/** What a test does instead of preparing the folder. */
let prepare: (task: TaskRow, signal: AbortSignal) => Promise<Workplace>;

const folderOf = (id: number): string => join(base, 'copies', String(id));
const ready = (task: TaskRow): Workplace => {
  mkdirSync(folderOf(task.id), { recursive: true });
  return {
    folder: folderOf(task.id),
    release: async () => {
      await new Promise((r) => setImmediate(r));
      log.push(`release ${task.id}`);
      rmSync(folderOf(task.id), { recursive: true });
    },
  };
};
/** Prepares until it is stopped. */
const slow = (_t: TaskRow, signal: AbortSignal): Promise<Workplace> =>
  new Promise((_, reject) => signal.addEventListener('abort', () => {
    log.push('stopped preparing');
    reject(new AbortError('Stopped'));
  }));

/** A fresh runner and scheduler on the same store, as after a start. */
function wire(claude: FakeStep[][], chatgpt: FakeStep[][] = [], o: { workplace?: boolean } = {}): void {
  const at = () => new Date(now);
  engines = { claude: new FakeEngine(claude, { now: () => now }), chatgpt: new FakeEngine(chatgpt, { now: () => now }) };
  plan = new PlanUsageStore({ store, events: bus, now: at });
  const runner = new Runner({
    engineFor: (p) => engines[p === 'chatgpt' ? 'chatgpt' : 'claude'], store, events: bus, approvals, paths: appPaths(join(base, 'home')), home: join(base, 'home'), findings: SPIKE_FINDINGS,
    onTaskChanged: () => {}, onRateLimit: (m) => plan.record(m), now: at,
  });
  sched = new TaskScheduler({
    store, runner, approvals, events: bus, plan, now: at,
    team: new Team({ store, roster: { get: () => undefined, divisions: () => [] }, events: bus }),
    projects: new Projects({ store, events: bus, git: async () => {}, blockedRoots: [], home: join(base, 'home') }),
    settings: () => ({ concurrency: 3, providerOrder: order }), signedIn: () => true,
    ...(o.workplace === false ? {} : {
      workplace: (task: TaskRow, signal: AbortSignal) => {
        log.push(`prepare ${task.id}`);
        return prepare(task, signal);
      },
    }),
  });
}

const body = (o: Partial<CreateTaskBody> = {}): CreateTaskBody => ({ agentId, projectId, instructions: 'Review it.', ...o });
const run = (o: object = {}) => {
  const a = store.automations.insert({ name: 'A', enabled: true, startJson: '{"kind":"pull_request","authors":"mine"}', nextRunAt: null, offReason: null, createdAt: T, updatedAt: T, deletedAt: null });
  return store.automationRuns.insert({
    automationId: a.id, trigger: 'pull_request', dueAt: T, createdAt: T, skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false, internet: false,
    pullJson: JSON.stringify({ repo: 'acme/shop', number: 93, title: 'Add a cart', sha: null }), ...o,
  });
};
const review = (o: Partial<CreateTaskBody> = {}): number => sched.create(body(o), { automationRunId: run().id }).id;
const row = (id: number): TaskRow => store.tasks.get(id)!;
const until = (id: number, status: string) => vi.waitFor(() => expect(row(id).status).toBe(status), { interval: 1 });
const calls = () => engines.claude.calls;
const agent = (i: number, provider: Provider = 'claude'): number => store.agents.insert({
  rosterSlug: `a${i}`, division: 'engineering', nickname: `Agent${i}`, emoji: 'x', color: '#fff', provider, model: 'claude-opus-5-5',
  personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: i, hiredAt: T, firedAt: null,
}).id;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'review-folder-'));
  for (const d of ['home', 'proj']) mkdirSync(join(base, d));
  store = openStore(':memory:');
  bus = new EventBus();
  events = [];
  bus.subscribe((e) => events.push(e));
  approvals = new Approvals({ store, events: bus, onPendingChanged: (id, n) => sched.onPendingChanged(id, n) });
  agentId = agent(0);
  otherId = agent(1);
  projectId = store.projects.insert({ name: 'P', folderPath: join(base, 'proj'), brief: 'the brief', createdAt: T }).id;
  now = Date.parse(T);
  order = [];
  log = [];
  prepare = async (t) => ready(t);
});
afterEach(async () => {
  sched.stopAll();
  await vi.waitFor(() => expect(sched.activeCount()).toBe(0), { interval: 1 });
  store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('a review works in the folder it is given (GitHub trigger spec §7)', () => {
  it('runs there, and gives it back before anything else happens', async () => {
    wire([OK, OK]);
    const first = review();
    const second = review();
    await until(second, 'done');
    expect(calls().map((c) => c.cwd)).toEqual([folderOf(first), folderOf(second)]);
    expect(log).toEqual([`prepare ${first}`, `release ${first}`, `prepare ${second}`, `release ${second}`]);
    const pull = { pullJson: JSON.stringify({ repo: 'acme/shop', number: 93, title: 'Add a cart', sha: null }) };
    expect(calls()[0]!.prompt).toBe(`Project brief:\nthe brief\n\nTask:\nReview it.\n\n${reviewNote(pull)}`);
    expect(row(first).nextPrompt).toBeNull();
  });
  it('says what it is doing while it is prepared', async () => {
    wire([OK]);
    let go = (): void => {};
    prepare = async (t) => {
      await new Promise<void>((r) => (go = r));
      return ready(t);
    };
    const id = review();
    expect(sched.view(id)).toMatchObject({ status: 'working', currentAction: 'Getting the pull request' });
    expect(events.some((e) => e.type === 'task.updated' && e.task.currentAction === 'Getting the pull request')).toBe(true);
    go();
    await until(id, 'done');
    expect(sched.view(id).currentAction).toBeNull();
  });
  it.each([
    ['failed', [{ throw: 'boom' }]], ['waiting_for_plan', LIMIT],
  ] as [string, FakeStep[]][])('gives it back once when the run ends %s', async (status, steps) => {
    wire([steps]);
    const id = review();
    await until(id, status);
    expect(log).toEqual([`prepare ${id}`, `release ${id}`]);
  });
  it('gives it back when the owner stops the agent', async () => {
    wire([HOLD]);
    const id = review();
    await vi.waitFor(() => expect(calls()).toHaveLength(1));
    sched.stop(id);
    await until(id, 'stopped');
    expect(log).toEqual([`prepare ${id}`, `release ${id}`]);
  });
  it('asks for it again for a reply and for Continue', async () => {
    wire([OK, [{ throw: 'boom' }], OK]);
    const id = review();
    await until(id, 'done');
    sched.reply(id, 'Shorter.');
    await until(id, 'failed');
    sched.resume(id);
    await until(id, 'done');
    expect(calls().map((c) => [c.cwd, c.prompt])).toEqual([[folderOf(id), expect.any(String)], [folderOf(id), 'Shorter.'], [folderOf(id), RESUME_PROMPT]]);
    expect(log.filter((l) => l.startsWith('prepare'))).toHaveLength(3);
  });
  it('a folder that can\'t be given back doesn\'t change how the run ended', async () => {
    wire([OK]);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    prepare = async (t) => ({ ...ready(t), release: () => Promise.reject(new Error('busy')) });
    const id = review();
    await until(id, 'done');
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });
  it('needs no project folder', async () => {
    wire([OK, OK]);
    rmSync(join(base, 'proj'), { recursive: true });
    const id = review();
    await until(id, 'done');
    sched.reply(id, 'Shorter.');
    await until(id, 'done');
    expect(() => sched.create(body())).toThrow('Project folder not found'); // others still do
  });
});

describe('a review whose folder can\'t be prepared', () => {
  it('fails with the reason, and its first prompt isn\'t lost', async () => {
    wire([OK]);
    prepare = () => Promise.reject(new ConflictError('Sign in to GitHub in Settings first.'));
    const id = review();
    await until(id, 'failed');
    expect(row(id).error).toBe('Sign in to GitHub in Settings first.');
    expect(calls()).toHaveLength(0);
    prepare = async (t) => ready(t);
    sched.resume(id);
    await until(id, 'done');
    expect(calls()[0]!.prompt).toMatch(/^Project brief:\nthe brief\n\nTask:\nReview it\./);
  });
  it('says so for an error of the disk too', async () => {
    wire([]);
    prepare = () => Promise.reject(new Error('EACCES: permission denied'));
    const id = review();
    await until(id, 'failed');
    expect(row(id).error).toBe("The pull request couldn't be prepared: EACCES: permission denied");
  });
  it('stops without an agent when it isn\'t needed any more', async () => {
    wire([]);
    prepare = async () => ({ skipped: true });
    const id = review();
    await until(id, 'stopped');
    expect(row(id).error).toBeNull();
    expect(calls()).toHaveLength(0);
  });
  it('fails when nothing prepares folders', async () => {
    wire([], [], { workplace: false });
    const id = review();
    await until(id, 'failed');
    expect(calls()).toHaveLength(0);
  });
});

describe('while the folder is prepared', () => {
  beforeEach(() => void (prepare = slow));
  const preparing = async (id: number) => vi.waitFor(() => expect(sched.view(id).currentAction).toBe('Getting the pull request'));

  it('Stop ends it', async () => {
    wire([]);
    const id = review();
    await preparing(id);
    sched.stop(id);
    await until(id, 'stopped');
    expect(log).toEqual([`prepare ${id}`, 'stopped preparing']);
  });
  it('a stop that comes as it gets ready starts no agent, and gives it back', async () => {
    wire([OK]);
    prepare = async (t) => {
      const place = ready(t);
      sched.stop(t.id);
      return place;
    };
    const id = review();
    await until(id, 'stopped');
    expect(calls()).toHaveLength(0);
    expect(log).toEqual([`prepare ${id}`, `release ${id}`]);
  });
  it('a shutdown interrupts it', async () => {
    wire([]);
    const id = review();
    await preparing(id);
    sched.stopAll();
    await until(id, 'interrupted');
  });
  it('another run\'s paid extra usage makes it wait for the plan', async () => {
    wire([[{ rateLimit: { status: 'allowed', isUsingOverage: true, resetsInS: 3600 } }, ...HOLD]]);
    const id = review();
    await preparing(id);
    const other = sched.create(body({ agentId: otherId }));
    await until(other.id, 'waiting_for_plan');
    await until(id, 'waiting_for_plan');
    expect(log).toContain('stopped preparing');
    expect(row(id).nextPrompt).toMatch(/^Project brief:/);
  });
});

describe('what the owner wrote isn\'t lost while the folder is prepared', () => {
  /** A finished review whose reply "Shorter." is being prepared. */
  const replied = async (): Promise<number> => {
    wire([OK, OK]);
    const id = review();
    await until(id, 'done');
    prepare = slow;
    sched.reply(id, 'Shorter.');
    await vi.waitFor(() => expect(sched.view(id).currentAction).toBe('Getting the pull request'));
    return id;
  };
  const last = () => calls().at(-1)!.prompt;

  it('after a stop, with Continue', async () => {
    const id = await replied();
    sched.stop(id);
    await until(id, 'stopped');
    prepare = async (t) => ready(t);
    sched.resume(id);
    await until(id, 'done');
    expect(last()).toBe('Shorter.');
  });
  it('after a stop, with another reply', async () => {
    const id = await replied();
    sched.stop(id);
    await until(id, 'stopped');
    prepare = async (t) => ready(t);
    sched.reply(id, 'And kinder.');
    await until(id, 'done');
    expect(last()).toBe('Shorter.\n\nAnd kinder.');
  });
  it('after a stop in the queue', async () => {
    wire([OK, HOLD, OK]);
    const id = review();
    await until(id, 'done');
    const busy = sched.create(body()); // the agent's other work
    sched.reply(id, 'Shorter.');
    expect(row(id).status).toBe('queued');
    sched.stop(id);
    sched.stop(busy.id);
    await until(busy.id, 'stopped');
    sched.resume(id);
    await until(id, 'done');
    expect(last()).toBe('Shorter.');
  });
  it('after a crash', async () => {
    const id = await replied();
    const crashed = sched;
    wire([OK]);
    sched.recoverOnStartup();
    expect(row(id).status).toBe('interrupted');
    crashed.stopAll();
    await vi.waitFor(() => expect(crashed.activeCount()).toBe(0));
    store.tasks.update(id, { status: 'interrupted' });
    prepare = async (t) => ready(t);
    sched.resume(id);
    await until(id, 'done');
    expect(last()).toBe('Shorter.');
  });
  it('a stopped Continue isn\'t repeated in front of a reply', async () => {
    wire([[{ throw: 'boom' }], OK]);
    const id = review();
    await until(id, 'failed');
    prepare = slow;
    sched.resume(id);
    await vi.waitFor(() => expect(sched.view(id).currentAction).toBe('Getting the pull request'));
    sched.stop(id);
    await until(id, 'stopped');
    prepare = async (t) => ready(t);
    sched.reply(id, 'Shorter.');
    await until(id, 'done');
    expect(last()).toBe('Shorter.');
  });
});

describe('a review stays on Claude', () => {
  beforeEach(() => void (order = ['chatgpt', 'claude']));
  it('waits at the plan\'s limit while ChatGPT is free, and goes on by itself after the reset', async () => {
    wire([LIMIT], [OK]);
    const id = review();
    await until(id, 'waiting_for_plan');
    sched.kick();
    await new Promise((r) => setTimeout(r, 10));
    expect(row(id)).toMatchObject({ status: 'waiting_for_plan', runProvider: null });
    now += 3600_000 + RESET_GRACE_MS + 1_000;
    sched.kick();
    await until(id, 'done');
    expect(engines.chatgpt.calls).toHaveLength(0);
    expect(calls()).toHaveLength(2);
    expect(log.filter((l) => l.startsWith('prepare'))).toHaveLength(2);
  });
  it('an ordinary automation task in its place moves to ChatGPT, as before', async () => {
    wire([LIMIT], [OK]);
    const { id } = sched.create(body(), { automationRunId: run({ trigger: 'files', pullJson: null }).id });
    await until(id, 'done');
    expect(engines.chatgpt.calls).toHaveLength(1);
  });
  it('doesn\'t start on an agent that was switched to ChatGPT, nor download anything for it', async () => {
    wire([], [OK]);
    store.agents.update(agentId, { provider: 'chatgpt' });
    const id = review();
    await until(id, 'failed');
    expect(row(id).error).toBe(REVIEW_NEEDS_CLAUDE);
    expect(log).toEqual([]);
    store.agents.update(agentId, { provider: 'claude' });
    wire([OK]);
    sched.resume(id);
    await until(id, 'done');
    expect(calls()[0]!.prompt).toMatch(/^Project brief:/);
  });
});
