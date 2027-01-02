import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACTIVITY_PAGE, StateSnapshot, type ServerEvent } from '@agent-office/shared';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { devMode } from '../../src/api/guards.js';
import { buildServer } from '../../src/api/server.js';
import { MAX_BUFFERED_BYTES, sendEvent } from '../../src/api/ws.js';
import { createApp, type AppDeps } from '../../src/app.js';
import type { AuthReading } from '../../src/claude/auth-status.js';
import { appPaths, ensureAppDirs } from '../../src/config/paths.js';
import { REMOVED_KEY_LOG } from '../../src/config/config-file.js';
import { SIGN_IN_EXPIRED_MESSAGE, SUBSCRIPTION_ONLY_MESSAGE } from '../../src/runner/explain-error.js';
import { FakeEngine, type FakeScript } from '../../src/runner/fake-engine.js';

const FIX = join(import.meta.dirname, '..', 'fixtures', 'agency-agents');
const PORT = 7420;
const HOST = `localhost:${PORT}`;
const SLUG = 'engineering-frontend-developer';
const SLUG2 = 'design-ui-designer';

const SCRIPTS: FakeScript[] = [
  { match: 'QUICK', steps: [{ say: 'hi' }, { result: { costUsd: 0.01 } }] },
  { match: 'HOLD', steps: [{ waitForAbort: true }] },
  { match: 'ASK', steps: [{ tool: 'Bash', input: { command: 'npm install left-pad' } }, { result: { costUsd: 0 } }] },
  { match: 'RATE', steps: [{ rateLimit: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.42 } }, { result: { costUsd: 0 } }] },
  { match: 'BADKEY', steps: [{ throw: '401 authentication_error' }] },
  { match: 'OFFSUB', steps: [{ init: { apiKeySource: 'ANTHROPIC_API_KEY' } }, { say: 'hi' }, { result: { costUsd: 0 } }] },
];

let auth: AuthReading;
let probeCalls: number;
let gate: Promise<void> | null;
let repo: string; // a git repo holding the roster fixture, cloned over file://
let base: string;
let appHome: string;
let realHome: string;
let folder: string;
let deps: AppDeps;
let app: FastifyInstance;
let emitted: ServerEvent[];
const extraServers: FastifyInstance[] = [];

type Headers = Record<string, string>;

function raw(method: InjectOptions['method'], url: string, payload?: string, headers: Headers = {}): Promise<LightMyRequestResponse> {
  return app.inject({ method, url, ...(payload !== undefined ? { payload } : {}), headers: { host: HOST, ...headers } });
}
const get = (url: string, headers: Headers = {}) => raw('GET', url, undefined, headers);
const send = (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE') => (url: string, body?: unknown, headers: Headers = {}) =>
  raw(method, url, body === undefined ? undefined : JSON.stringify(body), { 'content-type': 'application/json', ...headers });
const post = send('POST');
const put = send('PUT');
const patch = send('PATCH');
const del = send('DELETE');

/** Polls (macrotask turns) until `cond` holds. */
async function waitFor(cond: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('waitFor: condition not met in time');
}

const taskStatus = async (id: number): Promise<string> => (await get(`/api/tasks/${id}`)).json().task.status;
const waitStatus = (id: number, status: string) => waitFor(async () => (await taskStatus(id)) === status);

async function hire(slug = SLUG): Promise<number> {
  const r = await post('/api/team', { slug });
  expect(r.statusCode).toBe(201);
  return r.json().id;
}
async function createProject(): Promise<number> {
  const r = await post('/api/projects', { name: 'Site', folderPath: folder });
  expect(r.statusCode).toBe(201);
  return r.json().id;
}
async function createTask(agentId: number, projectId: number, instructions: string): Promise<number> {
  const r = await post('/api/tasks', { agentId, projectId, instructions });
  expect(r.statusCode).toBe(201);
  return r.json().id;
}

function openWs(url: string, o: { origin?: string; host?: string }): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { ...(o.origin ? { origin: o.origin } : {}), ...(o.host ? { headers: { host: o.host } } : {}) });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

/** Opens a socket, runs `action`, and collects messages until `until` holds (or 3 s pass). */
async function collectWs(
  url: string,
  o: { origin?: string },
  action: () => Promise<unknown>,
  until: (msgs: ServerEvent[]) => boolean = (m) => m.some((x) => x.type === 'task.updated'),
): Promise<ServerEvent[]> {
  const ws = await openWs(url, o);
  const msgs: ServerEvent[] = [];
  ws.on('message', (data) => msgs.push(JSON.parse(String(data)) as ServerEvent));
  try {
    await action();
    await waitFor(() => until(msgs)).catch(() => {});
  } finally {
    ws.close();
  }
  return msgs;
}

