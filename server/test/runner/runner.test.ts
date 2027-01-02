import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { NOT_SIGNED_IN_MESSAGE, RATE_LIMIT_MESSAGE, SIGN_IN_EXPIRED_MESSAGE, SUBSCRIPTION_ONLY_MESSAGE } from '../../src/runner/explain-error.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CEO_DIVISION, REVIEW_NEEDS_CLAUDE, RUN_STEP_LIMIT, type ServerEvent } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Approvals } from '../../src/approvals/approvals.js';
import { appPaths } from '../../src/config/paths.js';
import { EventBus } from '../../src/events/bus.js';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import type { RateLimitMessage } from '../../src/runner/engine.js';
import { FakeEngine, type FakeStep } from '../../src/runner/fake-engine.js';
import { Runner, type RunRequest } from '../../src/runner/runner.js';
import { openStore } from '../../src/store/store.js';
import type { AgentRow, ProjectRow, Store, TaskRow } from '../../src/store/types.js';

const T = '2026-12-01T00:00:00.000Z';
let base: string;
let store: Store;
let bus: EventBus;
let approvals: Approvals;
let engine: FakeEngine;
let runner: Runner;
let project: ProjectRow;
let agent: AgentRow;
let task: TaskRow;
let req: RunRequest;
let emitted: ServerEvent[];
let changed: number[];
let home: string;
let onChanged: (id: number) => void;
let onRateLimit: (m: RateLimitMessage) => void;
let rateLimits: RateLimitMessage[];
/** The runner's sign-in check; left out (the default, always signed in) unless a test sets it. */
let signedIn: (() => boolean) | undefined;

