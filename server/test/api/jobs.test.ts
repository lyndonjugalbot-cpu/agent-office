import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CEO_DIVISION, StateSnapshot, type Job } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { createApp, type AppDeps } from '../../src/app.js';
import { FakeEngine } from '../../src/runner/fake-engine.js';

const T = '2026-12-29T10:00:00.000Z';
let base: string;
let deps: AppDeps;
let app: FastifyInstance;
let ada: number;
let projectId: number;

const plan = (checkAfter: boolean) => `\`\`\`json\n${JSON.stringify({ summary: 's', steps: [{ agent: 'Ada', instructions: 'QUICK one', budgetUsd: 1, checkAfter }, { agent: 'Ada', instructions: 'QUICK two', budgetUsd: 1 }] })}\n\`\`\``;
const call = (method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown) =>
  app.inject({ method, url, headers: { host: 'localhost:7420', 'content-type': 'application/json' }, ...(body === undefined ? {} : { payload: JSON.stringify(body) }) });
const until = async (ok: () => Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 500; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 2));
  }
  throw new Error('until: it never happened');
};
const job = async (id: number): Promise<Job> => (await call('GET', `/api/jobs/${id}`)).json();
const statusIs = (id: number, status: Job['status']) => until(async () => (await job(id)).status === status);
const give = async (text: string): Promise<Job> => (await call('POST', '/api/jobs', { projectId, text })).json();
const step = (instructions: string, checkAfter = false) => ({ agentId: ada, instructions, checkAfter });

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'api-jobs-'));
  for (const d of ['app', 'real', 'proj']) mkdirSync(join(base, d));
  deps = createApp({
    home: join(base, 'app'), realHome: join(base, 'real'),
    engine: new FakeEngine([
      { match: 'QUICK', steps: [{ say: 'Did it.' }, { result: { costUsd: 0.01 } }] },
      { match: 'HOLD', steps: [{ waitForAbort: true }] },
      { match: '[check]', steps: [{ say: plan(true) }, { result: { costUsd: 0.02 } }] },
      { match: '[ask]', steps: [{ say: '```json\n{"question":"Blue or green?"}\n```' }, { result: { costUsd: 0.02 } }] },
      { match: '', steps: [{ say: plan(false) }, { result: { costUsd: 0.02 } }] },
    ]),
    authProbe: () => Promise.resolve({ state: 'signed_in', email: null, plan: 'max', expiresAt: null }),
  });
  ada = deps.store.agents.insert({
    rosterSlug: 'a', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
    personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T, firedAt: null,
  }).id;
  projectId = deps.store.projects.insert({ name: 'P', folderPath: join(base, 'proj'), brief: '', createdAt: T }).id;
  app = await buildServer(deps, { port: 7420, dev: false });
  await deps.claude.check();
});
afterEach(async () => {
  deps.jobs.stop();
  deps.scheduler.stopAll();
  await until(async () => deps.scheduler.activeCount() === 0);
  await app.close();
  deps.store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('job routes', () => {
  it('gives a job, shows the plan, approves it and runs it to the end', async () => {
    const made = await call('POST', '/api/jobs', { projectId, text: 'Build a page' });
    expect(made.statusCode).toBe(201);
    const { id } = made.json() as Job;
    await statusIs(id, 'proposed');
    expect((await job(id)).plan!.steps.map((s) => s.instructions)).toEqual(['QUICK one', 'QUICK two']);
    const approved = await call('POST', `/api/jobs/${id}/approve`, { steps: [step('QUICK one'), step('QUICK two')] });
    expect(approved.statusCode).toBe(200);
    await statusIs(id, 'done');
    expect((await job(id)).steps.map((s) => s.result)).toEqual(['Did it.', 'Did it.']);
  });

  it('takes steps that still carry a budget, and drops it (no-budgets spec §6)', async () => {
    const { id } = await give('Build a page');
    await statusIs(id, 'proposed');
    for (const s of (await job(id)).plan!.steps) expect(s).not.toHaveProperty('budgetUsd');
    const approved = await call('POST', `/api/jobs/${id}/approve`, { steps: [{ ...step('QUICK one'), budgetUsd: 1000 }, step('QUICK two')] });
    expect(approved.statusCode).toBe(200);
    for (const s of (approved.json() as Job).steps) expect(s).not.toHaveProperty('budgetUsd');
    await statusIs(id, 'done');
    for (const s of (await job(id)).steps) expect(s).not.toHaveProperty('budgetUsd');
  });

  it('answers a question, continues past a check, changes the next steps and ends', async () => {
    const asked = await give('[ask] a page');
    await statusIs(asked.id, 'question');
    expect((await job(asked.id)).question).toBe('Blue or green?');
    expect((await call('POST', `/api/jobs/${asked.id}/reply`, { text: 'Blue' })).statusCode).toBe(200);
    await statusIs(asked.id, 'proposed');
    expect((await call('POST', `/api/jobs/${asked.id}/end`)).json()).toMatchObject({ status: 'ended' });

    const checked = await give('[check] a page');
    await statusIs(checked.id, 'proposed');
    await call('POST', `/api/jobs/${checked.id}/approve`, { steps: [step('QUICK one', true), step('QUICK two')] });
    await statusIs(checked.id, 'held');
    const patched = await call('PATCH', `/api/jobs/${checked.id}`, { steps: [step('QUICK three')] });
    expect(patched.json().steps.map((s: { instructions: string }) => s.instructions)).toEqual(['QUICK one', 'QUICK three']);
    expect((await call('POST', `/api/jobs/${checked.id}/continue`, {})).statusCode).toBe(200);
    await statusIs(checked.id, 'done');
  });

  it('says what is wrong with a request', async () => {
    expect((await call('POST', '/api/jobs', { projectId, text: '' })).statusCode).toBe(400);
    expect((await call('POST', '/api/jobs', { projectId: 99, text: 'x' })).statusCode).toBe(404);
    expect((await call('GET', '/api/jobs/99')).statusCode).toBe(404);
    const { id } = await give('Build');
    await statusIs(id, 'proposed');
    expect((await call('POST', `/api/jobs/${id}/approve`, { steps: [] })).statusCode).toBe(400);
    expect((await call('POST', `/api/jobs/${id}/continue`, {})).statusCode).toBe(409);
    expect((await call('PATCH', `/api/jobs/${id}`, { steps: [step('x')] })).statusCode).toBe(409);
  });

  it('refuses a reply while the CEO is working', async () => {
    const { id } = await give('HOLD please');
    expect((await call('POST', `/api/jobs/${id}/reply`, { text: 'hi' })).statusCode).toBe(409);
  });

  it('lists CEO jobs a page at a time and puts open jobs in the state', async () => {
    const a = await give('First');
    const b = await give('Second');
    expect((await call('GET', '/api/jobs')).json().map((j: Job) => j.id)).toEqual([b.id, a.id]);
    expect((await call('GET', `/api/jobs?beforeId=${b.id}`)).json().map((j: Job) => j.id)).toEqual([a.id]);
    const state = (await call('GET', '/api/state')).json();
    expect(StateSnapshot.safeParse(state).success).toBe(true);
    expect(state.jobs.map((j: Job) => j.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('refuses an ordinary task for the CEO', async () => {
    const ceo = deps.store.agents.list().find((a) => a.division === CEO_DIVISION)!;
    const res = await call('POST', '/api/tasks', { agentId: ceo.id, projectId, instructions: 'x' });
    expect([res.statusCode, res.json().error]).toEqual([409, 'Give the CEO a job instead.']);
  });
});