/** A second server on a real port (0 = any free port); returns its ws:// URL and allowed origin. */
async function listening(): Promise<{ url: string; origin: string; port: number }> {
  const s = await buildServer(deps, { port: 0, dev: false });
  extraServers.push(s);
  await s.listen({ host: '127.0.0.1', port: 0 });
  const port = (s.server.address() as AddressInfo).port;
  return { url: `ws://127.0.0.1:${port}/ws`, origin: `http://127.0.0.1:${port}`, port };
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'api-roster-'));
  cpSync(FIX, repo, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'fixture');
  process.env.AGENT_OFFICE_ROSTER_URL = `file://${repo}`;
});

afterAll(() => {
  delete process.env.AGENT_OFFICE_ROSTER_URL;
  rmSync(repo, { recursive: true, force: true });
});

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'api-'));
  appHome = join(base, 'app');
  realHome = join(base, 'real');
  folder = join(base, 'proj');
  for (const d of [appHome, realHome, folder]) mkdirSync(d);
  auth = { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null };
  probeCalls = 0;
  gate = null;
  deps = createApp({
    home: appHome, realHome, engine: new FakeEngine(SCRIPTS),
    authProbe: () => { probeCalls++; return (gate ?? Promise.resolve()).then(() => auth); },
  });
  emitted = [];
  deps.events.subscribe((e) => emitted.push(e));
  await deps.roster.ensureCloned();
  app = await buildServer(deps, { port: PORT, dev: false });
  await deps.claude.check(); // nothing starts before the first sign-in check
  emitted = [];
  probeCalls = 0;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  deps.scheduler.stopAll();
  await waitFor(() => deps.store.tasks.list({ statuses: ['working', 'waiting_for_you'] }).length === 0);
  for (const s of extraServers.splice(0)) await s.close();
  await app.close();
  deps.store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('guards', () => {
  it('rejects foreign Host', async () => expect((await get('/api/state', { host: 'evil.com' })).statusCode).toBe(403));
  it('rejects foreign Origin', async () =>
    expect((await post('/api/team', { slug: 'x' }, { origin: 'https://evil.example' })).statusCode).toBe(403));
  it('requires JSON content type for writes', async () =>
    expect((await raw('POST', '/api/roster/update', 'x', { 'content-type': 'text/plain' })).statusCode).toBe(415));

  it('allows 127.0.0.1:<port> and the app origins; a missing Origin is allowed', async () => {
    expect((await get('/api/state', { host: `127.0.0.1:${PORT}` })).statusCode).toBe(200);
    expect((await get('/api/state', { origin: `http://localhost:${PORT}` })).statusCode).toBe(200);
    expect((await get('/api/state', { origin: `http://127.0.0.1:${PORT}` })).statusCode).toBe(200);
    expect((await get('/api/state')).statusCode).toBe(200);
  });
  it('rejects another port, https origin, a missing Host and the Vite host outside dev', async () => {
    expect((await get('/api/state', { host: 'localhost:7421' })).statusCode).toBe(403);
    expect((await get('/api/state', { origin: `https://localhost:${PORT}` })).statusCode).toBe(403);
    expect((await get('/api/state', { origin: 'null' })).statusCode).toBe(403);
    expect((await get('/api/state', { host: 'localhost:7421' })).statusCode).toBe(403);
    const r = await get('/api/state', { origin: 'http://localhost:7421' });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toHaveProperty('error');
  });
  it('dev also allows the Vite dev server at localhost:7421, never 5173', async () => {
    await app.close();
    app = await buildServer(deps, { port: PORT, dev: true });
    expect((await get('/api/state', { host: 'localhost:7421', origin: 'http://localhost:7421' })).statusCode).toBe(200);
    expect((await get('/api/state', { host: 'localhost:5173' })).statusCode).toBe(403);
    expect((await get('/api/state', { origin: 'http://localhost:5173' })).statusCode).toBe(403);
    expect((await get('/api/state', { host: '127.0.0.1:7421' })).statusCode).toBe(403);
  });
  it('dev mode is opt-in: only AGENT_OFFICE_DEV=1', () => {
    expect(devMode({ AGENT_OFFICE_DEV: '1' })).toBe(true);
    for (const env of [{}, { AGENT_OFFICE_DEV: '0' }, { AGENT_OFFICE_DEV: 'true' }, { NODE_ENV: 'development' }]) expect(devMode(env)).toBe(false);
  });
  it('content type: DELETE and PATCH need JSON too; a charset suffix is fine', async () => {
    const id = await hire();
    expect((await raw('DELETE', `/api/team/${id}`)).statusCode).toBe(415);
    expect((await raw('PATCH', `/api/team/${id}`, '{"nickname":"A"}')).statusCode).toBe(415);
    expect((await raw('PATCH', `/api/team/${id}`, '{"nickname":"A"}', { 'content-type': 'application/json; charset=utf-8' })).statusCode).toBe(200);
  });
});

