import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TaskStatus } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError } from '../../src/errors.js';
import { openStore } from '../../src/store/store.js';
import type { AutomationFileRow, AutomationRow, AutomationRunRow, Store, TaskInsert } from '../../src/store/types.js';

const AT = '2026-12-29T09:00:00.000Z';
const automation = (o: Partial<AutomationRow> = {}): Omit<AutomationRow, 'id'> => ({
  name: 'Daily report', enabled: true, startJson: '{"kind":"daily","time":"09:00"}', nextRunAt: AT, offReason: null,
  createdAt: AT, updatedAt: AT, deletedAt: null, filesPath: null, followOns: 0, pullsSince: null, pullsRepo: null, pullsSyncedAt: null, ...o,
});
const run = (automationId: number, o: Partial<AutomationRunRow> = {}): Omit<AutomationRunRow, 'id'> => ({
  automationId, trigger: 'schedule', dueAt: AT, createdAt: AT, skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false,
  filesJson: null, internet: true, pullJson: null, ...o,
});
const task = (o: Partial<TaskInsert> = {}): TaskInsert => ({
  projectId: 1, agentId: 1, instructions: 'do', status: 'done', budgetUsd: 1, costUsd: 0, sessionId: null,
  error: null, createdAt: AT, startedAt: null, finishedAt: null, nextPrompt: null, ...o,
});

let s: Store;
beforeEach(() => {
  s = openStore(':memory:');
  for (const nickname of ['Ada', 'Ben']) {
    s.agents.insert({
      rosterSlug: 'eng-fe', division: 'engineering', nickname, emoji: 'x', color: '#fff', provider: 'claude', model: 'claude-opus-5-5',
      personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: AT, firedAt: null, personaSnapshot: 'persona',
    });
  }
  s.projects.insert({ name: 'P', folderPath: '/p', brief: '', createdAt: AT });
});
afterEach(() => s.close());

describe('automations', () => {
  it('keeps what was written, booleans included', () => {
    const a = s.automations.insert(automation());
    expect(a).toEqual({ id: a.id, ...automation() });
    expect(s.automations.update(a.id, { enabled: false, nextRunAt: null, offReason: 'agent_fired' }))
      .toEqual({ id: a.id, ...automation({ enabled: false, nextRunAt: null, offReason: 'agent_fired' }) });
    expect(() => s.automations.update(99, { name: 'x' })).toThrow(NotFoundError);
  });
  it('lists only those not deleted, oldest first; get still finds a deleted one', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((name) => s.automations.insert(automation({ name })));
    s.automations.update(b!.id, { deletedAt: AT });
    expect(s.automations.list().map((x) => x.name)).toEqual(['a', 'c']);
    expect(s.automations.get(b!.id)!.deletedAt).toBe(AT);
    expect(s.automations.get(99)).toBeUndefined();
    expect([a, c].every((x) => x!.id > 0)).toBe(true);
  });
  it('setSteps replaces the steps of that automation only', () => {
    const [a, b] = [s.automations.insert(automation()), s.automations.insert(automation())];
    s.automations.setSteps(b.id, [{ agentId: 1, projectId: 1, instructions: 'b' }]);
    s.automations.setSteps(a.id, [{ agentId: 1, projectId: 1, instructions: 'old' }]);
    s.automations.setSteps(a.id, [{ agentId: 2, projectId: 1, instructions: 'new' }]);
    // The unused budget column is written as 0 (no-budgets spec §7).
    expect(s.automations.steps(a.id)).toMatchObject([{ automationId: a.id, position: 0, agentId: 2, projectId: 1, instructions: 'new', budgetUsd: 0 }]);
    expect(s.automations.steps(b.id)).toMatchObject([{ instructions: 'b' }]);
  });
  it("keeps each step's check, and a step saved without one is never checked", () => {
    const a = s.automations.insert(automation());
    s.automations.setSteps(a.id, [
      { agentId: 1, projectId: 1, instructions: 'one', checkAfter: true },
      { agentId: 2, projectId: 1, instructions: 'two' },
    ]);
    expect(s.automations.steps(a.id).map((x) => x.checkAfter)).toEqual([true, false]);
  });
});

