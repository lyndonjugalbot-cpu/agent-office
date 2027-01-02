import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REVIEW_TEXT_MAX, type Automation, type AutomationRun, type PullReview, type PullView } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { createApp, type AppDeps } from '../../src/app.js';
import { FakeEngine } from '../../src/runner/fake-engine.js';

const T = '2026-12-01T10:00:00.000Z';
let base: string;
let deps: AppDeps;
let app: FastifyInstance;
let id: number;
const call = (method: 'GET' | 'POST', url: string, body?: unknown) =>
  app.inject({ method, url, headers: { host: 'localhost:7420', 'content-type': 'application/json' }, ...(body === undefined ? {} : { payload: JSON.stringify(body) }) });
const file = (): string => join(deps.paths.root, 'fake-github.json');
const pulls = async (): Promise<PullView[]> => (await call('GET', `/api/automations/${id}/pulls`)).json();

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'api-reviews-'));
  for (const d of ['app', 'real', 'proj']) mkdirSync(join(base, d));
  execFileSync('git', ['init', '-q'], { cwd: join(base, 'proj') });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/shop.git'], { cwd: join(base, 'proj') });
  deps = createApp({
    home: join(base, 'app'), realHome: join(base, 'real'), engine: new FakeEngine([{ match: '', steps: [{ say: 'The review' }, { result: { costUsd: 0 } }] }]),
    authProbe: () => Promise.resolve({ state: 'signed_in', email: null, plan: 'max', expiresAt: null }),
  });
  const agentId = deps.store.agents.insert({
    rosterSlug: 'a', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
    personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T, firedAt: null,
  }).id;
  const projectId = deps.store.projects.insert({ name: 'P', folderPath: join(base, 'proj'), brief: '', createdAt: T }).id;
  app = await buildServer(deps, { port: 7420, dev: false });
  await deps.claude.check();
  writeFileSync(file(), JSON.stringify({ login: 'ada', repos: { 'acme/shop': { pulls: [{ number: 7, title: 'Add a cart', code: { 'a.ts': 'x\n' } }] } } }));
  id = (await call('POST', '/api/automations', { name: 'Reviews', start: { kind: 'pull_request', authors: 'mine' }, steps: [{ agentId, projectId, instructions: 'Review it.' }] })).json<Automation>().id;
});
afterEach(async () => {
  deps.scheduler.stopAll();
  await vi.waitFor(() => expect(deps.scheduler.activeCount()).toBe(0));
  deps.reviews.dispose();
  await app.close();
  deps.store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('review routes', () => {
  it('runs, shows, marks as seen and posts a review', async () => {
    const started = await call('POST', `/api/automations/${id}/run`);
    expect(started.statusCode).toBe(201);
    expect(started.json<AutomationRun>()).toMatchObject({ trigger: 'manual', pull: { number: 7, title: 'Add a cart' } });
    await vi.waitFor(async () => expect((await pulls())[0]).toMatchObject({ number: 7, status: 'ready', seen: false }));
    const [{ id: pullId }] = (await pulls()) as [PullView];
    const url = `/api/automations/${id}/pulls/${pullId}`;
    const page = (await call('GET', url)).json<PullReview>();
    expect(page.text).toContain('The review');
    expect((await call('POST', `${url}/seen`)).statusCode).toBe(204);
    expect((await pulls())[0]!.seen).toBe(true);
    expect((await call('POST', `${url}/post`, { text: 'Fine.', headSha: 'other' })).statusCode).toBe(409);
    expect((await call('POST', `${url}/post`, { text: 'Fine.', headSha: page.headSha })).json()).toMatchObject({ status: 'posted' });
    expect(JSON.parse(readFileSync(file(), 'utf8')).comments).toEqual([{ repo: 'acme/shop', number: 7, text: 'Fine.' }]);
    const again = await call('POST', `${url}/review`);
    expect(again.statusCode).toBe(201);
    expect(again.json()).toMatchObject({ trigger: 'manual', pull: { number: 7 } });
  });
  it('refuses what it can\'t do', async () => {
    expect((await call('GET', '/api/automations/999/pulls')).statusCode).toBe(404);
    expect((await call('GET', `/api/automations/${id}/pulls/999`)).statusCode).toBe(404);
    expect((await call('POST', `/api/automations/${id}/pulls/999/review`)).statusCode).toBe(404);
    for (const body of [{ text: '', headSha: 'x' }, { text: ' \n ', headSha: 'x' }, { text: 'x'.repeat(REVIEW_TEXT_MAX + 1), headSha: 'x' }, { text: 'x' }]) {
      expect((await call('POST', `/api/automations/${id}/pulls/1/post`, body)).statusCode).toBe(400);
    }
    writeFileSync(file(), JSON.stringify({ login: null }));
    const r = await call('POST', `/api/automations/${id}/run`);
    expect([r.statusCode, r.json().error]).toEqual([409, 'Sign in to GitHub in Settings first.']);
  });
  it('other automations have no pull requests', async () => {
    const { steps } = (await call('GET', '/api/automations')).json<Automation[]>()[0]!;
    const daily = (await call('POST', '/api/automations', { name: 'D', start: { kind: 'daily', time: '09:00' }, steps })).json<Automation>();
    expect((await call('GET', `/api/automations/${daily.id}/pulls`)).json()).toEqual([]);
    expect((await call('POST', `/api/automations/${daily.id}/run`)).statusCode).toBe(201);
  });
});
