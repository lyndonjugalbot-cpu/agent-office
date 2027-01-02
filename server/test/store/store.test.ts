import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError } from '../../src/errors.js';
import { openStore } from '../../src/store/store.js';
import type { AgentRow, ProjectRow, TaskInsert } from '../../src/store/types.js';
import type { Store } from '../../src/store/types.js';

const agent = (o: Partial<Omit<AgentRow, 'id'>> = {}): Omit<AgentRow, 'id'> => ({
  rosterSlug: 'eng-fe', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', model: 'sonnet',
  personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: '2026-11-30T00:00:00.000Z', firedAt: null,
  personaSnapshot: 'persona', ...o,
}) as Omit<AgentRow, 'id'>;
const project = (o: Partial<Omit<ProjectRow, 'id'>> = {}): Omit<ProjectRow, 'id'> => ({
  name: 'P', folderPath: '/p', brief: '', createdAt: '2026-11-30T00:00:00.000Z', ...o,
});
const task = (o: Partial<TaskInsert> = {}): TaskInsert => ({
  projectId: 1, agentId: 1, instructions: 'do', status: 'queued', budgetUsd: 1, costUsd: 0, sessionId: null,
  error: null, createdAt: '2026-11-30T00:00:00.000Z', startedAt: null, finishedAt: null, nextPrompt: null, ...o,
});
const approval = (o: Record<string, unknown> = {}) => ({
  taskId: 1, toolName: 'Bash', input: { command: 'ls' }, summary: 's', rule: 1, status: 'pending' as const,
  note: null, createdAt: '2026-11-30T00:00:00.000Z', resolvedAt: null, ...o,
});

let s: Store;
beforeEach(() => {
  s = openStore(':memory:');
  s.agents.insert(agent());
  s.projects.insert(project());
  s.tasks.insert(task());
  s.tasks.insert(task({ instructions: 'two' }));
});
afterEach(() => s.close());