describe('REST', () => {
  it('state has the snapshot shape', async () => {
    const body = (await get('/api/state')).json();
    expect(Object.keys(body).sort())
      .toEqual(['approvals', 'automations', 'departments', 'divisions', 'jobs', 'offlineCommands', 'planUsage', 'projects', 'roster', 'schedulesRun', 'settings', 'tasks', 'team', 'todaySpendUsd']);
    expect(StateSnapshot.safeParse(body).success).toBe(true);
    expect(body.roster.available).toBe(true);
  });

  it('plan usage from a rate-limit event shows in the state and is announced', async () => {
    const t = await createTask(await hire(), await createProject(), 'RATE');
    await waitStatus(t, 'done');
    expect((await get('/api/state')).json().planUsage.windows.five_hour.utilization).toBe(42);
    expect(emitted.some((e) => e.type === 'plan.usage')).toBe(true);
  });

  it('settings view has the limits and the sign-in status; an apiKey field is a 400', async () => {
    expect((await get('/api/settings')).json()).toEqual({ concurrency: 3, claude: { ...auth, checkedAt: expect.any(String), held: null }, providers: expect.any(Array), providerOrder: ['claude', 'chatgpt', 'gemini'], github: { state: 'unknown', login: null, code: null, url: null, error: null } });
    expect((await put('/api/settings', { apiKey: 'sk-ant-api03-' + 'x'.repeat(20) })).statusCode).toBe(400);
  });

  it('invalid task body → 400', async () => expect((await post('/api/tasks', { agentId: 1 })).statusCode).toBe(400));
  it('unknown slug → 404 with error', async () => {
    const r = await post('/api/team', { slug: 'nope' });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toHaveProperty('error');
  });

  it('second approval 409', async () => {
    const t = await createTask(await hire(), await createProject(), 'ASK');
    await waitFor(() => deps.approvals.pending().length === 1);
    const id = deps.approvals.pending()[0]!.id;
    expect((await post(`/api/approvals/${id}`, { decision: 'approve' })).statusCode).toBe(200);
    expect((await post(`/api/approvals/${id}`, { decision: 'deny' })).statusCode).toBe(409);
    await waitStatus(t, 'done');
    // M11: the activity log has the ask and the answer, as approval events.
    const evs = (await get(`/api/tasks/${t}`)).json().events.filter((e: { kind: string }) => e.kind === 'approval');
    expect(evs.map((e: { summary: string; detail: unknown }) => [e.summary, e.detail])).toEqual([
      ['Asked to install software: `npm install left-pad`', { approvalId: id, status: 'pending' }],
      ['Approved', { approvalId: id, status: 'approved' }],
    ]);
  });

  it('concurrency 5 → 400', async () => expect((await put('/api/settings', { concurrency: 5 })).statusCode).toBe(400));

  it('roster: list, filter, one agent with persona, unknown → 404, update emits roster.updated', async () => {
    const all = (await get('/api/roster')).json();
    expect(all.length).toBeGreaterThan(2);
    expect(all[0]).not.toHaveProperty('persona');
    const design = (await get('/api/roster?division=design')).json() as { division: string }[];
    expect(design.length).toBeGreaterThan(0);
    expect(design.every((c) => c.division === 'design')).toBe(true);
    expect((await get(`/api/roster/${SLUG}`)).json()).toHaveProperty('persona');
    expect((await get('/api/roster/nope')).statusCode).toBe(404);
    const r = await post('/api/roster/update');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ available: true, error: null });
    expect(emitted.map((e) => e.type)).toContain('roster.updated');
  });

  it('team: hire, edit, persona diff and update, fire', async () => {
    const id = await hire();
    expect((await patch(`/api/team/${id}`, { nickname: 'Ada' })).json().nickname).toBe('Ada');
    expect((await patch(`/api/team/${id}`, { model: 'gpt-5' })).statusCode).toBe(400);
    expect((await get(`/api/team/${id}/persona-diff`)).json()).toHaveProperty('patch');
    expect((await post(`/api/team/${id}/persona-update`)).statusCode).toBe(200);
    expect((await del(`/api/team/${id}`)).statusCode).toBe(204);
    // Only the CEO is left: it is always there and can't be fired.
    expect((await get('/api/state')).json().team.map((a: { nickname: string }) => a.nickname)).toEqual(['CEO']);
    const ceoId = (await get('/api/state')).json().team[0].id;
    expect((await del(`/api/team/${ceoId}`)).statusCode).toBe(409);
    expect((await del('/api/team/999')).statusCode).toBe(404);
    expect((await del('/api/team/abc')).statusCode).toBe(400);
  });

  it('projects: create, edit, git init; fs dirs', async () => {
    const id = await createProject();
    expect((await patch(`/api/projects/${id}`, { brief: 'Be nice' })).json().brief).toBe('Be nice');
    const g = await post(`/api/projects/${id}/git-init`);
    expect(g.statusCode).toBe(200);
    expect(g.json().hasGit).toBe(true);
    expect((await post(`/api/projects/${id}/git-init`)).statusCode).toBe(409);
    expect((await post('/api/projects', { name: 'x', folderPath: join(base, 'missing') })).statusCode).toBe(400);
    const dirs = (await get(`/api/fs/dirs?path=${encodeURIComponent(base)}`)).json();
    expect(dirs.dirs).toEqual(['app', 'proj', 'real']);
    expect((await get('/api/fs/dirs?path=relative')).statusCode).toBe(400);
  });

  it('tasks: create, list with filters, page through events with beforeSeq', async () => {
    const agentId = await hire();
    const projectId = await createProject();
    const id = await createTask(agentId, projectId, 'QUICK');
    await waitStatus(id, 'done');
    expect((await get(`/api/tasks?projectId=${projectId}`)).json().map((t: { id: number }) => t.id)).toEqual([id]);
    expect((await get(`/api/tasks?agentId=${agentId + 1}`)).json()).toEqual([]);
    expect((await get('/api/tasks?projectId=x')).statusCode).toBe(400);
    const seen = deps.store.events.list(id).length;
    for (let i = 0; i < ACTIVITY_PAGE + 20; i++) deps.store.events.append(id, 'said', `line ${i}`);
    const total = seen + ACTIVITY_PAGE + 20;
    const first = (await get(`/api/tasks/${id}`)).json();
    expect(Object.keys(first).sort()).toEqual(['approvals', 'events', 'task']);
    expect(first.events).toHaveLength(ACTIVITY_PAGE);
    expect(first.events.at(-1).seq).toBe(total);
    const older = (await get(`/api/tasks/${id}?beforeSeq=${first.events[0].seq}`)).json();
    expect(older.events.map((e: { seq: number }) => e.seq)).toEqual(Array.from({ length: total - ACTIVITY_PAGE }, (_, i) => i + 1));
    expect((await get('/api/tasks/999')).statusCode).toBe(404);
  });

  it('tasks: stop, reply, resume', async () => {
    const id = await createTask(await hire(), await createProject(), 'HOLD');
    await waitStatus(id, 'working');
    expect((await post(`/api/tasks/${id}/stop`)).statusCode).toBe(200);
    await waitStatus(id, 'stopped');
    expect((await post(`/api/tasks/${id}/reply`, { text: '' })).statusCode).toBe(400);
    expect((await post(`/api/tasks/${id}/reply`, { text: 'HOLD on' })).statusCode).toBe(200);
    await waitStatus(id, 'working');
    expect((await post(`/api/tasks/${id}/reply`, { text: 'again' })).statusCode).toBe(409);
    await post(`/api/tasks/${id}/stop`);
    await waitStatus(id, 'stopped');
    // The resume prompt matches no fake script, so the resumed run fails; the API calls are what is checked here.
    // A budget an old client still sends is ignored (no-budgets spec §8).
    const r = await post(`/api/tasks/${id}/resume`, { extraBudgetUsd: 1000 });
    expect(r.statusCode).toBe(200);
    expect(r.json()).not.toHaveProperty('budgetUsd');
    await waitStatus(id, 'failed');
    expect((await post(`/api/tasks/${id}/resume`)).statusCode).toBe(200); // no body at all
  });
});