function build(steps: FakeStep[][]) {
  engine = new FakeEngine(steps);
  runner = new Runner({
    engine, store, events: bus, approvals, paths: appPaths(home), home, findings: SPIKE_FINDINGS,
    onTaskChanged: (id) => onChanged(id), onRateLimit: (m) => onRateLimit(m), now: () => new Date(T),
    ...(signedIn ? { signedIn } : {}),
  });
}
const runFake = (steps: FakeStep[]) => {
  build([steps]);
  return runner.run(req);
};

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'runner-'));
  home = join(base, 'home');
  mkdirSync(home);
  const folder = join(base, 'proj');
  mkdirSync(folder);
  store = openStore(':memory:');
  bus = new EventBus();
  emitted = [];
  changed = [];
  onChanged = (id) => changed.push(id);
  rateLimits = [];
  onRateLimit = (m) => rateLimits.push(m);
  signedIn = undefined;
  bus.subscribe((e) => emitted.push(e));
  approvals = new Approvals({ store, events: bus, onPendingChanged: () => {} });
  agent = store.agents.insert({
    rosterSlug: 'eng', division: 'engineering', nickname: 'Vid', emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
    personaSnapshot: 'persona text', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T, firedAt: null,
  });
  project = store.projects.insert({ name: 'P', folderPath: folder, brief: 'brief', createdAt: T });
  task = store.tasks.insert({
    projectId: project.id, agentId: agent.id, instructions: 'do it', status: 'working', budgetUsd: 5, costUsd: 1.5, sessionId: 's1',
    error: null, createdAt: T, startedAt: null, finishedAt: null, nextPrompt: null,
  });
  req = { task, agent, project, departmentLabel: 'Marketing', prompt: 'go' };
  build([[]]);
});
afterEach(() => {
  store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('Runner', () => {
  it('happy path events and outcome', async () => {
    build([[{ say: 'hi' }, { tool: 'Write', input: { file_path: 'a.txt', content: 'x' } }, { result: { costUsd: 0.12 } }]]);
    store.tasks.update(task.id, { sessionId: null });
    const t = store.tasks.get(task.id)!;
    expect(await runner.run({ ...req, task: t })).toEqual({ status: 'done', costUsd: 0.12, error: null });
    expect(store.events.list(task.id).map((e) => e.kind)).toEqual(['said', 'action', 'finished']);
    expect(store.tasks.get(task.id)!.sessionId).toBe('fake-session-1');
    expect(store.events.list(task.id)[1]!.summary).toBe('Wrote a.txt (1 lines)');
    expect(store.events.list(task.id)[2]!.detail).toEqual({ costUsd: 0.12, sessionTotalUsd: 0.12, numTurns: 1, durationMs: 1, subtype: 'success' });
  });

  it('emits task.event on the bus for each persisted event, stamped with now()', async () => {
    await runFake([{ say: 'hi' }, { result: { costUsd: 0 } }]);
    const ev = emitted.filter((e) => e.type === 'task.event');
    expect(ev).toHaveLength(2);
    const stored = store.events.list(task.id);
    expect(ev.map((e) => (e as { event: unknown }).event)).toEqual(stored);
    expect(stored.every((e) => e.at === T)).toBe(true);
  });

  it('tool_use sets the current action and notifies; it is cleared afterwards', async () => {
    let during: string | null = null;
    bus.subscribe((e) => {
      if (e.type === 'task.event' && e.event.kind === 'action') during = runner.currentAction(task.id);
    });
    await runFake([{ tool: 'Read', input: { file_path: 'a.txt' } }, { result: { costUsd: 0 } }]);
    expect(during).toBe('Read a.txt');
    expect(changed.length).toBeGreaterThan(0);
    expect(runner.currentAction(task.id)).toBeNull();
  });

  it('runs offline what its automation run says is offline, on any provider, and nothing else (file triggers spec §8.1)', async () => {
    const automation = store.automations.insert({
      name: 'A', enabled: true, startJson: '{"kind":"daily","time":"09:00"}', nextRunAt: null, offReason: null, createdAt: T, updatedAt: T, deletedAt: null,
    });
    const base = {
      automationId: automation.id, trigger: 'files' as const, dueAt: T, createdAt: T, skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false,
    };
    const ofRun = (internet: boolean, over: Partial<TaskRow> = {}) =>
      store.tasks.update(task.id, { automationRunId: store.automationRuns.insert({ ...base, internet }).id, sessionId: null, ...over });
    const offline = async (t: TaskRow, a = agent) => {
      build([[{ result: { costUsd: 0 } }]]);
      await runner.run({ ...req, task: t, agent: a });
      return engine.calls[0]!.offline;
    };
    expect(await offline(task)).toBeUndefined();
    expect(await offline(ofRun(true))).toBeUndefined();
    expect(await offline(ofRun(false))).toBe(true);
    // A ChatGPT agent's task that moved to Claude.
    const chatgpt = store.agents.update(agent.id, { provider: 'chatgpt' });
    expect(await offline(ofRun(false, { runProvider: 'claude' }), chatgpt)).toBe(true);
    expect(await offline(ofRun(false, { runProvider: null }), chatgpt)).toBe(true);
  });

  it('runs the CEO read-only on any provider, and nobody else (CEO spec §4)', async () => {
    await runFake([{ result: { costUsd: 0 } }]);
    expect(engine.calls[0]!.readOnly).toBeFalsy();
    const ceo = store.agents.update(agent.id, { division: CEO_DIVISION });
    build([[{ result: { costUsd: 0 } }]]);
    await runner.run({ ...req, agent: ceo });
    expect(engine.calls[0]!.readOnly).toBe(true);
    // The CEO's planning run gets the same step limit as any run (no-budgets spec §3).
    expect(engine.calls[0]!.stepLimit).toBe(RUN_STEP_LIMIT);
    const fellBack = store.tasks.update(task.id, { runProvider: 'chatgpt', sessionId: null });
    build([[{ result: { costUsd: 0 } }]]);
    await runner.run({ ...req, agent: ceo, task: fellBack });
    expect(engine.calls[0]!.readOnly).toBe(true);
  });

  it('runs a review read-only, offline and in the folder it is given, on every turn (GitHub trigger spec §9)', async () => {
    const automation = store.automations.insert({
      name: 'A', enabled: true, startJson: '{"kind":"pull_request","authors":"mine"}', nextRunAt: null, offReason: null, createdAt: T, updatedAt: T, deletedAt: null,
    });
    const run = store.automationRuns.insert({
      automationId: automation.id, trigger: 'pull_request', dueAt: T, createdAt: T, skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false, internet: false,
      pullJson: JSON.stringify({ repo: 'acme/shop', number: 93, title: 'T', sha: null }),
    });
    const copy = join(home, '.agent-office-reviews', '7');
    mkdirSync(copy, { recursive: true });
    const review = (over: Partial<TaskRow>) => ({ ...req, task: store.tasks.update(task.id, { automationRunId: run.id, ...over }), project: { ...project, folderPath: copy } });
    for (const sessionId of [null, 'fake-session-1']) { // the first turn, then a reply or Continue
      build([[{ tool: 'Write', input: { file_path: 'a.txt', content: 'x' } }, { say: 'The review' }, { result: { costUsd: 0 } }]]);
      expect((await runner.run(review({ sessionId, sessionProvider: 'claude' }))).status).toBe('done');
      const call = engine.calls[0]!;
      expect(call).toMatchObject({ readOnly: true, offline: true, cwd: copy });
      expect(call.resumeSessionId).toBe(sessionId ?? undefined);
      expect(call.systemPromptAppend).toContain('- Your final message is the review itself, nothing else.');
      expect(call.systemPromptAppend).not.toContain('short summary');
      expect(await call.permissions.canUseTool('Write', { file_path: 'a.txt' }, { signal: new AbortController().signal })).toMatchObject({ behavior: 'deny' });
    }
    // ChatGPT's read-only mode still runs commands, so no review starts there: not on its agent, and not as a fallback.
    const chatgpt = store.agents.update(agent.id, { provider: 'chatgpt' });
    for (const [a, runProvider] of [[chatgpt, null], [agent, 'chatgpt']] as const) {
      build([[{ result: { costUsd: 0 } }]]);
      expect(await runner.run({ ...review({ sessionId: null, runProvider }), agent: a })).toEqual({ status: 'failed', costUsd: 0, error: REVIEW_NEEDS_CLAUDE });
      expect(engine.calls).toHaveLength(0);
    }
  });

  it("refuses the CEO's reads outside the project without asking the owner", async () => {
    const ceo = store.agents.update(agent.id, { division: CEO_DIVISION });
    const outside = join(home, 'notes.txt');
    writeFileSync(outside, 'private');
    build([[{ tool: 'Read', input: { file_path: outside } }, { result: { costUsd: 0 } }]]);
    expect(await runner.run({ ...req, agent: ceo })).toMatchObject({ status: 'done' });
    expect(store.approvals.list()).toEqual([]);
    expect(store.events.list(task.id).find((e) => e.kind === 'action_failed')?.summary).toBeDefined();
  });

  it('passes cwd, model, the step limit, resume and persona', async () => {
    await runFake([{ result: { costUsd: 0 } }]);
    expect(engine.calls[0]).toMatchObject({
      cwd: project.folderPath, model: agent.model, stepLimit: RUN_STEP_LIMIT, resumeSessionId: 's1', prompt: 'go',
    });
    expect(engine.calls[0]).not.toHaveProperty('budgetUsd');
    expect(engine.calls[0]!.systemPromptAppend).toContain('- You are Vid in the Marketing department, working for one person.');
  });

  it("counts its steps on the task, and gets only what is left of the task's limit", async () => {
    req = { ...req, task: store.tasks.update(task.id, { stepsUsed: 5 }) };
    const read = { tool: 'Read', input: { file_path: join(project.folderPath, 'a.txt') } };
    await runFake([read, { say: 'Reading on.' }, read, { result: { costUsd: 0 } }]);
    expect(engine.calls[0]!.stepLimit).toBe(RUN_STEP_LIMIT - 5);
    expect(store.tasks.get(task.id)!.stepsUsed).toBe(7);
  });

  it.each([RUN_STEP_LIMIT, RUN_STEP_LIMIT + 3])('a task with no steps left (%s used) is at its limit without calling the engine', async (stepsUsed) => {
    req = { ...req, task: store.tasks.update(task.id, { stepsUsed }) };
    expect(await runFake([{ result: { costUsd: 0.2 } }])).toEqual({ status: 'limit_reached', costUsd: 0, error: null });
    expect(engine.calls).toHaveLength(0);
    expect(store.events.list(task.id).at(-1)).toMatchObject({ kind: 'finished', detail: { subtype: 'error_max_turns', costUsd: 0 } });
  });

  it('a Claude run that reaches its step limit is limit_reached', async () => {
    const o = await runFake([{ result: { subtype: 'error_max_turns', costUsd: 0.2 } }]);
    expect(o).toEqual({ status: 'limit_reached', costUsd: 0.2, error: null });
  });

  // Seen in a real run: at a limit of 3, Claude's result says 4 turns, because it counts the turn it did not take.
  it('a run at its step limit reports the limit, not the turn it stopped before', async () => {
    const t = store.tasks.update(task.id, { stepsUsed: RUN_STEP_LIMIT - 3 });
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'result', subtype: 'error_max_turns', costUsd: 0, numTurns: 4, durationMs: 1, isError: true };
    };
    expect((await runner.run({ ...req, task: t })).status).toBe('limit_reached');
    expect(store.events.list(task.id).find((e) => e.kind === 'finished')!.detail).toMatchObject({ numTurns: 3 });
  });

  it('I2: the step limit is limit_reached even when flagged is_error', async () => {
    const o = await runFake([{ result: { subtype: 'error_max_turns', costUsd: 0.2, isError: true } }]);
    expect(o).toEqual({ status: 'limit_reached', costUsd: 0.2, error: null });
  });

  // The real SDK can throw while it closes after an error result ("Claude Code returned an error result: …", or its
  // process exiting with a code). A run that had already said it reached its step limit is still at its limit.
  it.each([true, false])('a step limit the engine then throws on while closing is still limit_reached (is_error %s)', async (isError) => {
    const o = await runFake([
      { say: 'Still going.' },
      { result: { subtype: 'error_max_turns', costUsd: 0.2, isError, errorText: 'Reached maximum number of turns (60)' } },
      { throw: 'Claude Code returned an error result: Reached maximum number of turns (60)' },
    ]);
    expect(o).toEqual({ status: 'limit_reached', costUsd: 0.2, error: null });
    expect(store.tasks.get(task.id)!.sessionCostUsd).toBe(0.2);
  });

  it('another error result the engine then throws on still fails', async () => {
    const o = await runFake([
      { result: { subtype: 'error_during_execution', costUsd: 0.2, isError: true, errorText: 'It broke' } },
      { throw: 'Claude Code returned an error result: It broke' },
    ]);
    expect(o.status).toBe('failed');
  });

  it('other subtype fails, naming the subtype in a sentence', async () => {
    expect(await runFake([{ result: { subtype: 'error_during_execution', costUsd: 0.3 } }])).toEqual({
      status: 'failed', costUsd: 0.3, error: 'The agent stopped with an error (error_during_execution).',
    });
  });

  it('I2: a success result with is_error and status 401 is a sign-in failure, not done', async () => {
    expect(await runFake([{ result: { costUsd: 0, isError: true, apiErrorStatus: 401, errorText: 'Invalid API key' } }])).toEqual({
      status: 'failed', costUsd: 0, error: SIGN_IN_EXPIRED_MESSAGE,
    });
  });

  it('I2: any other is_error result fails with the first line of its text', async () => {
    expect(await runFake([{ result: { costUsd: 0.1, isError: true, apiErrorStatus: 500, errorText: 'API Error: 500 oops\nmore' } }])).toEqual({
      status: 'failed', costUsd: 0.1, error: 'API Error: 500 oops',
    });
  });

  it('I2: an assistant error code decides the message (billing, now a sign-in problem), and the run is not done', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'billing_error', text: 'Credit balance is too low' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: true, errorText: 'Credit balance is too low' };
    };
    expect(await runner.run(req)).toEqual({
      status: 'failed', costUsd: 0, error: SIGN_IN_EXPIRED_MESSAGE,
    });
  });

  it('I2: an assistant error code followed by a clean success result is still done', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'max_output_tokens', text: 'Output cut' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    expect((await runner.run(req)).status).toBe('done');
  });

  // An error before any session (R14): it is not refused, so a sign-in error still explains itself.
  it('I2: an assistant error with no result after it still fails with that error', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'error', code: 'authentication_failed', text: 'Invalid API key' };
    };
    expect((await runner.run(req)).error).toBe(SIGN_IN_EXPIRED_MESSAGE);
  });

  it('stop during work: stopped, approvals cancelled, second run works', async () => {
    const calls: number[] = [];
    const orig = approvals.cancelForTask.bind(approvals);
    approvals.cancelForTask = (id: number) => { calls.push(id); orig(id); };
    build([[{ waitForAbort: true }], [{ result: { costUsd: 0 } }]]);
    const p = runner.run(req);
    await new Promise((r) => setTimeout(r, 5));
    runner.stop(task.id);
    expect(await p).toEqual({ status: 'stopped', costUsd: 0, error: null });
    expect(calls).toEqual([task.id]);
    expect((await runner.run(req)).status).toBe('done');
  });

  it('stop is a no-op when nothing is running', () => {
    expect(() => runner.stop(999)).not.toThrow();
  });

  it('a non-AbortError thrown after abort still counts as stopped', async () => {
    build([[{ waitForAbort: true }]]);
    const orig = engine.run.bind(engine);
    engine.run = async function* (p) {
      try {
        yield* orig(p);
      } catch {
        throw new Error('process exited with code 143');
      }
    };
    const p = runner.run(req);
    await new Promise((r) => setTimeout(r, 5));
    runner.stop(task.id);
    expect((await p).status).toBe('stopped');
  });

  it('a thrown error fails with an explained message, keeping the cost seen so far', async () => {
    build([[{ result: { costUsd: 0.4 } }, { throw: '429 rate_limit_error' }]]);
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0.4, error: "Claude's rate limit was reached. Try again in a minute." });
    expect(runner.currentAction(task.id)).toBeNull();
  });

  it('fails cleanly when the folder vanishes', async () => {
    rmSync(project.folderPath, { recursive: true });
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: 'Project folder not found.' });
    expect(engine.calls).toHaveLength(0);
  });

  it('fails when the project path is a file', async () => {
    rmSync(project.folderPath, { recursive: true });
    writeFileSync(project.folderPath, 'x');
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: 'Project folder not found.' });
    expect(engine.calls).toHaveLength(0);
  });

  it('a denied tool becomes action_failed (first line)', async () => {
    const o = await runFake([{ tool: 'Read', input: { file_path: join(home, '.claude', 'settings.json') } }, { result: { costUsd: 0 } }]);
    expect(o.status).toBe('done');
    const failed = store.events.list(task.id).filter((e) => e.kind === 'action_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]!.summary).not.toContain('\n');
  });

  it('gate blocks the owner Claude settings via blockedRoots(paths, home)', async () => {
    await runFake([{ tool: 'Write', input: { file_path: join(home, '.claude.json'), content: '{}' } }, { result: { costUsd: 0 } }]);
    expect(store.events.list(task.id).some((e) => e.kind === 'action_failed')).toBe(true);
  });
});