describe('migrations', () => {
  it('create six tables once', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-db-')), 'o.db');
    openStore(file).close();
    openStore(file).close();
    const { default: Database } = await import('better-sqlite3');
    const db = new Database(file);
    const names = (db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").all() as { name: string }[]).map((r) => r.name);
    expect(names).toEqual(['approvals', 'automation_files', 'automation_pulls', 'automation_runs', 'automation_steps', 'automations', 'departments', 'hired_agents', 'jobs', 'projects', 'settings', 'task_events', 'tasks']);
    expect(db.pragma('user_version', { simple: true })).toBe(13);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    db.close();
  });
  it('I1: 002 adds tasks.session_cost_usd to a version 1 database, existing rows default to 0', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-db-')), 'o.db');
    const { default: Database } = await import('better-sqlite3');
    const { readFileSync } = await import('node:fs');
    const v1 = new Database(file);
    v1.exec(readFileSync(new URL('../../migrations/001_init.sql', import.meta.url), 'utf8'));
    v1.pragma('user_version = 1');
    v1.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','m','p','h',0,'t')");
    v1.exec("INSERT INTO projects (name, folder_path, created_at) VALUES ('p','/p','t')");
    v1.exec("INSERT INTO tasks (project_id, agent_id, instructions, status, budget_usd, created_at) VALUES (1,1,'i','done',1,'t')");
    v1.close();
    const up = openStore(file);
    expect(up.tasks.get(1)!.sessionCostUsd).toBe(0);
    up.close();
  });
  it('003 makes every existing agent a Claude agent', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-db-')), 'o.db');
    const { default: Database } = await import('better-sqlite3');
    const { readFileSync } = await import('node:fs');
    const v2 = new Database(file);
    for (const m of ['001_init.sql', '002_session_cost.sql']) v2.exec(readFileSync(new URL(`../../migrations/${m}`, import.meta.url), 'utf8'));
    v2.pragma('user_version = 2');
    v2.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','claude-opus-5-5','p','h',0,'t')");
    v2.close();
    const up = openStore(file);
    expect(up.agents.get(1)!.provider).toBe('claude');
    up.close();
  });
  it('004 adds tasks.session_provider; older tasks read as null (their sessions are Claude\'s)', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-db-')), 'o.db');
    const { default: Database } = await import('better-sqlite3');
    const { readFileSync } = await import('node:fs');
    const v3 = new Database(file);
    for (const m of ['001_init.sql', '002_session_cost.sql', '003_agent_provider.sql']) v3.exec(readFileSync(new URL(`../../migrations/${m}`, import.meta.url), 'utf8'));
    v3.pragma('user_version = 3');
    v3.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','claude-opus-5-5','p','h',0,'t')");
    v3.exec("INSERT INTO projects (name, folder_path, created_at) VALUES ('p','/p','t')");
    v3.exec("INSERT INTO tasks (project_id, agent_id, instructions, status, budget_usd, session_id, created_at) VALUES (1,1,'i','done',1,'s1','t')");
    v3.close();
    const up = openStore(file);
    expect(up.tasks.get(1)!.sessionProvider).toBeNull();
    expect(up.tasks.update(1, { sessionProvider: 'chatgpt' }).sessionProvider).toBe('chatgpt');
    up.close();
  });
  it('009 renames budget_reached to limit_reached and drops the default budget setting', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-db-')), 'o.db');
    const { default: Database } = await import('better-sqlite3');
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = new URL('../../migrations/', import.meta.url);
    const v8 = new Database(file);
    for (const m of readdirSync(dir).filter((f) => f.endsWith('.sql') && f < '009').sort()) v8.exec(readFileSync(new URL(m, dir), 'utf8'));
    v8.pragma('user_version = 8');
    v8.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','claude-opus-5-5','p','h',0,'t')");
    v8.exec("INSERT INTO projects (name, folder_path, created_at) VALUES ('p','/p','t')");
    v8.exec("INSERT INTO tasks (project_id, agent_id, instructions, status, budget_usd, created_at) VALUES (1,1,'i','budget_reached',1,'t'), (1,1,'i','done',1,'t')");
    v8.exec("INSERT INTO settings (key, value) VALUES ('defaultBudgetUsd','5'), ('concurrency','2')");
    v8.close();
    const up = openStore(file);
    expect(up.tasks.list({}).map((t) => t.status)).toEqual(['limit_reached', 'done']);
    expect(up.settings.get('defaultBudgetUsd')).toBeNull();
    expect(up.settings.get('concurrency')).toBe('2');
    up.close();
    const db = new Database(file);
    expect(db.pragma('user_version', { simple: true })).toBe(13);
    db.close();
  });
  it('009 run a second time changes nothing', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-db-')), 'o.db');
    const up = openStore(file);
    up.agents.insert(agent());
    up.projects.insert(project());
    for (const status of ['limit_reached', 'done', 'failed'] as const) up.tasks.insert(task({ status }));
    up.settings.set('concurrency', '2');
    up.close();
    const { default: Database } = await import('better-sqlite3');
    const { readFileSync } = await import('node:fs');
    const db = new Database(file);
    const all = () => ({ tasks: db.prepare('SELECT * FROM tasks').all(), settings: db.prepare('SELECT * FROM settings').all() });
    const before = all();
    db.exec(readFileSync(new URL('../../migrations/009_no_budgets.sql', import.meta.url), 'utf8'));
    expect(all()).toEqual(before);
    db.close();
  });
  it('010 adds tasks.steps_used; a task starts with none used', () => {
    s.tasks.insert(task());
    expect(s.tasks.get(1)!.stepsUsed).toBe(0);
    expect(s.tasks.update(1, { stepsUsed: 7 }).stepsUsed).toBe(7);
  });
  it('011 moves Claude agents on Opus 5.5 to Opus 5.6, and nobody else', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ao-db-')), 'o.db');
    const { default: Database } = await import('better-sqlite3');
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = new URL('../../migrations/', import.meta.url);
    const v10 = new Database(file);
    for (const m of readdirSync(dir).filter((f) => f.endsWith('.sql') && f < '011').sort()) v10.exec(readFileSync(new URL(m, dir), 'utf8'));
    v10.pragma('user_version = 10');
    const add = v10.prepare("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, provider, model, persona_snapshot, persona_hash, desk_index, hired_at, fired_at) VALUES ('a','d','n','e','c',?,?,'p','h',0,'t',?)");
    for (const [provider, model, fired] of [
      ['claude', 'claude-opus-5-5', null], ['claude', 'claude-opus-5-5', 't'], ['claude', 'claude-sonnet-5-5', null], ['claude', 'claude-haiku-5-5', null], ['chatgpt', 'default', null],
    ]) add.run(provider, model, fired);
    v10.close();
    const up = openStore(file);
    const models = () => [1, 2, 3, 4, 5].map((id) => up.agents.get(id)!.model);
    expect(models()).toEqual(['claude-opus-5-6', 'claude-opus-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'default']);
    up.agents.update(1, { model: 'claude-opus-5-5' });
    up.close();
    const again = openStore(file); // the owner's switch back to Opus 5.5 is kept from then on
    expect(again.agents.get(1)!.model).toBe('claude-opus-5-5');
    again.close();
  });
  it('005 adds tasks.run_provider; older tasks run on their agent\'s provider (null)', () => {
    s.tasks.insert(task());
    expect(s.tasks.get(1)!.runProvider).toBeNull();
    expect(s.tasks.update(1, { runProvider: 'chatgpt' }).runProvider).toBe('chatgpt');
  });
  it('enforces foreign keys', () => {
    expect(() => s.tasks.insert(task({ projectId: 99 }))).toThrow();
  });
});