describe('decisions', () => {
  it('D1: app data lives under home, while the gate, Projects and fs use the real home', async () => {
    expect(deps.home).toBe(realHome);
    expect(deps.paths.root).toBe(join(appHome, '.agent-office'));
    expect(existsSync(join(appHome, '.agent-office', 'office.db'))).toBe(true);
    expect(existsSync(join(realHome, '.agent-office'))).toBe(false);
    expect((await get('/api/fs/dirs')).json().path).toBe(realpathSync(realHome));
    mkdirSync(join(realHome, '.claude', 'projects'), { recursive: true });
    for (const p of [join(realHome, '.claude'), join(realHome, '.claude', 'projects'), deps.paths.root]) {
      const listed = await get(`/api/fs/dirs?path=${encodeURIComponent(p)}`);
      expect(listed.statusCode).toBe(400);
      expect(listed.json()).toEqual({ error: 'That folder is off limits.' });
    }
    const r = await post('/api/projects', { name: 'x', folderPath: join(realHome, '.claude') });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/Claude settings/);
  });

  it('D5: approvals drive waiting_for_you through the scheduler', async () => {
    const t = await createTask(await hire(), await createProject(), 'ASK');
    await waitStatus(t, 'waiting_for_you');
    const detail = (await get(`/api/tasks/${t}`)).json();
    expect(detail.approvals).toHaveLength(1);
    expect((await get('/api/state')).json().approvals).toHaveLength(1);
    await post(`/api/approvals/${detail.approvals[0].id}`, { decision: 'deny', note: 'no' });
    await waitStatus(t, 'done');
  });

  it('POST /api/claude/status checks again, announces it, and the queue follows the sign-in', async () => {
    auth = { state: 'signed_out', email: null, plan: null, expiresAt: null };
    const r = await post('/api/claude/status', {});
    expect(r.statusCode).toBe(200);
    expect(r.json().state).toBe('signed_out');
    expect(emitted.some((e) => e.type === 'settings.updated' && e.settings.claude.state === 'signed_out')).toBe(true);
    const t = await createTask(await hire(), await createProject(), 'QUICK');
    await new Promise((res) => setTimeout(res, 50));
    expect(await taskStatus(t)).toBe('queued');
    auth = { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null };
    expect((await post('/api/claude/status', {})).json().state).toBe('signed_in');
    await waitStatus(t, 'done');
  });

  it('a ChatGPT agent\'s task waits until ChatGPT reads signed in, then runs', async () => {
    const r = await post('/api/team', { slug: SLUG, provider: 'chatgpt' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ provider: 'chatgpt', model: 'default' });
    const t = await createTask(r.json().id, await createProject(), 'QUICK');
    await new Promise((res) => setTimeout(res, 50));
    expect(await taskStatus(t)).toBe('queued');
    await post('/api/providers/chatgpt/status', {});
    await waitStatus(t, 'done');
  });

  it('POST /api/providers/:p/status checks one provider; an unknown one is a 404', async () => {
    const r = await post('/api/providers/chatgpt/status', {});
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ provider: 'chatgpt', installed: true, state: 'signed_in', runnable: true });
    expect((await post('/api/providers/claude/status', {})).json()).toMatchObject({ provider: 'claude', runnable: true });
    expect((await post('/api/providers/llama/status', {})).statusCode).toBe(404);
    const settings = (await get('/api/settings')).json();
    expect(settings.providers.map((p: { provider: string }) => p.provider)).toEqual(['claude', 'chatgpt', 'gemini']);
  });

  it('a bad key (sign-in failure) fails the task and checks the sign-in again', async () => {
    const t = await createTask(await hire(), await createProject(), 'BADKEY');
    await waitStatus(t, 'failed');
    expect((await get(`/api/tasks/${t}`)).json().task.error).toBe(SIGN_IN_EXPIRED_MESSAGE);
    await waitFor(() => probeCalls >= 1);
    await new Promise((r) => setTimeout(r, 50));
    expect(probeCalls).toBe(1);
  });

  it('R13: after a sign-in failure the queue holds until the re-check resolves; a signed-out result holds it too', async () => {
    let release: () => void = () => {};
    gate = new Promise<void>((r) => { release = r; });
    const projectId = await createProject();
    const bad = await createTask(await hire(), projectId, 'BADKEY');
    await waitStatus(bad, 'failed');
    const next = await createTask(await hire(SLUG2), projectId, 'QUICK');
    await new Promise((r) => setTimeout(r, 50));
    expect(await taskStatus(next)).toBe('queued');
    auth = { state: 'signed_out', email: null, plan: null, expiresAt: null };
    release();
    gate = null;
    await waitFor(() => deps.claude.status().state === 'signed_out');
    await new Promise((r) => setTimeout(r, 50));
    expect(await taskStatus(next)).toBe('queued');
    expect((await get('/api/settings')).json().claude.held).toBeNull(); // not latched: the sign-in itself holds the queue
    auth = { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null };
    await deps.claude.check(); // e.g. the 10-minute check once the owner signed in again
    await waitStatus(next, 'done');
  });

  it('R22: a refusal the status check cannot see latches the queue; only Check again opens it', async () => {
    const projectId = await createProject();
    const bad = await createTask(await hire(), projectId, 'BADKEY');
    await waitStatus(bad, 'failed');
    await waitFor(() => probeCalls >= 1); // the re-check ran, and still says signed in
    await new Promise((r) => setTimeout(r, 50));
    const next = await createTask(await hire(SLUG2), projectId, 'QUICK');
    await new Promise((r) => setTimeout(r, 50));
    expect(await taskStatus(next)).toBe('queued');
    expect(deps.claude.status().state).toBe('signed_in');
    expect((await get('/api/settings')).json().claude.held).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(emitted.some((e) => e.type === 'settings.updated' && e.settings.claude.held === SIGN_IN_EXPIRED_MESSAGE)).toBe(true);
    // A check that is not the owner's (the 10-minute timer runs exactly this) finds signed in and changes nothing.
    await deps.claude.check();
    await new Promise((r) => setTimeout(r, 50));
    expect(await taskStatus(next)).toBe('queued');
    expect(deps.signInHold.held()).toBe(SIGN_IN_EXPIRED_MESSAGE);
    // Check again (the owner) clears it and the task runs.
    const r = await post('/api/claude/status', {});
    expect(r.json().state).toBe('signed_in');
    await waitStatus(next, 'done');
    expect((await get('/api/settings')).json().claude.held).toBeNull();
    expect(emitted.filter((e) => e.type === 'settings.updated').at(-1)).toMatchObject({ settings: { claude: { held: null } } });
  });

  it('R22: a run refused as not on the subscription latches the queue the same way', async () => {
    const projectId = await createProject();
    const bad = await createTask(await hire(), projectId, 'OFFSUB');
    await waitStatus(bad, 'failed');
    expect((await get(`/api/tasks/${bad}`)).json().task.error).toBe(SUBSCRIPTION_ONLY_MESSAGE);
    await waitFor(() => deps.signInHold.held() === SUBSCRIPTION_ONLY_MESSAGE);
    const next = await createTask(await hire(SLUG2), projectId, 'QUICK');
    await new Promise((r) => setTimeout(r, 50));
    expect(await taskStatus(next)).toBe('queued');
    await post('/api/claude/status', {});
    await waitStatus(next, 'done');
  });

  it('R22: Check again that finds the sign-in gone keeps the latch', async () => {
    const projectId = await createProject();
    await waitStatus(await createTask(await hire(), projectId, 'BADKEY'), 'failed');
    await waitFor(() => deps.signInHold.held() !== null);
    auth = { state: 'signed_out', email: null, plan: null, expiresAt: null };
    expect((await post('/api/claude/status', {})).json().state).toBe('signed_out');
    expect(deps.signInHold.held()).toBe(SIGN_IN_EXPIRED_MESSAGE);
    auth = { state: 'signed_in', email: 'you@example.com', plan: 'max', expiresAt: null };
    await deps.claude.check(); // the 10-minute check, armed while signed out
    const next = await createTask(await hire(SLUG2), projectId, 'QUICK');
    await new Promise((r) => setTimeout(r, 50));
    expect(await taskStatus(next)).toBe('queued');
    await post('/api/claude/status', {});
    await waitStatus(next, 'done');
  });

  it('createApp removes a stored API key and logs it once', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const home3 = join(base, 'app4');
    const p = appPaths(home3);
    ensureAppDirs(p);
    writeFileSync(p.config, '{"apiKey":"sk-test"}');
    const other = createApp({ home: home3, realHome, engine: new FakeEngine(SCRIPTS), authProbe: () => Promise.resolve(auth) });
    try {
      expect(JSON.parse(readFileSync(p.config, 'utf8'))).toEqual({});
      expect(log.mock.calls.filter((c) => c[0] === REMOVED_KEY_LOG)).toHaveLength(1);
    } finally {
      other.store.close();
    }
  });

  it('D6: raising concurrency kicks the queue', async () => {
    await put('/api/settings', { concurrency: 1 });
    const projectId = await createProject();
    const a = await createTask(await hire(SLUG), projectId, 'HOLD');
    const b = await createTask(await hire(SLUG2), projectId, 'HOLD');
    await waitStatus(a, 'working');
    expect(await taskStatus(b)).toBe('queued');
    const kick = vi.spyOn(deps.scheduler, 'kick');
    const r = await put('/api/settings', { concurrency: 2 });
    expect(r.json()).toMatchObject({ concurrency: 2 });
    expect(kick).toHaveBeenCalled();
    await waitStatus(b, 'working');
    expect(emitted.filter((e) => e.type === 'settings.updated').length).toBeGreaterThanOrEqual(2);
  });

  it('settings have no default budget, and a PUT with one is refused', async () => {
    expect((await get('/api/settings')).json()).not.toHaveProperty('defaultBudgetUsd');
    expect((await put('/api/settings', { defaultBudgetUsd: 5 })).statusCode).toBe(400);
  });

  it('D9: unexpected errors → 500 with a generic message; bad JSON → 400; unknown route → 404', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(deps.scheduler, 'list').mockImplementation(() => {
      throw new Error('internal detail /secret/path');
    });
    const r = await get('/api/tasks');
    expect(r.statusCode).toBe(500);
    expect(r.json()).toEqual({ error: 'Something went wrong.' });
    expect(r.body).not.toContain('secret');
    expect(log).toHaveBeenCalled();
    const bad = await raw('POST', '/api/team', '{bad', { 'content-type': 'application/json' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toHaveProperty('error');
    const missing = await get('/api/nope');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toHaveProperty('error');
  });

  it('D11: a task for a fired agent → 409', async () => {
    const agentId = await hire();
    const projectId = await createProject();
    expect((await del(`/api/team/${agentId}`)).statusCode).toBe(204);
    const r = await post('/api/tasks', { agentId, projectId, instructions: 'QUICK' });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toHaveProperty('error');
  });

  it('M3: nothing starts before the first sign-in check', async () => {
    const home2 = join(base, 'app3');
    const fresh = createApp({ home: home2, realHome, engine: new FakeEngine(SCRIPTS), authProbe: () => Promise.resolve(auth) });
    try {
      await fresh.roster.ensureCloned();
      const agent = fresh.team.hire({ slug: SLUG, provider: 'claude', model: 'claude-haiku-5-5', extraInstructions: '' });
      const project = fresh.projects.create({ name: 'p', folderPath: folder, brief: '' });
      const t = fresh.scheduler.create({ agentId: agent.id, projectId: project.id, instructions: 'QUICK' });
      await new Promise((r) => setTimeout(r, 50));
      expect(fresh.scheduler.view(t.id).status).toBe('queued');
      await fresh.claude.check();
      await waitFor(() => fresh.scheduler.view(t.id).status === 'done');
    } finally {
      fresh.store.close();
    }
  });

  it('fake auth: AGENT_OFFICE_FAKE_AUTH and the fake-auth file pick the state; a bad value stops start-up', async () => {
    vi.stubEnv('AGENT_OFFICE_ENGINE', 'fake');
    vi.stubEnv('AGENT_OFFICE_FAKE_SCRIPT', join(base, 'unused.json'));
    writeFileSync(join(base, 'unused.json'), '[]');
    vi.stubEnv('AGENT_OFFICE_FAKE_AUTH', 'signed_out');
    const home5 = join(base, 'app5');
    const other = createApp({ home: home5, realHome });
    try {
      expect((await other.claude.check()).state).toBe('signed_out');
      writeFileSync(join(other.paths.root, 'fake-auth'), 'signed_in');
      expect((await other.claude.check()).state).toBe('signed_in');
    } finally {
      other.store.close();
    }
    vi.stubEnv('AGENT_OFFICE_FAKE_AUTH', 'maybe');
    expect(() => createApp({ home: join(base, 'app6'), realHome })).toThrow(/AGENT_OFFICE_FAKE_AUTH/);
  });

  it('D4: AGENT_OFFICE_ENGINE=fake loads the script file', async () => {
    const script = join(base, 'fake.json');
    writeFileSync(script, JSON.stringify([{ match: 'FILE', steps: [{ say: 'from file' }, { result: { costUsd: 0 } }] }]));
    vi.stubEnv('AGENT_OFFICE_ENGINE', 'fake');
    vi.stubEnv('AGENT_OFFICE_FAKE_SCRIPT', script);
    const other = createApp({ home: join(base, 'app2'), realHome });
    try {
      expect((await other.claude.check()).state).toBe('signed_in');
      await other.roster.ensureCloned();
      const agent = other.team.hire({ slug: SLUG, provider: 'claude', model: 'claude-haiku-5-5', extraInstructions: '' });
      const project = other.projects.create({ name: 'p', folderPath: folder, brief: '' });
      const t = other.scheduler.create({ agentId: agent.id, projectId: project.id, instructions: 'FILE' });
      await waitFor(() => other.scheduler.view(t.id).status === 'done');
      expect(other.store.events.list(t.id).map((e) => e.summary)).toContain('from file');
    } finally {
      vi.unstubAllEnvs();
      other.store.close();
    }
  });
});

