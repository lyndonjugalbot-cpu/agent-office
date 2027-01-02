import type { StateSnapshot } from '@agent-office/shared';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { startOfficeServer, type StartServerOptions } from '../src/boot.js';

describe('startOfficeServer', () => {
  it('binds loopback port 0, serves /api/state, and releases its lockfile on close', async () => {
    const home = mkdtempSync(join(tmpdir(), 'ao-boot-'));
    const srv = await startOfficeServer({
      port: 0,
      dev: false,
      home,
      syncRosterOnStart: false,
      engine: { async *run() {} },
    });
    try {
      expect(srv.port).toBeGreaterThan(0);
      expect(srv.url).toBe(`http://127.0.0.1:${srv.port}`);
      expect(existsSync(join(home, '.agent-office', 'server.lock'))).toBe(true);
      const res = await fetch(`${srv.url}/api/state`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { team: unknown[]; departments: unknown[] };
      expect(Array.isArray(body.team)).toBe(true);
      expect(Array.isArray(body.departments)).toBe(true);
    } finally {
      await srv.close();
    }
    expect(existsSync(join(home, '.agent-office', 'server.lock'))).toBe(false);

    // A second start against the same home succeeds once the first closed.
    const second = await startOfficeServer({
      port: 0,
      dev: false,
      home,
      syncRosterOnStart: false,
      engine: { async *run() {} },
    });
    await second.close();
  });

  it('requires the access key it was given, and never logs or exports it', async () => {
    const key = 'boot-access-key';
    const logs = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const home = mkdtempSync(join(tmpdir(), 'ao-boot-'));
    const srv = await startOfficeServer({
      port: 0, dev: false, home, syncRosterOnStart: false, engine: { async *run() {} }, accessKey: key,
    });
    try {
      expect((await fetch(`${srv.url}/api/state`)).status).toBe(401);
      expect((await fetch(`${srv.url}/api/state`, { headers: { cookie: `agent_office_key=${key}` } })).status).toBe(200);
    } finally {
      await srv.close();
    }
    expect(srv.url).not.toContain(key);
    expect(JSON.stringify(process.env)).not.toContain(key);
    expect(JSON.stringify(logs.map((l) => l.mock.calls))).not.toContain(key);
    vi.restoreAllMocks();
  });

  describe('the automation clock', () => {
    const T = '2026-12-01T10:00:00.000Z';
    /** Starts the server with one automation that has been due for weeks. */
    const withOverdue = async (o: Partial<StartServerOptions>) => {
      const srv = await startOfficeServer({
        port: 0, dev: false, home: mkdtempSync(join(tmpdir(), 'ao-boot-')), syncRosterOnStart: false, engine: { async *run() {} }, ...o,
      });
      const { store } = srv.deps;
      const agentId = store.agents.insert({
        rosterSlug: 'a', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
        personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T, firedAt: null,
      }).id;
      const projectId = store.projects.insert({ name: 'P', folderPath: tmpdir(), brief: '', createdAt: T }).id;
      const { id } = srv.deps.automations.create({
        name: 'Daily', enabled: true, start: { kind: 'daily', time: '09:00' }, steps: [{ agentId, projectId, instructions: 'x' }],
      });
      store.automations.update(id, { nextRunAt: T });
      return { srv, runs: () => srv.deps.automations.runs(id) };
    };
    /** What the page is told, so it can say when nothing will start by itself. */
    const schedulesRun = async (url: string) => ((await (await fetch(`${url}/api/state`)).json()) as StateSnapshot).schedulesRun;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

    it('starts overdue work when it is on, and close() ends it', async () => {
      const { srv, runs } = await withOverdue({ automationClock: { tickMs: 10, pauseMs: 20 } });
      await vi.waitFor(() => expect(runs()).toMatchObject([{ dueAt: T, trigger: 'schedule' }]));
      expect(await schedulesRun(srv.url)).toBe(true);
      await srv.close();
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {}); // a check on the closed database would log one
      await wait(50);
      expect(errors).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it('starts a run for a file put in a watched folder, offline, and close() ends its checks', async () => {
      const errors = vi.spyOn(console, 'error');
      const calls: { offline?: boolean }[] = [];
      const { srv } = await withOverdue({
        automationClock: { tickMs: 10, pauseMs: 20 }, engine: { async *run(p) { calls.push(p); } },
      });
      const { store, automations } = srv.deps;
      const folderPath = mkdtempSync(join(tmpdir(), 'ao-boot-project-'));
      const projectId = store.projects.insert({ name: 'Q', folderPath, brief: '', createdAt: T }).id;
      const agentId = store.agents.list().find((a) => a.nickname === 'Ada')!.id;
      const { id } = automations.create({
        name: 'Invoices', enabled: true, start: { kind: 'files', folder: 'Inbox', internet: false }, steps: [{ agentId, projectId, instructions: 'x' }],
      });
      writeFileSync(join(folderPath, 'Inbox', 'invoice 12.pdf'), 'x');
      await vi.waitFor(() => expect(automations.runs(id)).toMatchObject([{ trigger: 'files', files: ['invoice 12.pdf'] }]), { timeout: 3_000 });
      for (let i = 0; i < 200; i++) writeFileSync(join(folderPath, 'Inbox', `more ${i}.pdf`), 'x'); // so a check is likely under way
      await wait(15);
      await srv.close();
      await wait(50);
      expect(errors.mock.calls).toEqual([]);
      vi.restoreAllMocks();
    });

    it('reviews a new pull request, and close() ends the looking', async () => {
      const errors = vi.spyOn(console, 'error');
      const home = mkdtempSync(join(tmpdir(), 'ao-boot-'));
      const folderPath = mkdtempSync(join(tmpdir(), 'ao-boot-project-'));
      execFileSync('git', ['init', '-q'], { cwd: folderPath });
      execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:acme/shop.git'], { cwd: folderPath });
      mkdirSync(join(home, '.agent-office-reviews', '9', 'code'), { recursive: true }); // what a crash left
      const calls: { cwd: string }[] = [];
      const { srv } = await withOverdue({ home, automationClock: { tickMs: 10, pauseMs: 20, pullsMs: 20 }, engine: { async *run(p) { calls.push(p); } } });
      expect(existsSync(join(home, '.agent-office-reviews', '9'))).toBe(false);
      const { store, automations } = srv.deps;
      const projectId = store.projects.insert({ name: 'Q', folderPath, brief: '', createdAt: T }).id;
      const agentId = store.agents.list().find((a) => a.nickname === 'Ada')!.id;
      const { id } = automations.create({ name: 'Reviews', enabled: true, start: { kind: 'pull_request', authors: 'mine' }, steps: [{ agentId, projectId, instructions: 'x' }] });
      const pull = { number: 7, title: 'Add a cart', createdAt: new Date(Date.now() + 1_000).toISOString(), code: { 'a.ts': 'x' } };
      writeFileSync(join(home, '.agent-office', 'fake-github.json'), JSON.stringify({ login: 'ada', repos: { 'acme/shop': { pulls: [pull] } } }));
      await vi.waitFor(() => expect(automations.runs(id)).toMatchObject([{ trigger: 'pull_request', pull: { number: 7, title: 'Add a cart' } }]), { timeout: 3_000 });
      await vi.waitFor(() => expect(calls.some((c) => c.cwd.startsWith(join(home, '.agent-office-reviews')))).toBe(true), { timeout: 3_000 });
      await srv.close();
      await wait(50);
      expect(errors.mock.calls).toEqual([]);
      vi.restoreAllMocks();
    });

    it('is off unless asked for', async () => {
      const { srv, runs } = await withOverdue({});
      await wait(100);
      expect(runs()).toEqual([]);
      expect(await schedulesRun(srv.url)).toBe(false);
      await srv.close();
    });
  });
});