describe('M10: friendly not-found messages', () => {
  it('name the thing, not the table or id', () => {
    expect(() => s.agents.update(99, { nickname: 'x' })).toThrow(new NotFoundError('Agent not found'));
    expect(() => s.projects.update(99, { name: 'x' })).toThrow(new NotFoundError('Project not found'));
    expect(() => s.tasks.update(99, { status: 'working' })).toThrow(new NotFoundError('Task not found'));
    expect(() => s.approvals.resolve(99, 'approved', null, 'x')).toThrow(new NotFoundError('Approval not found'));
  });
});

describe('settings', () => {
  it('get/set/overwrite', () => {
    expect(s.settings.get('a')).toBeNull();
    s.settings.set('a', '1');
    s.settings.set('a', '2');
    expect(s.settings.get('a')).toBe('2');
  });
});

describe('agents', () => {
  it('insert/get/update/list', () => {
    const a = s.agents.insert(agent({ nickname: 'Bob', deskIndex: 1 }));
    expect(a.id).toBe(2);
    expect(s.agents.get(2)).toEqual(a);
    expect(s.agents.get(99)).toBeUndefined();
    const u = s.agents.update(2, { nickname: 'Rob', firedAt: '2026-12-01T00:00:00.000Z' });
    expect(u.nickname).toBe('Rob');
    expect(u.personaSnapshot).toBe('persona');
    expect(s.agents.list().map((x) => x.id)).toEqual([1]);
    expect(s.agents.list({ includeFired: true }).map((x) => x.id)).toEqual([1, 2]);
  });
  it('update missing throws NotFoundError', () => {
    expect(() => s.agents.update(99, { nickname: 'x' })).toThrow(NotFoundError);
  });
});

describe('projects', () => {
  it('insert/get/update/list', () => {
    const p = s.projects.update(1, { name: 'Q' });
    expect(p.name).toBe('Q');
    expect(s.projects.list()).toHaveLength(1);
    expect(s.projects.get(5)).toBeUndefined();
    expect(() => s.projects.update(5, { name: 'x' })).toThrow(NotFoundError);
  });
});

describe('tasks', () => {
  it('update and get with nextPrompt', () => {
    const t = s.tasks.update(1, { status: 'working', nextPrompt: 'hi', costUsd: 0.25 });
    expect(t).toMatchObject({ status: 'working', nextPrompt: 'hi', costUsd: 0.25 });
    expect(() => s.tasks.update(99, { status: 'working' })).toThrow(NotFoundError);
  });
  it('list filters by statuses', () => {
    s.tasks.update(2, { status: 'working' });
    const r = s.tasks.list({ statuses: ['queued'] });
    expect(r.length).toBe(1);
    expect(r.every((t) => t.status === 'queued')).toBe(true);
  });
  it('list filters by project/agent, ascending, limit', () => {
    expect(s.tasks.list().map((t) => t.id)).toEqual([1, 2]);
    expect(s.tasks.list({ projectId: 1, agentId: 1, limit: 1 })).toHaveLength(1);
    expect(s.tasks.list({ projectId: 2 })).toEqual([]);
  });
  it('I1: sessionCostUsd defaults to 0 and can be updated', () => {
    expect(s.tasks.get(1)!.sessionCostUsd).toBe(0);
    expect(s.tasks.update(1, { sessionCostUsd: 1.25 }).sessionCostUsd).toBe(1.25);
    expect(s.tasks.insert(task({ sessionCostUsd: 0.5 })).sessionCostUsd).toBe(0.5);
  });
  it('list limit takes the newest tasks, ascending', () => {
    s.tasks.insert(task());
    s.tasks.insert(task());
    expect(s.tasks.list({ limit: 2 }).map((x) => x.id)).toEqual([3, 4]);
    expect(s.tasks.list({ limit: 10 }).map((x) => x.id)).toEqual([1, 2, 3, 4]);
  });
});

