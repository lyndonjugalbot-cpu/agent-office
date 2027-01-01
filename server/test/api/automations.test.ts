import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StateSnapshot, type Automation, type AutomationRun } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { createApp, type AppDeps } from '../../src/app.js';
import { FakeEngine } from '../../src/runner/fake-engine.js';

const T = '2026-12-01T10:00:00.000Z';
let base: string;
let deps: AppDeps;
let app: FastifyInstance;
let agentId: number;
let projectId: number;

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown) =>
  app.inject({ method, url, headers: { host: 'localhost:7420', 'content-type': 'application/json' }, ...(body === undefined ? {} : { payload: JSON.stringify(body) }) });
const body = (instructions = 'QUICK', o: Record<string, unknown> = {}) =>
  ({ name: 'Daily report', start: { kind: 'daily', time: '09:00' }, steps: [{ agentId, projectId, instructions }], ...o });
const create = async (instructions?: string): Promise<Automation> => (await call('POST', '/api/automations', body(instructions))).json();
const runNow = async (id: number): Promise<AutomationRun> => (await call('POST', `/api/automations/${id}/run`)).json();
const lastRun = async (id: number): Promise<AutomationRun> => (await call('GET', `/api/automations/${id}/runs`)).json()[0];
const until = async (ok: () => Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 500; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 2));
  }
  throw new Error('until: it never happened');
};
const statusIs = (id: number, status: string) => until(async () => (await lastRun(id)).status === status);

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'api-automations-'));
  for (const d of ['app', 'real', 'proj']) mkdirSync(join(base, d));
  deps = createApp({
    home: join(base, 'app'), realHome: join(base, 'real'),
    engine: new FakeEngine([
      { match: 'QUICK', steps: [{ say: 'All good' }, { result: { costUsd: 0.01 } }] },
      { match: 'HOLD', steps: [{ waitForAbort: true }] },
      { match: 'ASK', steps: [{ tool: 'Bash', input: { command: 'npm install left-pad' } }, { result: { costUsd: 0 } }] },
      { match: 'BREAK', steps: [{ throw: 'boom' }] },
      { match: '', steps: [{ result: { costUsd: 0 } }] },
    ]),
    authProbe: () => Promise.resolve({ state: 'signed_in', email: null, plan: 'max', expiresAt: null }),
  });
  agentId = deps.store.agents.insert({
    rosterSlug: 'a', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
    personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T, firedAt: null,
  }).id;
  projectId = deps.store.projects.insert({ name: 'P', folderPath: join(base, 'proj'), brief: '', createdAt: T }).id;
  app = await buildServer(deps, { port: 7420, dev: false });
  await deps.claude.check();
});
afterEach(async () => {
  deps.scheduler.stopAll();
  await until(async () => deps.scheduler.activeCount() === 0);
  await app.close();
  deps.store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('automation routes', () => {
  it('creates, lists, edits and deletes', async () => {
    const made = await call('POST', '/api/automations', body());
    expect(made.statusCode).toBe(201);
    const a: Automation = made.json();
    expect(a).toMatchObject({ name: 'Daily report', enabled: true, problem: null });
    expect(a.steps[0]).not.toHaveProperty('budgetUsd');
    // A client that still sends a budget is answered, and the budget is dropped (no-budgets spec §6).
    const old = await call('POST', '/api/automations', { ...body(), name: 'Old client', steps: body().steps.map((s: object) => ({ ...s, budgetUsd: 1000 })) });
    expect(old.statusCode).toBe(201);
    expect(old.json().steps[0]).not.toHaveProperty('budgetUsd');
    expect((await call('DELETE', `/api/automations/${old.json().id}`)).statusCode).toBe(204);
    expect((await call('GET', '/api/automations')).json()).toEqual([a]);
    const edited = await call('PATCH', `/api/automations/${a.id}`, { name: 'Morning report', enabled: false });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ name: 'Morning report', enabled: false, nextRunAt: null });
    const gone = await call('DELETE', `/api/automations/${a.id}`);
    expect([gone.statusCode, gone.body]).toEqual([204, '']);
    expect((await call('GET', '/api/automations')).json()).toEqual([]);
  });
  it('saves one that starts from files, and refuses a folder outside the project', async () => {
    const start = { kind: 'files', folder: 'Clients\\Inbox', internet: false };
    const made = await call('POST', '/api/automations', body('QUICK', { start }));
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ start: { kind: 'files', folder: 'Clients/Inbox', internet: false }, nextRunAt: null, waitingFiles: 0 });
    expect(existsSync(join(base, 'proj', 'Clients', 'Inbox'))).toBe(true);
    expect(StateSnapshot.parse((await call('GET', '/api/state')).json()).automations).toEqual([made.json()]);
    const refused = await call('POST', '/api/automations', body('QUICK', { start: { ...start, folder: '../x' } }));
    expect(refused.statusCode).toBe(400);
    expect(refused.body).toContain('Use a folder inside the project, such as Inbox.');
    expect(existsSync(join(base, 'x'))).toBe(false);
    rmSync(join(base, 'proj'), { recursive: true });
    const missing = await call('PATCH', `/api/automations/${made.json().id}`, { start: { ...start, folder: 'Other' } });
    expect([missing.statusCode, missing.json().error ?? missing.json().message]).toEqual([409, 'Project folder not found']);
  });
  it('runs one for the files in its folder now', async () => {
    const { id } = (await call('POST', '/api/automations', body('QUICK', { start: { kind: 'files', folder: 'Inbox', internet: false } }))).json();
    const none = await call('POST', `/api/automations/${id}/run`);
    expect(none.statusCode).toBe(409);
    expect(none.body).toContain('There are no files in Inbox.');
    writeFileSync(join(base, 'proj', 'Inbox', 'a.pdf'), 'x');
    const started = await call('POST', `/api/automations/${id}/run`);
    expect([started.statusCode, started.json().files, started.json().trigger]).toEqual([201, ['a.pdf'], 'manual']);
    await statusIs(id, 'done');
    expect(await lastRun(id)).toMatchObject({ files: ['a.pdf'], result: 'All good' });
  });
  it('runs one now and lists its runs, a page at a time', async () => {
    const { id } = await create();
    const started = await call('POST', `/api/automations/${id}/run`);
    expect(started.statusCode).toBe(201);
    expect(started.json()).toMatchObject({ automationId: id, trigger: 'manual' });
    await statusIs(id, 'done');
    expect(await lastRun(id)).toMatchObject({ result: 'All good', costUsd: 0.01 });
    const row = deps.store.automationRuns.latest(id)!;
    for (let i = 0; i < 55; i++) deps.store.automationRuns.insert({ ...row, skipReason: 'folder_missing', skipCount: 1 });
    const page: AutomationRun[] = (await call('GET', `/api/automations/${id}/runs`)).json();
    expect(page).toHaveLength(50);
    const older: AutomationRun[] = (await call('GET', `/api/automations/${id}/runs?beforeId=${page.at(-1)!.id}`)).json();
    expect(older).toHaveLength(6);
    expect(older.at(-1)!.id).toBe(row.id);
  });
  it('400 for a bad body or id', async () => {
    const { id } = await create();
    const step = body().steps[0]!;
    for (const bad of [{}, body('QUICK', { steps: [step, { ...step, projectId: step.projectId + 1 }] }), body('QUICK', { name: ' ' }), body('QUICK', { start: { kind: 'daily', time: '25:00' } })]) {
      expect((await call('POST', '/api/automations', bad)).statusCode).toBe(400);
    }
    expect((await call('PATCH', `/api/automations/${id}`, { nextRunAt: null })).statusCode).toBe(400);
    expect((await call('GET', `/api/automations/${id}/runs?beforeId=x`)).statusCode).toBe(400);
    expect((await call('POST', '/api/automations/x/run')).statusCode).toBe(400);
  });
  it('404 for an unknown or deleted automation', async () => {
    const { id } = await create();
    await call('DELETE', `/api/automations/${id}`);
    for (const x of [id, 99]) {
      expect((await call('PATCH', `/api/automations/${x}`, { name: 'x' })).statusCode).toBe(404);
      expect((await call('DELETE', `/api/automations/${x}`)).statusCode).toBe(404);
      expect((await call('POST', `/api/automations/${x}/run`)).statusCode).toBe(404);
      expect((await call('GET', `/api/automations/${x}/runs`)).statusCode).toBe(404);
    }
  });
  it('409 while a run is going', async () => {
    const { id } = await create('HOLD');
    await runNow(id);
    const again = await call('POST', `/api/automations/${id}/run`);
    expect([again.statusCode, again.json()]).toEqual([409, { error: 'This automation is still running' }]);
    expect((await call('DELETE', `/api/automations/${id}`)).statusCode).toBe(409);
  });
  it('an action it asks about can be approved, and the run finishes', async () => {
    const { id } = await create('ASK');
    await runNow(id);
    await statusIs(id, 'waiting_for_you');
    const { approvals } = (await call('GET', '/api/state')).json();
    expect(approvals).toHaveLength(1);
    expect((await call('POST', `/api/approvals/${approvals[0].id}`, { decision: 'approve' })).statusCode).toBe(200);
    await statusIs(id, 'done');
  });
});