describe('Runner fix round 1', () => {
  it('a task whose old budget is spent still runs', async () => {
    const t = store.tasks.update(task.id, { budgetUsd: 0.5, costUsd: 0.9 });
    build([[{ result: { costUsd: 0 } }]]);
    expect(await runner.run({ ...req, task: t })).toMatchObject({ status: 'done' });
    expect(engine.calls).toHaveLength(1);
  });
  it('M4: an AbortError when nobody stopped the run is a failure, not a stop', async () => {
    build([[]]);
    engine.run = async function* () {
      throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
      yield undefined as never;
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: 'The operation was aborted' });
  });
  it('M12: a run that fails after the project folder vanished says so, keeping its cost', async () => {
    build([[{ result: { costUsd: 0.2 } }, { throw: 'ENOENT: no such file or directory, uv_cwd' }]]);
    const orig = engine.run.bind(engine);
    engine.run = async function* (p) {
      for await (const m of orig(p)) {
        if (m.kind === 'result') rmSync(project.folderPath, { recursive: true });
        yield m;
      }
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0.2, error: 'Project folder not found.' });
  });
  it('M12 (round 2): a stopped run stays stopped even when its folder has gone', async () => {
    build([[{ waitForAbort: true }]]);
    const p = runner.run(req);
    await new Promise((r) => setTimeout(r, 5));
    rmSync(project.folderPath, { recursive: true });
    runner.stop(task.id);
    expect(await p).toEqual({ status: 'stopped', costUsd: 0, error: null });
  });
  it('M12: a done run is left alone even if the folder has gone', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      rmSync(project.folderPath, { recursive: true });
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    expect((await runner.run(req)).status).toBe('done');
  });
  it('I2: a throwing onTaskChanged never fails the run', async () => {
    onChanged = () => { throw new Error('ui down'); };
    const o = await runFake([{ tool: 'Read', input: { file_path: 'a.txt' } }, { result: { costUsd: 0 } }]);
    expect(o.status).toBe('done');
  });
  it('I2: an engine throw with a pending approval leaves none pending', async () => {
    build([[{ tool: 'Write', input: { file_path: '/outside/x.txt', content: 'x' } }]]);
    engine.run = async function* (p) {
      const pending = p.permissions.canUseTool('Write', { file_path: '/outside/x.txt', content: 'x' }, { signal: p.abortSignal });
      pending.catch(() => {});
      await new Promise((r) => setTimeout(r, 5));
      throw new Error('boom');
      yield undefined as never;
    };
    const o = await runner.run(req);
    expect(o).toEqual({ status: 'failed', costUsd: 0, error: 'boom' });
    expect(approvals.pending()).toHaveLength(0);
  });
  it('M1: paths under the folder as given or canonical show relative', async () => {
    const real = join(base, 'real');
    mkdirSync(real);
    const link = join(base, 'link');
    symlinkSync(real, link);
    const p2 = { ...project, folderPath: link };
    build([[{ tool: 'Read', input: { file_path: join(link, 'a.txt') } }, { tool: 'Read', input: { file_path: join(realpathSync(real), 'b.txt') } }, { result: { costUsd: 0 } }]]);
    const before = store.events.list(task.id).length;
    await runner.run({ ...req, project: p2 });
    const sums = store.events.list(task.id).slice(before).filter((e) => e.kind === 'action').map((e) => e.summary);
    expect(sums).toEqual(['Read a.txt', 'Read b.txt']);
  });
  it('M2: an empty error message gets a fallback', async () => {
    build([[]]);
    engine.run = async function* () { throw new Error(''); yield undefined as never; };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: 'The agent stopped with an unexpected error.' });
  });
  it('M4: a concurrent run of the same task is refused', async () => {
    build([[{ waitForAbort: true }]]);
    const p = runner.run(req);
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: 'This task is already running.' });
    expect(engine.calls).toHaveLength(1);
    runner.stop(task.id);
    expect((await p).status).toBe('stopped');
  });
  it('M5: Anthropic secrets are redacted from events', async () => {
    await runFake([{ say: 'my key is sk-ant-api03-xyz ok' }, { tool: 'Glob', input: { pattern: 'sk-ant-api03-xyz' } }, { result: { costUsd: 0 } }]);
    const all = JSON.stringify(store.events.list(task.id)) + JSON.stringify(emitted);
    expect(all).not.toContain('sk-ant-api03-xyz');
    expect(store.events.list(task.id)[0]!.summary).toBe('my key is [redacted] ok');
  });
  it('M5: the current action and the outcome error are redacted too', async () => {
    let during: string | null = null;
    bus.subscribe((e) => { if (e.type === 'task.event' && e.event.kind === 'action') during = runner.currentAction(task.id); });
    const out = await runFake([{ tool: 'Glob', input: { pattern: 'sk-ant-api03-xyz' } }, { throw: 'bad sk-ant-api03-xyz' }]);
    expect(during).toBe('Searched files for “[redacted]”');
    expect(out.error).toBe('bad [redacted]');
  });
  it('M8: action and action_failed carry the tool use id', async () => {
    await runFake([{ tool: 'Read', input: { file_path: 'a.txt' } }, { tool: 'Read', input: { file_path: join(home, '.claude.json') } }, { result: { costUsd: 0 } }]);
    const ev = store.events.list(task.id);
    expect(ev.find((e) => e.kind === 'action')!.detail).toEqual({ toolName: 'Read', toolUseId: 'fake-tool-1' });
    expect(ev.find((e) => e.kind === 'action_failed')!.detail).toMatchObject({ toolUseId: 'fake-tool-2' });
  });
});