describe('events', () => {
  it('seq is per task', () => {
    const a = s.events.append(1, 'said', 'x');
    s.events.append(1, 'said', 'y');
    const b = s.events.append(2, 'said', 'z');
    expect([a.seq, s.events.list(1)[1]!.seq, b.seq]).toEqual([1, 2, 1]);
  });
  it('round-trips detail and handles undefined', () => {
    const e = s.events.append(1, 'action', 'a', { n: [1] });
    expect(s.events.list(1)[0]!.detail).toEqual({ n: [1] });
    expect(e.detail).toEqual({ n: [1] });
    expect(s.events.append(1, 'said', 'b').detail).toBeNull();
  });
  it('list limit takes newest, ascending; beforeSeq pages back', () => {
    for (let i = 0; i < 5; i++) s.events.append(1, 'said', String(i));
    expect(s.events.list(1, { limit: 2 }).map((e) => e.seq)).toEqual([4, 5]);
    expect(s.events.list(1, { beforeSeq: 4, limit: 2 }).map((e) => e.seq)).toEqual([2, 3]);
    expect(s.events.list(1, { beforeSeq: 3 }).map((e) => e.seq)).toEqual([1, 2]);
  });
  it('sums finished cost since a time', () => {
    s.events.append(1, 'finished', '', { costUsd: 0.1 }, '2026-11-30T01:00:00.000Z');
    s.events.append(1, 'finished', '', { costUsd: 0.05 }, '2026-11-29T23:00:00.000Z');
    s.events.append(1, 'said', '', { costUsd: 9 }, '2026-11-30T02:00:00.000Z');
    s.events.append(2, 'finished', '', undefined, '2026-11-30T03:00:00.000Z');
    expect(s.events.sumFinishedCostSince('2026-11-30T00:00:00.000Z')).toBeCloseTo(0.1);
    expect(s.events.sumFinishedCostSince('2030-01-01T00:00:00.000Z')).toBe(0);
  });
});

describe('approvals', () => {
  it('insert/get/list round-trip input', () => {
    const a = s.approvals.insert(approval());
    expect(a.input).toEqual({ command: 'ls' });
    expect(s.approvals.get(a.id)).toEqual(a);
    expect(s.approvals.get(99)).toBeUndefined();
    expect(s.approvals.list({ taskId: 2 })).toEqual([]);
  });
  it('resolve and NotFound', () => {
    const a = s.approvals.insert(approval());
    const r = s.approvals.resolve(a.id, 'denied', 'no', '2026-11-30T05:00:00.000Z');
    expect(r).toMatchObject({ status: 'denied', note: 'no', resolvedAt: '2026-11-30T05:00:00.000Z' });
    expect(() => s.approvals.resolve(99, 'approved', null, 'x')).toThrow(NotFoundError);
  });
  it('resolve only changes a pending row (ConflictError otherwise)', () => {
    const a = s.approvals.insert(approval());
    s.approvals.resolve(a.id, 'approved', null, '2026-11-30T05:00:00.000Z');
    expect(() => s.approvals.resolve(a.id, 'denied', 'late', '2026-11-30T06:00:00.000Z')).toThrow(ConflictError);
    expect(s.approvals.get(a.id)).toMatchObject({ status: 'approved', note: null, resolvedAt: '2026-11-30T05:00:00.000Z' });
  });
  it('insert goes through the generic mapper and round-trips nested input', () => {
    const a = s.approvals.insert(approval({ input: { command: 'ls', nested: { n: [1, 2] } } }));
    expect(s.approvals.get(a.id)!.input).toEqual({ command: 'ls', nested: { n: [1, 2] } });
  });
  it('cancelPending only touches pending', () => {
    s.approvals.insert(approval());
    s.approvals.insert(approval({ status: 'approved' }));
    const now = '2026-11-30T05:00:00.000Z';
    expect(s.approvals.cancelPending(now).map((a) => a.status)).toEqual(['cancelled']);
    expect(s.approvals.list({ status: 'approved' })).toHaveLength(1);
    expect(s.approvals.list({ status: 'cancelled' })[0]!.resolvedAt).toBe(now);
  });
  it('cancelPending scoped to a task', () => {
    s.approvals.insert(approval({ taskId: 1 }));
    s.approvals.insert(approval({ taskId: 2 }));
    expect(s.approvals.cancelPending('t', 2)).toHaveLength(1);
    expect(s.approvals.list({ status: 'pending' }).map((a) => a.taskId)).toEqual([1]);
  });
});

describe('departments', () => {
  it('insert/get/update/list/remove round-trip', () => {
    const d = s.departments.insert({
      slug: 'growth-lab', label: 'Growth Lab', color: '#c65d7b', template: 'marketing', sortOrder: 0, createdAt: '2026-12-15T00:00:00.000Z',
    });
    expect(s.departments.get('growth-lab')).toEqual(d);
    expect(s.departments.list()).toEqual([d]);
    const updated = s.departments.update('growth-lab', { label: 'Growth Studio', template: 'design' });
    expect(updated).toMatchObject({ slug: 'growth-lab', label: 'Growth Studio', template: 'design' });
    s.departments.remove('growth-lab');
    expect(s.departments.get('growth-lab')).toBeUndefined();
    expect(() => s.departments.update('missing', { label: 'x' })).toThrow(NotFoundError);
  });
});