const SECURITY_HEADERS = {
  'content-security-policy': "frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
};

describe('I3: security headers', () => {
  it('are on API answers, refusals, errors and 404s', async () => {
    for (const r of [await get('/api/state'), await get('/api/state', { host: 'evil.com' }), await get('/api/nope'), await post('/api/tasks', { bad: 1 })]) {
      expect(r.headers).toMatchObject(SECURITY_HEADERS);
    }
  });
});

describe('production static files', () => {
  it('serves webDist with an SPA fallback, behind the same guards', async () => {
    const dist = join(base, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>office</title>');
    writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)');
    await app.close();
    app = await buildServer(deps, { port: PORT, dev: false, webDist: dist });
    expect((await get('/')).body).toContain('office');
    expect((await get('/assets/app.js')).body).toContain('console.log');
    const deep = await get('/projects/3');
    expect(deep.statusCode).toBe(200);
    expect(deep.body).toContain('office');
    expect((await get('/api/nope')).json()).toEqual({ error: 'Not found' });
    expect((await get('/', { host: 'evil.com' })).statusCode).toBe(403);
    // I3: static files and the SPA fallback carry the security headers too.
    for (const r of [await get('/'), await get('/assets/app.js'), deep]) expect(r.headers).toMatchObject(SECURITY_HEADERS);
  });
});

