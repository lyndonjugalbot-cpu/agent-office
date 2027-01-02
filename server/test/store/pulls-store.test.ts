import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError } from '../../src/errors.js';
import { isReview, runPull } from '../../src/reviews/run-pull.js';
import { openStore } from '../../src/store/store.js';
import type { AutomationPullRow, Store } from '../../src/store/types.js';

const AT = '2027-01-02T09:00:00.000Z';
const pull = (automationId: number, number: number, o: Partial<AutomationPullRow> = {}): Omit<AutomationPullRow, 'id'> => ({
  automationId, repo: 'acme/shop', number, title: `Change ${number}`, author: 'ada', draft: false, state: 'open', createdAt: AT, headSha: 'a'.repeat(40),
  trusted: true, runId: null, seen: false, postedAt: null, postedUrl: null, ...o,
});

let s: Store;
beforeEach(() => {
  s = openStore(':memory:');
  s.agents.insert({
    rosterSlug: 'r', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-6',
    personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: AT, firedAt: null, personaSnapshot: 'p',
  });
  s.projects.insert({ name: 'P', folderPath: '/p', brief: '', createdAt: AT });
});
afterEach(() => s.close());

const automation = (o: object = {}) => s.automations.insert({
  name: 'Reviews', enabled: true, startJson: '{"kind":"pull_request","authors":"mine"}', nextRunAt: null, offReason: null, createdAt: AT, updatedAt: AT, deletedAt: null, ...o,
});
const run = (automationId: number, o: object = {}) => s.automationRuns.insert({
  automationId, trigger: 'pull_request', dueAt: AT, createdAt: AT, skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false, ...o,
});
const task = (automationRunId: number | null, o: object = {}) => s.tasks.insert({
  projectId: 1, agentId: 1, instructions: 'i', status: 'working', budgetUsd: 0, costUsd: 0, sessionId: null, error: null, createdAt: AT, startedAt: AT,
  finishedAt: null, nextPrompt: null, automationRunId, ...o,
});

describe('the pull requests an automation knows (GitHub trigger spec §4)', () => {
  it('keeps what was written, newest first', () => {
    const { id } = automation();
    const old = s.automationPulls.insert(pull(id, 1));
    const row = s.automationPulls.insert(pull(id, 2, { draft: true, state: 'merged', trusted: false, seen: true, postedAt: AT, postedUrl: 'https://github.com/x' }));
    expect(s.automationPulls.list(id)).toEqual([{ ...pull(id, 2), id: row.id, draft: true, state: 'merged', trusted: false, seen: true, postedAt: AT, postedUrl: 'https://github.com/x' }, { ...pull(id, 1), id: old.id }]);
    expect(s.automationPulls.update(old.id, { title: 'New', headSha: 'b' })).toMatchObject({ title: 'New', headSha: 'b', draft: false });
    expect(s.automationPulls.get(old.id)!.title).toBe('New');
    expect(s.automationPulls.get(99)).toBeUndefined();
    expect(() => s.automationPulls.update(99, { title: 'x' })).toThrow(NotFoundError);
  });
  it('knows each number once for each repo, and every automation has its own', () => {
    const [a, b] = [automation().id, automation().id];
    s.automationPulls.insert(pull(a, 1));
    s.automationPulls.insert(pull(b, 1));
    s.automationPulls.insert(pull(a, 1, { repo: 'acme/site' }));
    expect(() => s.automationPulls.insert(pull(a, 1))).toThrow();
    expect(s.automationPulls.list(a)).toHaveLength(2);
    expect(s.automationPulls.list(b)).toHaveLength(1);
  });
  it('finds the one a run reviews, and forgets some or all of an automation', () => {
    const [a, b] = [automation().id, automation().id];
    const [one, two, three] = [1, 2, 3].map((n) => s.automationPulls.insert(pull(a, n)));
    s.automationPulls.insert(pull(b, 1));
    const r = run(a);
    s.automationPulls.update(two!.id, { runId: r.id });
    expect(s.automationPulls.ofRun(r.id)!.id).toBe(two!.id);
    expect(s.automationPulls.ofRun(99)).toBeUndefined();
    s.automationPulls.remove(a, [one!.id]);
    expect(s.automationPulls.list(a).map((p) => p.id)).toEqual([three!.id, two!.id]);
    s.automationPulls.remove(a, []);
    expect(s.automationPulls.list(a)).toHaveLength(2);
    s.automationPulls.remove(a);
    expect(s.automationPulls.list(a)).toEqual([]);
    expect(s.automationPulls.list(b)).toHaveLength(1);
  });
  it('an automation and a run keep what they know about pull requests, and nothing by default', () => {
    const a = automation({ pullsSince: AT, pullsRepo: 'acme/shop', pullsSyncedAt: AT });
    expect(s.automations.get(a.id)).toMatchObject({ pullsSince: AT, pullsRepo: 'acme/shop', pullsSyncedAt: AT });
    expect(automation()).toMatchObject({ pullsSince: null, pullsRepo: null, pullsSyncedAt: null });
    expect(run(a.id).pullJson).toBeNull();
    expect(run(a.id, { pullJson: '{}' }).pullJson).toBe('{}');
  });
});

