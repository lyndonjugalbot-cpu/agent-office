import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GitHubStatus, ServerEvent } from '@agent-office/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { createApp, type AppDeps } from '../../src/app.js';
import { FakeEngine } from '../../src/runner/fake-engine.js';

let base: string;
let deps: AppDeps;
let app: FastifyInstance;
let events: ServerEvent[];
const call = (method: 'GET' | 'POST', url: string) => app.inject({ method, url, headers: { host: 'localhost:7420', 'content-type': 'application/json' } });
const github = (x: object): void => writeFileSync(join(deps.paths.root, 'fake-github.json'), JSON.stringify(x));
const told = (): string[] => events.flatMap((e) => (e.type === 'settings.updated' ? [e.settings.github.state] : []));

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'api-github-'));
  for (const d of ['app', 'real', 'proj']) mkdirSync(join(base, d));
  deps = createApp({ home: join(base, 'app'), realHome: join(base, 'real'), engine: new FakeEngine([]) });
  events = [];
  deps.events.subscribe((e) => events.push(e));
  app = await buildServer(deps, { port: 7420, dev: false });
});
afterEach(async () => {
  deps.githubAccount.stop();
  await app.close();
  deps.store.close();
  rmSync(base, { recursive: true, force: true });
});

describe('GitHub routes', () => {
  it('tells who is signed in, in the settings too, and says so when it changes', async () => {
    expect((await call('GET', '/api/settings')).json().github).toEqual({ state: 'unknown', login: null, code: null, url: null, error: null });
    expect((await call('POST', '/api/github/status')).json()).toMatchObject({ state: 'signed_out', login: null });
    github({ login: 'ada' });
    expect((await call('POST', '/api/github/status')).json()).toMatchObject({ state: 'signed_in', login: 'ada' });
    await call('POST', '/api/github/status');
    expect(told()).toEqual(['signed_out', 'signed_in']);
    expect((await call('GET', '/api/state')).json().settings.github.login).toBe('ada');
  });
  it('signs in with a code, and can stop it', async () => {
    const started: GitHubStatus = (await call('POST', '/api/github/sign-in')).json();
    expect(started).toMatchObject({ state: 'signing_in', code: 'ABCD-1234', url: 'https://github.com/login/device' });
    expect((await call('POST', '/api/github/sign-in/cancel')).json()).toMatchObject({ state: 'signed_out', code: null });
    await call('POST', '/api/github/sign-in');
    github({ login: 'ada' });
    await vi.waitFor(() => expect(told().at(-1)).toBe('signed_in'));
  });
  it('tells which repo a project belongs to', async () => {
    const folder = join(base, 'proj');
    const { id } = deps.store.projects.insert({ name: 'P', folderPath: folder, brief: '', createdAt: '2027-01-02T10:00:00.000Z' });
    const repo = async () => (await call('GET', `/api/projects/${id}/repo`)).json();
    expect(await repo()).toEqual({ repo: null, problem: "This project's folder isn't linked to a repo on github.com." });
    execFileSync('git', ['init', '-q'], { cwd: folder });
    execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:acme/shop.git'], { cwd: folder });
    expect(await repo()).toEqual({ repo: 'acme/shop', problem: null });
    rmSync(folder, { recursive: true });
    expect(await repo()).toEqual({ repo: null, problem: "The project folder wasn't found. Pull requests will be looked for when it's back." });
    expect((await call('GET', '/api/projects/999/repo')).statusCode).toBe(404);
  });
});