describe('Runner cost accounting (I1, Ruling R42)', () => {
  it('a resumed session reports cumulative totals: the run costs the difference and the new total is stored', async () => {
    const t = store.tasks.update(task.id, { sessionCostUsd: 1.0 });
    build([[{ result: { costUsd: 1.5 } }]]);
    expect(await runner.run({ ...req, task: t })).toEqual({ status: 'done', costUsd: 0.5, error: null });
    expect(store.tasks.get(task.id)!.sessionCostUsd).toBe(1.5);
    const fin = store.events.list(task.id).find((e) => e.kind === 'finished')!;
    expect(fin.detail).toMatchObject({ costUsd: 0.5, sessionTotalUsd: 1.5 });
  });

  it('a lower total means a fresh session: the whole total is the run cost', async () => {
    const t = store.tasks.update(task.id, { sessionCostUsd: 2.0 });
    build([[{ result: { costUsd: 0.3 } }]]);
    expect((await runner.run({ ...req, task: t })).costUsd).toBeCloseTo(0.3);
    expect(store.tasks.get(task.id)!.sessionCostUsd).toBe(0.3);
  });

  it('a repeated session message for the same new session does not reset the count again', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 'new', apiKeySource: 'none' };
      yield { kind: 'result', subtype: 'success', costUsd: 0.5, numTurns: 1, durationMs: 1, isError: false };
      yield { kind: 'session', sessionId: 'new', apiKeySource: 'none' };
      yield { kind: 'result', subtype: 'success', costUsd: 0.8, numTurns: 1, durationMs: 1, isError: false };
    };
    expect((await runner.run(req)).costUsd).toBeCloseTo(0.8);
  });

  it('a different session id than the task had starts counting from 0', async () => {
    const t = store.tasks.update(task.id, { sessionCostUsd: 0.2 });
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 'brand-new', apiKeySource: 'none' };
      yield { kind: 'result', subtype: 'success', costUsd: 0.7, numTurns: 1, durationMs: 1, isError: false };
    };
    expect((await runner.run({ ...req, task: t })).costUsd).toBeCloseTo(0.7);
    expect(store.tasks.get(task.id)).toMatchObject({ sessionId: 'brand-new', sessionCostUsd: 0.7 });
  });
});