describe('a run that reviews a pull request', () => {
  it('runPull reads it, with no version until the first copy', () => {
    const of = (x: object | null) => runPull({ pullJson: x && JSON.stringify(x) });
    expect(of(null)).toBeNull();
    expect(of({ repo: 'acme/shop', number: 7, title: 'T' })).toEqual({ repo: 'acme/shop', number: 7, title: 'T', sha: null });
    expect(of({ repo: 'acme/shop', number: 7, title: 'T', sha: 'abc' })!.sha).toBe('abc');
  });
  it('isReview looks at the task\'s run', () => {
    const { id } = automation();
    expect(isReview(s, task(run(id, { pullJson: '{"repo":"a/b","number":1,"title":"t"}' }).id))).toBe(true);
    expect(isReview(s, task(run(id).id))).toBe(false);
    expect(isReview(s, task(null))).toBe(false);
  });
  it('isn\'t work in the project\'s folder, so files that appear meanwhile aren\'t its own', () => {
    const { id } = automation();
    task(run(id, { pullJson: '{"repo":"a/b","number":1,"title":"t"}' }).id);
    expect(s.automationRuns.workedSince(1, AT)).toBe(false);
    task(run(id).id);
    expect(s.automationRuns.workedSince(1, AT)).toBe(true);
  });
});

it('013 upgrades a 0.4.0 database and keeps its automations, files, runs and history', async () => {
  const { default: Database } = await import('better-sqlite3');
  const dir = mkdtempSync(join(tmpdir(), 'ao-db-'));
  try {
    const file = join(dir, 'o.db');
    const folder = new URL('../../migrations/', import.meta.url);
    const v12 = new Database(file);
    for (const m of readdirSync(folder).filter((f) => f.endsWith('.sql') && f < '013').sort()) v12.exec(readFileSync(new URL(m, folder), 'utf8'));
    v12.pragma('user_version = 12');
    v12.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','claude-opus-5-6','p','h',0,'t')");
    v12.exec("INSERT INTO projects (name, folder_path, created_at) VALUES ('p','/p','t')");
    const start = v12.prepare("INSERT INTO automations (name, enabled, start_json, next_run_at, created_at, updated_at, files_path, follow_ons) VALUES (?, 1, ?, ?, 't', 't', ?, ?)");
    start.run('Daily', '{"kind":"daily","time":"09:00"}', AT, null, 0);
    start.run('Files', '{"kind":"files","folder":"Inbox","internet":false}', null, '/p/Inbox', 2);
    v12.exec("INSERT INTO automation_files (automation_id, name, size, modified_ms, first_seen_at, handled) VALUES (2,'a.pdf',3,4,'t',0)");
    const ran = v12.prepare('INSERT INTO automation_runs (automation_id, trigger, due_at, created_at, files_json, internet) VALUES (?, ?, ?, ?, ?, ?)');
    ran.run(1, 'schedule', AT, AT, null, 1);
    ran.run(2, 'files', AT, AT, '{"folder":"Inbox","names":["b.pdf"]}', 0);
    v12.exec("INSERT INTO tasks (project_id, agent_id, instructions, status, budget_usd, created_at, automation_run_id) VALUES (1,1,'i','interrupted',0,'t',1)");
    v12.close();
    const up = openStore(file);
    expect(up.automations.list()).toMatchObject([
      { name: 'Daily', enabled: true, startJson: '{"kind":"daily","time":"09:00"}', nextRunAt: AT, filesPath: null, pullsSince: null, pullsRepo: null, pullsSyncedAt: null },
      { name: 'Files', enabled: true, filesPath: '/p/Inbox', followOns: 2, pullsSince: null },
    ]);
    expect(up.automationFiles.list(2)).toMatchObject([{ name: 'a.pdf', size: 3, modifiedMs: 4, handled: false }]);
    expect(up.automationRuns.list(1, { limit: 5 })).toMatchObject([{ trigger: 'schedule', internet: true, filesJson: null, pullJson: null }]);
    expect(up.automationRuns.list(2, { limit: 5 })).toMatchObject([{ trigger: 'files', internet: false, filesJson: '{"folder":"Inbox","names":["b.pdf"]}', pullJson: null }]);
    expect(up.automationRuns.latestTask(1)).toMatchObject({ status: 'interrupted', instructions: 'i' });
    expect([1, 2].flatMap((id) => up.automationPulls.list(id))).toEqual([]);
    up.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