describe('automation runs', () => {
  it('keeps what was written, and pages newest first', () => {
    const a = s.automations.insert(automation());
    const other = s.automations.insert(automation());
    const ids = [1, 2, 3].map(() => s.automationRuns.insert(run(a.id)).id);
    s.automationRuns.insert(run(other.id));
    expect(s.automationRuns.get(ids[0]!)).toEqual({ id: ids[0], ...run(a.id) });
    expect(s.automationRuns.update(ids[0]!, { resumed: true, unattended: false, asksClosed: true, skipReason: 'folder_missing', skipCount: 2 }))
      .toEqual({ id: ids[0], ...run(a.id, { resumed: true, unattended: false, asksClosed: true, skipReason: 'folder_missing', skipCount: 2 }) });
    expect(s.automationRuns.latest(a.id)!.id).toBe(ids[2]);
    expect(s.automationRuns.list(a.id, { limit: 2 }).map((r) => r.id)).toEqual([ids[2], ids[1]]);
    expect(s.automationRuns.list(a.id, { limit: 2, beforeId: ids[1]! }).map((r) => r.id)).toEqual([ids[0]]);
  });
  it('latestTask ignores skipped runs and other automations', () => {
    const [a, b] = [s.automations.insert(automation()), s.automations.insert(automation())];
    expect(s.automationRuns.latest(a.id)).toBeUndefined();
    expect(s.automationRuns.latestTask(a.id)).toBeUndefined();
    const t = s.tasks.insert(task({ automationRunId: s.automationRuns.insert(run(a.id)).id }));
    s.automationRuns.insert(run(a.id, { skipReason: 'still_running', skipCount: 1 }));
    s.tasks.insert(task({ automationRunId: s.automationRuns.insert(run(b.id)).id }));
    expect(s.automationRuns.latestTask(a.id)!.id).toBe(t.id);
  });
  it('prunes old ended runs with everything they own, and nothing else', () => {
    const a = s.automations.insert(automation());
    const other = s.automations.insert(automation());
    const otherRun = s.automationRuns.insert(run(other.id)).id;
    const ownerTask = s.tasks.insert(task()).id;
    s.events.append(ownerTask, 'said', 'mine');
    const made = (['done', 'working', 'done', 'done'] as TaskStatus[]).map((status) => {
      const runId = s.automationRuns.insert(run(a.id)).id;
      const taskId = s.tasks.insert(task({ status, automationRunId: runId })).id;
      s.events.append(taskId, 'said', 'hello');
      s.approvals.insert({ taskId, toolName: 'Bash', input: {}, summary: 's', rule: 1, status: 'denied', note: null, createdAt: AT, resolvedAt: AT });
      return { runId, taskId };
    });
    const [one, two, three, four] = made as [typeof made[0], typeof made[0], typeof made[0], typeof made[0]];
    expect(s.automationRuns.prune(a.id, 2)).toBe(1);
    expect(s.automationRuns.list(a.id, { limit: 10 }).map((r) => r.id)).toEqual([four.runId, three.runId, two.runId]); // two is working
    expect(s.tasks.get(one.taskId)).toBeUndefined();
    expect(s.events.list(one.taskId)).toEqual([]);
    expect(s.approvals.list({ taskId: one.taskId })).toEqual([]);
    for (const t of [two, three, four]) {
      expect(s.events.list(t.taskId)).toHaveLength(1);
      expect(s.approvals.list({ taskId: t.taskId })).toHaveLength(1);
    }
    expect(s.tasks.get(ownerTask)).toBeDefined();
    expect(s.events.list(ownerTask)).toHaveLength(1);
    expect(s.automationRuns.get(otherRun)).toBeDefined();
    expect(s.automationRuns.prune(a.id, 2)).toBe(0);
  });
  it('prunes a skipped run, which has no task', () => {
    const a = s.automations.insert(automation());
    s.automationRuns.insert(run(a.id, { skipReason: 'folder_missing', skipCount: 1 }));
    const kept = s.automationRuns.insert(run(a.id)).id;
    expect(s.automationRuns.prune(a.id, 1)).toBe(1);
    expect(s.automationRuns.list(a.id, { limit: 10 }).map((r) => r.id)).toEqual([kept]);
  });
});