describe('Runner group C round 2', () => {
  it('1: a throw after an is_error 401 result still reports the sign-in failure', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'authentication_failed', text: 'Invalid API key' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: true, apiErrorStatus: 401, errorText: 'Invalid API key' };
      throw new Error('Claude Code returned an error result: Invalid API key');
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SIGN_IN_EXPIRED_MESSAGE });
  });

  it('1: a throw with no collected error keeps explainError', async () => {
    expect((await runFake([{ say: 'hi' }, { throw: 'boom\nstack' }])).error).toBe('boom');
  });

  it('3: a new session is saved with a zero total at once, so a stop before its result does not keep the old total', async () => {
    const t = store.tasks.update(task.id, { sessionId: 'A', sessionCostUsd: 2.0 });
    build([[]]);
    engine.run = async function* (p) {
      yield { kind: 'session', sessionId: 'B', apiKeySource: 'none' };
      await new Promise<void>((_r, reject) => p.abortSignal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    };
    const running = runner.run({ ...req, task: t });
    await new Promise((r) => setTimeout(r, 5));
    expect(store.tasks.get(task.id)).toMatchObject({ sessionId: 'B', sessionCostUsd: 0 });
    runner.stop(task.id);
    expect((await running).status).toBe('stopped');
    build([[{ result: { costUsd: 2.3 } }]]);
    const resumed = await runner.run({ ...req, task: store.tasks.get(task.id)! });
    expect(engine.calls[0]!.resumeSessionId).toBe('B');
    expect(resumed.costUsd).toBeCloseTo(2.3);
  });

  it('4: an API error code is forgotten once the agent goes on (text or tool use)', async () => {
    for (const next of [{ kind: 'text', text: 'carrying on' }, { kind: 'tool_use', id: 't1', toolName: 'Read', input: { file_path: 'a.txt' } }] as const) {
      build([[]]);
      engine.run = async function* () {
        yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
        yield { kind: 'error', code: 'overloaded', text: 'Overloaded' };
        yield next;
        yield { kind: 'result', subtype: 'error_max_structured_output_retries', costUsd: 0, numTurns: 1, durationMs: 1, isError: true };
      };
      expect((await runner.run(req)).error).toBe('The agent stopped with an error (error_max_structured_output_retries).');
    }
  });
});

describe('Runner subscription check and usage events (P16)', () => {
  const ON_KEY: FakeStep[] = [{ init: { apiKeySource: 'ANTHROPIC_API_KEY' } }, { say: 'hello' }, { result: { costUsd: 0 } }];

  it('a run not on the subscription fails before its session is saved, and nothing after it is said', async () => {
    const t = store.tasks.update(task.id, { sessionId: null });
    build([ON_KEY]);
    expect(await runner.run({ ...req, task: t })).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
    expect(store.events.list(task.id).some((e) => e.kind === 'said')).toBe(false);
    expect(store.tasks.get(task.id)!.sessionId).toBeNull();
  });

  it('the refused run is aborted at once and the engine is not read any further', async () => {
    let abortedWhenLeft: boolean | null = null;
    let readOn = false;
    build([[]]);
    engine.run = async function* (p) {
      try {
        yield { kind: 'session', sessionId: 'other', apiKeySource: 'apiKeyHelper' };
        readOn = true;
        yield { kind: 'text', text: 'hello' };
      } finally {
        abortedWhenLeft = p.abortSignal.aborted;
      }
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
    expect(readOn).toBe(false);
    expect(abortedWhenLeft).toBe(true);
    expect(store.tasks.get(task.id)!.sessionId).toBe('s1');
  });

  it('an engine that throws while it closes after the refusal is still refused, not stopped', async () => {
    build([[]]);
    engine.run = async function* () {
      try {
        yield { kind: 'session', sessionId: 's1', apiKeySource: 'ANTHROPIC_API_KEY' };
      } finally {
        throw new Error('Claude Code process aborted by user');
      }
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
  });

  it('the same script on the subscription is done', async () => {
    build([[{ init: { apiKeySource: 'none' } }, { say: 'hello' }, { result: { costUsd: 0 } }]]);
    expect(await runner.run(req)).toEqual({ status: 'done', costUsd: 0, error: null });
    expect(store.events.list(task.id).map((e) => e.kind)).toEqual(['said', 'finished']);
  });

  it('a usage event reaches onRateLimit once, as the engine gave it', async () => {
    const o = await runFake([{ rateLimit: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.42, resetsAt: 1765300000 } }, { result: { costUsd: 0 } }]);
    expect(o.status).toBe('done');
    expect(rateLimits).toEqual([
      { kind: 'rate_limit', status: 'allowed', rateLimitType: 'five_hour', utilization: 0.42, resetsAt: 1765300000, overage: false },
    ]);
  });

  it('a throwing onRateLimit never fails the run; the error is logged', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      onRateLimit = () => { throw new Error('usage store down'); };
      expect((await runFake([{ rateLimit: { status: 'allowed' } }, { result: { costUsd: 0 } }])).status).toBe('done');
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged).toHaveBeenCalledWith('Runner onRateLimit failed:', expect.any(Error));
    } finally {
      logged.mockRestore();
    }
  });

  it('an expired sign-in fails with the sign-in message', async () => {
    expect(await runFake([{ authError: true }])).toEqual({ status: 'failed', costUsd: 0, error: SIGN_IN_EXPIRED_MESSAGE });
  });

  it('a session without an apiKeySource is refused (fails closed)', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 'other', apiKeySource: undefined as never };
      yield { kind: 'text', text: 'hello' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
    expect(store.events.list(task.id)).toEqual([]);
    expect(store.tasks.get(task.id)!.sessionId).toBe('s1');
  });
});