describe('WebSocket', () => {
  it('ws rejects a foreign origin and streams task.updated', async () => {
    const { url, origin: allowedOrigin } = await listening();
    await expect(openWs(url, { origin: 'https://evil.example' })).rejects.toThrow(/403/);
    const agentId = await hire();
    const projectId = await createProject();
    const taskBody = { agentId, projectId, instructions: 'QUICK' };
    const msgs = await collectWs(url, { origin: allowedOrigin }, () => post('/api/tasks', taskBody));
    expect(msgs.map((m) => m.type)).toContain('task.updated');
  });

  it('ws rejects a foreign Host; allows no Origin; unsubscribes from the bus on close', async () => {
    const { url, port } = await listening();
    const baseline = deps.events.size;
    await expect(openWs(url, { host: 'evil.com' })).rejects.toThrow(/403/);
    await expect(openWs(url, { host: `localhost:${port}`, origin: 'http://localhost:7421' })).rejects.toThrow(/403/);
    expect(deps.events.size).toBe(baseline);
    const ws = await openWs(url, {});
    await waitFor(() => deps.events.size === baseline + 1);
    const got: unknown[] = [];
    ws.on('message', (d) => got.push(JSON.parse(String(d))));
    await post('/api/roster/update');
    await waitFor(() => got.length > 0);
    ws.close();
    await waitFor(() => deps.events.size === baseline);
    deps.events.emit({ type: 'project.updated', projects: [] }); // must not throw with no live sockets
  });

  it('GET /ws without an upgrade → 404 with { error }', async () => {
    const r = await get('/ws');
    expect(r.statusCode).toBe(404);
    expect(r.json()).toHaveProperty('error');
  });

  it('sendEvent: sends JSON to an open socket; terminates one that is too far behind or closed', () => {
    const e: ServerEvent = { type: 'project.updated', projects: [] };
    const mk = (o: { readyState?: number; bufferedAmount?: number }) => {
      const sock = { OPEN: 1, readyState: 1, bufferedAmount: 0, sent: [] as string[], terminated: false, ...o,
        send(d: string) { this.sent.push(d); }, terminate() { this.terminated = true; } };
      return sock;
    };
    const ok = mk({});
    expect(sendEvent(ok, e)).toBe(true);
    expect(ok.sent).toEqual([JSON.stringify(e)]);
    const slow = mk({ bufferedAmount: MAX_BUFFERED_BYTES + 1 });
    expect(sendEvent(slow, e)).toBe(false);
    expect(slow.sent).toEqual([]);
    expect(slow.terminated).toBe(true);
    const atLimit = mk({ bufferedAmount: MAX_BUFFERED_BYTES });
    expect(sendEvent(atLimit, e)).toBe(true);
    const closed = mk({ readyState: 3 });
    expect(sendEvent(closed, e)).toBe(false);
    expect(closed.sent).toEqual([]);
  });
});