describe('tasks, events and transactions', () => {
  it('tells the owner\'s own tasks from run tasks', () => {
    const a = s.automations.insert(automation());
    const runId = s.automationRuns.insert(run(a.id)).id;
    const mine = s.tasks.insert(task());
    const auto = s.tasks.insert(task({ automationRunId: runId }));
    expect(mine.automationRunId).toBeNull();
    expect(auto.automationRunId).toBe(runId);
    expect(s.tasks.list({ automated: false }).map((t) => t.id)).toEqual([mine.id]);
    expect(s.tasks.list({ automated: true }).map((t) => t.id)).toEqual([auto.id]);
    expect(s.tasks.list({ automationRunId: runId }).map((t) => t.id)).toEqual([auto.id]);
    expect(s.tasks.list()).toHaveLength(2);
  });
  it('lastSaid is the agent\'s last message, or null', () => {
    const t = s.tasks.insert(task()).id;
    s.events.append(t, 'action', 'Read a file');
    expect(s.events.lastSaid(t)).toBeNull();
    s.events.append(t, 'said', 'first');
    s.events.append(t, 'said', 'last');
    s.events.append(t, 'finished', 'Done');
    expect(s.events.lastSaid(t)).toBe('last');
  });
  it('a transaction undoes everything when it throws', () => {
    expect(() => s.transaction(() => {
      s.automations.insert(automation());
      throw new Error('stop');
    })).toThrow('stop');
    expect(s.automations.list()).toEqual([]);
    expect(s.transaction(() => s.automations.insert(automation()).name)).toBe('Daily report');
  });
});