describe('Runner: no work before the subscription check (R14)', () => {
  it('text before any session is refused, and nothing is said', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'text', text: 'hello' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
    expect(store.events.list(task.id).some((e) => e.kind === 'said')).toBe(false);
  });

  it('a result before any session is refused: no finished event, no cost, session unchanged', async () => {
    const t = store.tasks.update(task.id, { sessionCostUsd: 0.4 });
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'result', subtype: 'success', costUsd: 0.9, numTurns: 1, durationMs: 1, isError: false };
    };
    expect(await runner.run({ ...req, task: t })).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
    expect(store.events.list(task.id)).toEqual([]);
    expect(store.tasks.get(task.id)).toMatchObject({ sessionId: 's1', sessionCostUsd: 0.4 });
  });

  it('a tool use or tool result before any session is refused, with no action event', async () => {
    for (const early of [
      { kind: 'tool_use', id: 't1', toolName: 'Read', input: { file_path: 'a.txt' } },
      { kind: 'tool_result', toolUseId: 't1', isError: true, content: 'denied' },
    ] as const) {
      build([[]]);
      engine.run = async function* () {
        yield early;
        yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
        yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
      };
      expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
    }
    expect(store.events.list(task.id)).toEqual([]);
  });

  it('usage data before the session passes, and the run goes on', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'rate_limit', status: 'allowed', rateLimitType: 'five_hour', utilization: 0.1, resetsAt: null, overage: false };
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'text', text: 'hello' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    expect((await runner.run(req)).status).toBe('done');
    expect(rateLimits).toHaveLength(1);
  });

  it('an error before the session is not refused: a not-signed-in error explains itself', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'error', code: 'authentication_failed', text: 'Not logged in · Please run /login' };
    };
    expect((await runner.run(req)).error).toBe(NOT_SIGNED_IN_MESSAGE);
  });

  it('M3: an error result before any session fails with the SDK error text, not the subscription message', async () => {
    const early = (o: { errorText?: string; apiErrorStatus?: number }) => async function* () {
      yield { kind: 'result' as const, subtype: 'error_during_execution', costUsd: 0, numTurns: 0, durationMs: 1, isError: true, ...o };
    };
    for (const [o, want] of [
      [{ errorText: 'Not logged in · Please run /login' }, NOT_SIGNED_IN_MESSAGE],
      [{ errorText: 'Invalid API key', apiErrorStatus: 401 }, SIGN_IN_EXPIRED_MESSAGE],
      [{ errorText: 'Something broke\nmore' }, 'Something broke'],
      [{}, 'The agent stopped with an error (error_during_execution).'],
    ] as const) {
      build([[]]);
      engine.run = early(o);
      expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: want });
    }
  });

  it('M3: an API error then a result before any session fails with the API error, never done', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'error', code: 'authentication_failed', text: 'Invalid API key' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SIGN_IN_EXPIRED_MESSAGE });
  });

  it('M3: an early error result adds no cost, keeps the session total and says nothing', async () => {
    const t = store.tasks.update(task.id, { sessionCostUsd: 0.4 });
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'result', subtype: 'error_during_execution', costUsd: 0.9, numTurns: 0, durationMs: 1, isError: true, errorText: 'boom' };
    };
    expect(await runner.run({ ...req, task: t })).toEqual({ status: 'failed', costUsd: 0, error: 'boom' });
    expect(store.events.list(task.id)).toEqual([]);
    expect(store.tasks.get(task.id)).toMatchObject({ sessionId: 's1', sessionCostUsd: 0.4 });
  });

  it('M3: work after an early error result is still refused (R14)', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'result', subtype: 'error_during_execution', costUsd: 0, numTurns: 0, durationMs: 1, isError: true, errorText: 'boom' };
      yield { kind: 'text', text: 'hello' };
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
    expect(store.events.list(task.id).some((e) => e.kind === 'said')).toBe(false);
  });

  it('a throw before any message keeps the explained error', async () => {
    build([[]]);
    engine.run = async function* () {
      throw new Error('401 authentication_error');
      yield undefined as never;
    };
    expect((await runner.run(req)).error).toBe(SIGN_IN_EXPIRED_MESSAGE);
  });
});