describe('the rest of the API', () => {
  it('the state has the automations', async () => {
    const a = await create();
    const state = (await call('GET', '/api/state')).json();
    expect(state.automations).toEqual([a]);
    expect(StateSnapshot.safeParse(state).success).toBe(true);
  });
  it('tasks can be listed without the ones automations started', async () => {
    const own = (await call('POST', '/api/tasks', { agentId, projectId, instructions: 'HOLD' })).json();
    const { id } = await create();
    const { taskId } = await runNow(id);
    const ids = async (query: string) => (await call('GET', `/api/tasks?agentId=${agentId}${query}`)).json().map((t: { id: number }) => t.id);
    expect(await ids('&automated=false')).toEqual([own.id]);
    expect(await ids('&automated=true')).toEqual([taskId]);
    expect(await ids('')).toEqual([own.id, taskId]);
    expect((await call('GET', '/api/tasks?automated=maybe')).statusCode).toBe(400);
  });
  it('replying to a run or resuming it takes it over; a refused reply does not', async () => {
    const quick = (await create()).id;
    const { taskId } = await runNow(quick);
    await statusIs(quick, 'done');
    expect(deps.automations.unattended(taskId!)).not.toBeNull();
    expect((await call('POST', `/api/tasks/${taskId}/reply`, { text: 'HOLD on' })).statusCode).toBe(200);
    expect(deps.automations.unattended(taskId!)).toBeNull();
    await call('POST', `/api/tasks/${taskId}/stop`);
    await statusIs(quick, 'stopped');

    const broken = (await create('BREAK')).id;
    const failed = (await runNow(broken)).taskId!;
    await statusIs(broken, 'failed');
    expect((await call('POST', `/api/tasks/${failed}/resume`)).statusCode).toBe(200);
    expect(deps.automations.unattended(failed)).toBeNull();
    await until(async () => deps.scheduler.activeCount() === 0);

    const held = (await create('HOLD')).id;
    const busy = (await runNow(held)).taskId!;
    expect((await call('POST', `/api/tasks/${busy}/reply`, { text: 'hi' })).statusCode).toBe(409);
    expect(deps.automations.unattended(busy)).not.toBeNull();
  });
});