it('007 upgrades a version 6 database and keeps its tasks as the owner\'s own', async () => {
  const { default: Database } = await import('better-sqlite3');
  const dir = mkdtempSync(join(tmpdir(), 'ao-db-'));
  try {
    const file = join(dir, 'o.db');
    const folder = new URL('../../migrations/', import.meta.url);
    const v6 = new Database(file);
    for (const m of readdirSync(folder).filter((f) => f.endsWith('.sql')).sort().slice(0, 6)) v6.exec(readFileSync(new URL(m, folder), 'utf8'));
    v6.pragma('user_version = 6');
    v6.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','claude-opus-5-5','p','h',0,'t')");
    v6.exec("INSERT INTO projects (name, folder_path, created_at) VALUES ('p','/p','t')");
    v6.exec("INSERT INTO tasks (project_id, agent_id, instructions, status, budget_usd, created_at) VALUES (1,1,'i','done',1,'t')");
    v6.close();
    const up = openStore(file);
    expect(up.tasks.get(1)).toMatchObject({ instructions: 'i', automationRunId: null });
    expect(up.automations.list()).toEqual([]);
    up.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('automation files', () => {
  const file = (name: string, o: Partial<AutomationFileRow> = {}) =>
    ({ name, size: 10, modifiedMs: 1_000, firstSeenAt: AT, handled: false, runId: null, duringRun: false, ...o });
  const LATER = '2026-12-29T09:01:00.000Z';

  it('keeps one record for each automation and name, oldest first', () => {
    const [a, b] = [s.automations.insert(automation()).id, s.automations.insert(automation()).id];
    s.automationFiles.put(a, file('b.pdf', { firstSeenAt: LATER }));
    s.automationFiles.put(a, file('z.pdf'));
    s.automationFiles.put(a, file('a.pdf'));
    s.automationFiles.put(b, file('a.pdf', { size: 99 }));
    s.automationFiles.put(a, file('a.pdf', { size: 20, modifiedMs: 2_000, handled: true, runId: 7, duringRun: true }));
    const rows = s.automationFiles.list(a);
    expect(rows.map((f) => f.name)).toEqual(['a.pdf', 'z.pdf', 'b.pdf']);
    expect(rows[0]).toEqual({ id: rows[0]!.id, automationId: a, ...file('a.pdf', { size: 20, modifiedMs: 2_000, handled: true, runId: 7, duringRun: true }) });
    s.automationFiles.remove(a, ['a.pdf', 'never there']);
    expect(s.automationFiles.list(a).map((f) => f.name)).toEqual(['z.pdf', 'b.pdf']);
    s.automationFiles.remove(a);
    expect(s.automationFiles.list(a)).toEqual([]);
    expect(s.automationFiles.list(b)).toMatchObject([{ name: 'a.pdf', size: 99 }]);
  });
  it('a file automation and its run keep what they were given', () => {
    const a = s.automations.insert(automation({ nextRunAt: null, filesPath: '/p/Inbox', followOns: 2 }));
    expect(s.automations.get(a.id)).toMatchObject({ filesPath: '/p/Inbox', followOns: 2 });
    const r = s.automationRuns.insert(run(a.id, { trigger: 'files', filesJson: '{"folder":"Inbox","names":["a.pdf"]}', internet: false }));
    expect(s.automationRuns.get(r.id)).toMatchObject({ trigger: 'files', filesJson: '{"folder":"Inbox","names":["a.pdf"]}', internet: false });
  });
  it('without them, the database fills in a run that may go online and an automation that watches nothing', () => {
    const { filesPath: _p, followOns: _f, ...a } = automation();
    const id = s.automations.insert(a).id;
    expect(s.automations.get(id)).toMatchObject({ filesPath: null, followOns: 0 });
    const { filesJson: _j, internet: _i, ...r } = run(id);
    expect(s.automationRuns.insert(r)).toMatchObject({ filesJson: null, internet: true });
  });
  it('workedSince: a run of any automation in the project was going at some point since then', () => {
    const other = s.projects.insert({ name: 'Q', folderPath: '/q', brief: '', createdAt: AT }).id;
    const runId = s.automationRuns.insert(run(s.automations.insert(automation()).id)).id;
    const worked = (o: Partial<TaskInsert>) => {
      const t = s.tasks.insert(task({ automationRunId: runId, startedAt: AT, ...o }));
      const answer = s.automationRuns.workedSince(1, AT);
      s.tasks.update(t.id, { status: 'done', startedAt: AT, finishedAt: '2026-01-01T00:00:00.000Z' });
      return answer;
    };
    for (const status of ['working', 'waiting_for_you', 'waiting_for_plan', 'queued'] as const) expect(worked({ status }), status).toBe(true);
    expect(worked({ status: 'done', finishedAt: LATER })).toBe(true);
    expect(worked({ status: 'done', finishedAt: '2026-12-29T08:59:00.000Z' })).toBe(false);
    expect(worked({ status: 'queued', startedAt: null })).toBe(false);
    expect(worked({ status: 'working', projectId: other })).toBe(false);
    expect(worked({ status: 'working', automationRunId: null })).toBe(false);
  });
});

it('012 upgrades a 0.3.2 database and keeps its schedules, runs and history', async () => {
  const { default: Database } = await import('better-sqlite3');
  const dir = mkdtempSync(join(tmpdir(), 'ao-db-'));
  try {
    const file = join(dir, 'o.db');
    const folder = new URL('../../migrations/', import.meta.url);
    const v11 = new Database(file);
    for (const m of readdirSync(folder).filter((f) => f.endsWith('.sql') && f < '012').sort()) v11.exec(readFileSync(new URL(m, folder), 'utf8'));
    v11.pragma('user_version = 11');
    v11.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','claude-opus-5-6','p','h',0,'t')");
    v11.exec("INSERT INTO projects (name, folder_path, created_at) VALUES ('p','/p','t')");
    v11.prepare("INSERT INTO automations (name, enabled, schedule_json, next_run_at, created_at, updated_at) VALUES ('Daily', 1, ?, ?, 't', 't')").run('{"kind":"daily","time":"09:00"}', AT);
    v11.exec("INSERT INTO automation_steps (automation_id, position, agent_id, project_id, instructions, budget_usd) VALUES (1,0,1,1,'i',0)");
    v11.prepare("INSERT INTO automation_runs (automation_id, trigger, due_at, created_at) VALUES (1,'schedule',?,?)").run(AT, AT);
    v11.exec("INSERT INTO tasks (project_id, agent_id, instructions, status, budget_usd, created_at, automation_run_id) VALUES (1,1,'i','interrupted',0,'t',1)");
    v11.close();
    const up = openStore(file);
    expect(up.automations.get(1)).toMatchObject({
      name: 'Daily', enabled: true, startJson: '{"kind":"daily","time":"09:00"}', nextRunAt: AT, filesPath: null, followOns: 0,
    });
    expect(up.automations.steps(1)).toMatchObject([{ agentId: 1, projectId: 1, instructions: 'i' }]);
    expect(up.automationRuns.latest(1)).toMatchObject({ trigger: 'schedule', dueAt: AT, filesJson: null, internet: true });
    expect(up.automationRuns.latestTask(1)).toMatchObject({ status: 'interrupted', automationRunId: 1 });
    expect(up.automationFiles.list(1)).toEqual([]);
    up.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