describe("Runner: the plan's limit (spec §6.2, P16)", () => {
  const E = 1796846400; // 2026-12-09T20:00:00Z, after T
  const FALLBACK = new Date(new Date(T).getTime() + 30 * 60_000);

  it('a rejected usage event waits for the plan at its reset: the run ends at once and nothing after it is said', async () => {
    expect(await runFake([{ limit: { resetsAt: E } }, { say: 'never' }])).toEqual({
      status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null,
    });
    expect(store.events.list(task.id).some((e) => e.kind === 'said')).toBe(false);
    expect(rateLimits).toEqual([{ kind: 'rate_limit', status: 'rejected', rateLimitType: 'five_hour', utilization: null, resetsAt: E, overage: false }]);
  });

  it('extra usage in use waits too, even while still allowed, and says it was extra usage (spec §4.6, R21)', async () => {
    expect(await runFake([{ rateLimit: { status: 'allowed', isUsingOverage: true, resetsAt: E } }, { say: 'never' }])).toEqual({
      status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null, overage: true,
    });
    expect(await runFake([{ rateLimit: { status: 'allowed_warning', overageInUse: true } }, { say: 'never' }])).toEqual({
      status: 'waiting_for_plan', resetsAt: FALLBACK, costUsd: 0, error: null, overage: true,
    });
    expect(await runFake([{ rateLimit: { status: 'rejected', overageInUse: true, resetsAt: E } }, { say: 'never' }])).toEqual({
      status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null, overage: true,
    });
    expect(store.events.list(task.id).some((e) => e.kind === 'said')).toBe(false);
  });

  it('a usage warning without extra usage goes on', async () => {
    expect((await runFake([{ rateLimit: { status: 'allowed_warning', utilization: 0.9 } }, { result: { costUsd: 0 } }])).status).toBe('done');
  });

  it('the limit aborts the run and the engine is not read any further; the cost so far is kept', async () => {
    let abortedWhenLeft: boolean | null = null;
    let readOn = false;
    build([[]]);
    engine.run = async function* (p) {
      try {
        yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
        yield { kind: 'result', subtype: 'success', costUsd: 0.25, numTurns: 1, durationMs: 1, isError: false };
        yield { kind: 'rate_limit', status: 'rejected', rateLimitType: 'seven_day', utilization: 1, resetsAt: E, overage: false };
        readOn = true;
        yield { kind: 'text', text: 'hello' };
      } finally {
        abortedWhenLeft = p.abortSignal.aborted;
      }
    };
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0.25, error: null });
    expect(readOn).toBe(false);
    expect(abortedWhenLeft).toBe(true);
  });

  it('an engine that throws while it closes after the limit still waits, not stopped', async () => {
    build([[]]);
    engine.run = async function* () {
      try {
        yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
        yield { kind: 'rate_limit', status: 'rejected', rateLimitType: 'five_hour', utilization: 1, resetsAt: E, overage: false };
      } finally {
        throw new Error('Claude Code process aborted by user');
      }
    };
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null });
  });

  const assistantRateLimit = () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'rate_limit', text: 'x' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: true, errorText: 'x' };
    };
  };

  it("an assistant rate_limit error while signed in waits at the 30-minute fallback, at once (the runner's default is signed in)", async () => {
    assistantRateLimit();
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: FALLBACK, costUsd: 0, error: null });
    expect(store.events.list(task.id).some((e) => e.kind === 'finished')).toBe(false);
  });

  it('an assistant rate_limit error while signed in reads the reset from its text', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'rate_limit', text: "You've hit your session limit · resets 3:45pm (UTC)" };
    };
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: new Date('2026-12-01T15:45:00Z'), costUsd: 0, error: null });
  });

  it('an assistant rate_limit error while not signed in fails with the rate limit message', async () => {
    signedIn = () => false;
    assistantRateLimit();
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: RATE_LIMIT_MESSAGE });
  });

  it('a result whose error text is a limit message waits at the time it names', async () => {
    const errorText = "You've hit your weekly limit · resets 3:45pm (UTC)";
    expect(await runFake([{ result: { subtype: 'success', costUsd: 0, isError: true, errorText } }])).toEqual({
      status: 'waiting_for_plan', resetsAt: new Date('2026-12-01T15:45:00Z'), costUsd: 0, error: null,
    });
  });

  it('an API error whose text is a limit message waits when the run ends on it', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'unknown', text: 'Claude AI usage limit reached|1796846400' };
    };
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null });
  });

  it('a thrown limit message waits', async () => {
    expect(await runFake([{ throw: 'Claude AI usage limit reached|1796846400' }])).toEqual({
      status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null,
    });
  });

  it('a limit text decides only at the end: a run that goes on after it and succeeds is done', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'unknown', text: "You've hit your limit" };
      yield { kind: 'text', text: 'carrying on' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    expect((await runner.run(req)).status).toBe('done');
  });

  it('a generic "limit reached" with no reset marker is not the plan\'s limit: the run fails (R16)', async () => {
    expect(await runFake([{ result: { subtype: 'success', costUsd: 0, isError: true, errorText: 'Context limit reached' } }])).toEqual({
      status: 'failed', costUsd: 0, error: 'Context limit reached',
    });
  });

  it('a generic "usage limit" counts when the run\'s error code is rate_limit, also when that code alone would not (R16)', async () => {
    signedIn = () => false;
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'rate_limit', text: 'Claude usage limit reached' };
    };
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: FALLBACK, costUsd: 0, error: null });
  });

  it('a limit text on a failed result takes precedence over an API error text', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 's1', apiKeySource: 'none' };
      yield { kind: 'error', code: 'unknown', text: 'Request failed' };
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: true, errorText: "You've hit your Sonnet limit" };
    };
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: FALLBACK, costUsd: 0, error: null });
  });

  it('a limit before the subscription check still waits (nothing ran)', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'rate_limit', status: 'rejected', rateLimitType: 'five_hour', utilization: 1, resetsAt: E, overage: false };
      yield { kind: 'session', sessionId: 'other', apiKeySource: 'ANTHROPIC_API_KEY' };
    };
    expect(await runner.run(req)).toEqual({ status: 'waiting_for_plan', resetsAt: new Date(E * 1000), costUsd: 0, error: null });
    expect(store.tasks.get(task.id)!.sessionId).toBe('s1');
  });

  it('a run already refused for its credential stays refused', async () => {
    build([[]]);
    engine.run = async function* () {
      yield { kind: 'session', sessionId: 'other', apiKeySource: 'ANTHROPIC_API_KEY' };
      yield { kind: 'rate_limit', status: 'rejected', rateLimitType: 'five_hour', utilization: 1, resetsAt: E, overage: false };
    };
    expect(await runner.run(req)).toEqual({ status: 'failed', costUsd: 0, error: SUBSCRIPTION_ONLY_MESSAGE });
  });
});