describe('provider login and logout routes', () => {
  it('POST /api/providers/:provider/login and logout handle runnable, coming-soon, and unknown providers', async () => {
    const loginClaude = await post('/api/providers/claude/login');
    expect(loginClaude.statusCode).toBe(200);
    expect(loginClaude.json().provider).toBe('claude');

    const logoutChatgpt = await post('/api/providers/chatgpt/logout');
    expect(logoutChatgpt.statusCode).toBe(200);
    expect(logoutChatgpt.json().provider).toBe('chatgpt');

    const loginGemini = await post('/api/providers/gemini/login');
    expect(loginGemini.statusCode).toBe(400);
    expect(loginGemini.json().error).toMatch(/coming soon/i);

    const unknown = await post('/api/providers/unknown/login');
    expect(unknown.statusCode).toBe(404);
  });
});

describe('departments routes', () => {
  it('GET/POST/PATCH/DELETE /api/departments manages custom departments and force-removal', async () => {
    const created = await post('/api/departments', { label: 'Growth Lab', template: 'marketing', color: '#c65d7b' });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ division: 'growth-lab', label: 'Growth Lab', template: 'marketing', color: '#c65d7b', agentIds: [] });

    const list = await get('/api/departments');
    expect(list.statusCode).toBe(200);
    expect(list.json().map((d: { division: string }) => d.division)).toContain('growth-lab');

    const edited = await patch('/api/departments/growth-lab', { label: 'Growth Studio', template: 'design' });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ division: 'growth-lab', label: 'Growth Studio', template: 'design' });

    const hired = await post('/api/team', { slug: SLUG, department: 'growth-lab' });
    expect(hired.statusCode).toBe(201);
    expect(hired.json().division).toBe('growth-lab');

    const conflict = await del('/api/departments/growth-lab', {});
    expect(conflict.statusCode).toBe(409);

    const forced = await del('/api/departments/growth-lab?force=1', {});
    expect(forced.statusCode).toBe(204);
    expect((await get('/api/departments')).json().find((d: { division: string }) => d.division === 'growth-lab')).toBeUndefined();
  });
});