describe('Runner: each agent on its own provider', () => {
  let claudeEngine: FakeEngine;
  let chatgptEngine: FakeEngine;
  function buildBoth(claudeSteps: FakeStep[], chatgptSteps: FakeStep[]) {
    claudeEngine = new FakeEngine([claudeSteps]);
    chatgptEngine = new FakeEngine([chatgptSteps]);
    runner = new Runner({
      engineFor: (p) => (p === 'chatgpt' ? chatgptEngine : claudeEngine),
      store, events: bus, approvals, paths: appPaths(home), home, findings: SPIKE_FINDINGS,
      onTaskChanged: (id) => onChanged(id), onRateLimit: (m) => onRateLimit(m), now: () => new Date(T),
    });
  }
  const onChatGPT = (): RunRequest => {
    const a = store.agents.update(agent.id, { provider: 'chatgpt', model: 'default' });
    return { ...req, agent: a, task: store.tasks.get(task.id)! };
  };

  it('a ChatGPT agent runs on the ChatGPT engine with its model', async () => {
    buildBoth([], [{ say: 'hi' }, { result: { costUsd: 0 } }]);
    expect(await runner.run(onChatGPT())).toMatchObject({ status: 'done' });
    expect(claudeEngine.calls).toHaveLength(0);
    expect(chatgptEngine.calls[0]!.model).toBe('default');
  });

  it('never resumes a Claude session on ChatGPT, and records whose session it now is', async () => {
    buildBoth([], [{ result: { costUsd: 0 } }]);
    await runner.run(onChatGPT());
    expect(chatgptEngine.calls[0]!.resumeSessionId).toBeUndefined();
    expect(store.tasks.get(task.id)).toMatchObject({ sessionId: 'fake-session-1', sessionProvider: 'chatgpt' });
  });

  it('resumes a session on the provider that made it', async () => {
    store.tasks.update(task.id, { sessionId: 'th_9', sessionProvider: 'chatgpt' });
    buildBoth([], [{ result: { costUsd: 0 } }]);
    await runner.run(onChatGPT());
    expect(chatgptEngine.calls[0]!.resumeSessionId).toBe('th_9');
  });

  it('never resumes a ChatGPT session on Claude', async () => {
    store.tasks.update(task.id, { sessionId: 'th_9', sessionProvider: 'chatgpt' });
    buildBoth([{ result: { costUsd: 0.1 } }], []);
    await runner.run({ ...req, task: store.tasks.get(task.id)! });
    expect(claudeEngine.calls[0]!.resumeSessionId).toBeUndefined();
    expect(store.tasks.get(task.id)!.sessionProvider).toBe('claude');
  });

  it('a ChatGPT run off its plan fails with the ChatGPT message', async () => {
    buildBoth([], [{ init: { apiKeySource: 'chatgpt-signed_out' } }, { say: 'never' }]);
    expect(await runner.run(onChatGPT())).toEqual({
      status: 'failed', costUsd: 0, error: 'Agent Office runs only on your ChatGPT plan. Run codex login.',
    });
  });

  it('ChatGPT usage events never reach Claude\'s usage', async () => {
    buildBoth([], [{ rateLimit: { status: 'allowed', utilization: 0.5 } }, { result: { costUsd: 0 } }]);
    await runner.run(onChatGPT());
    expect(rateLimits).toEqual([]);
  });

  it('a ChatGPT error keeps its own words, never a Claude sign-in message', async () => {
    buildBoth([], [{ result: { subtype: 'error_during_execution', costUsd: 0, isError: true, apiErrorStatus: 401, errorText: 'unauthorized: please log in' } }]);
    const o = await runner.run(onChatGPT());
    expect(o).toEqual({ status: 'failed', costUsd: 0, error: 'ChatGPT: unauthorized: please log in' });
  });

  it('a ChatGPT turn that fails on its usage limit waits for the plan', async () => {
    buildBoth([], [{ result: { subtype: 'error_during_execution', costUsd: 0, isError: true, errorText: "You've hit your usage limit. Try again in 2 hours." } }]);
    expect(await runner.run(onChatGPT())).toMatchObject({ status: 'waiting_for_plan', resetsAt: new Date(new Date(T).getTime() + 2 * 3_600_000) });
  });

  it('a ChatGPT run at its step limit is limit_reached', async () => {
    buildBoth([], [{ result: { subtype: 'error_max_turns', costUsd: 0 } }]);
    expect(await runner.run(onChatGPT())).toEqual({ status: 'limit_reached', costUsd: 0, error: null });
    expect(chatgptEngine.calls[0]!.stepLimit).toBe(RUN_STEP_LIMIT);
  });

  it('a fallback run gets the same step limit, and its max-turns ending is limit_reached', async () => {
    // A Claude agent's task that fell back to ChatGPT.
    const fellBack = store.tasks.update(task.id, { runProvider: 'chatgpt', sessionId: null });
    buildBoth([], [{ result: { subtype: 'error_max_turns', costUsd: 0 } }]);
    expect(await runner.run({ ...req, task: fellBack })).toMatchObject({ status: 'limit_reached' });
    expect(chatgptEngine.calls[0]!.stepLimit).toBe(RUN_STEP_LIMIT);
    // A ChatGPT agent's task that fell back to Claude.
    const gpt = onChatGPT();
    const back = store.tasks.update(task.id, { runProvider: 'claude', sessionId: null });
    buildBoth([{ result: { subtype: 'error_max_turns', costUsd: 0.1 } }], []);
    expect(await runner.run({ ...gpt, task: back })).toMatchObject({ status: 'limit_reached' });
    expect(claudeEngine.calls[0]!.stepLimit).toBe(RUN_STEP_LIMIT);
  });

  it('marks ChatGPT actions as sandboxed, and Claude\'s not', async () => {
    const write = { tool: 'Write', input: { file_path: 'a.txt', content: 'x' } };
    buildBoth([write, { result: { costUsd: 0 } }], [write, { result: { costUsd: 0 } }]);
    await runner.run(onChatGPT());
    const gpt = store.events.list(task.id).find((e) => e.kind === 'action')!;
    expect(gpt.detail).toMatchObject({ sandboxed: true });
    expect(store.events.list(task.id).find((e) => e.kind === 'finished')!.detail).toMatchObject({ provider: 'chatgpt' });
    store.agents.update(agent.id, { provider: 'claude', model: 'claude-opus-5-5' });
    store.tasks.update(task.id, { sessionId: null, sessionProvider: null });
    await runner.run({ ...req, agent: store.agents.get(agent.id)!, task: store.tasks.get(task.id)! });
    const actions = store.events.list(task.id).filter((e) => e.kind === 'action');
    expect(actions[1]!.detail).not.toHaveProperty('sandboxed');
  });

  it('F5: allows reading the active Claude session tool-results file once session init arrives', async () => {
    const claudeDir = appPaths(home).claudeConfigDir;
    const outFile = join(claudeDir, 'projects', '-tmp-proj', 'sess-live', 'tool-results', 'big.txt');
    const otherFile = join(claudeDir, 'projects', '-tmp-proj', 'sess-other', 'tool-results', 'big.txt');
    mkdirSync(join(claudeDir, 'projects', '-tmp-proj', 'sess-live', 'tool-results'), { recursive: true });
    writeFileSync(outFile, '1\n2\n');
    const decisions: string[] = [];
    buildBoth([], []);
    claudeEngine.run = async function* (p) {
      decisions.push((await p.permissions.canUseTool('Read', { file_path: outFile }, { signal: p.abortSignal })).behavior);
      yield { kind: 'session', sessionId: 'sess-live', apiKeySource: 'none' };
      decisions.push((await p.permissions.canUseTool('Read', { file_path: outFile }, { signal: p.abortSignal })).behavior);
      decisions.push((await p.permissions.canUseTool('Read', { file_path: otherFile }, { signal: p.abortSignal })).behavior);
      decisions.push((await p.permissions.canUseTool('Write', { file_path: outFile, content: 'x' }, { signal: p.abortSignal })).behavior);
      yield { kind: 'result', subtype: 'success', costUsd: 0, numTurns: 1, durationMs: 1, isError: false };
    };
    const t = store.tasks.update(task.id, { sessionId: null, sessionProvider: null });
    expect((await runner.run({ ...req, task: t })).status).toBe('done');
    expect(decisions).toEqual(['deny', 'allow', 'deny', 'deny']);
  });
});
