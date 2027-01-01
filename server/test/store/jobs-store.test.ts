import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError } from '../../src/errors.js';
import { openStore } from '../../src/store/store.js';
import type { JobRow, Store, TaskInsert } from '../../src/store/types.js';

const T0 = '2026-12-29T00:00:00.000Z';
const job = (o: Partial<Omit<JobRow, 'id'>> = {}): Omit<JobRow, 'id'> => ({
  projectId: 1, text: 'Build a contact page', automationRunId: null, phase: 'planning', planJson: null, planError: null,
  stepsJson: null, hold: null, autoReplied: false, createdAt: T0, approvedAt: null, endedAt: null, ...o,
});
const task = (o: Partial<TaskInsert> = {}): TaskInsert => ({
  projectId: 1, agentId: 1, instructions: 'do', status: 'queued', budgetUsd: 1, costUsd: 0, sessionId: null,
  error: null, createdAt: T0, startedAt: null, finishedAt: null, nextPrompt: null, ...o,
});

let s: Store;
beforeEach(() => {
  s = openStore(':memory:');
  s.agents.insert({
    rosterSlug: 'eng', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', provider: 'claude', model: 'm',
    personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T0, firedAt: null, personaSnapshot: 'p',
  });
  s.projects.insert({ name: 'P', folderPath: '/p', brief: '', createdAt: T0 });
  s.projects.insert({ name: 'Q', folderPath: '/q', brief: '', createdAt: T0 });
});
afterEach(() => s.close());

describe('jobs', () => {
  it('stores a job and reads it back with its flags as booleans', () => {
    const j = s.jobs.insert(job());
    expect(s.jobs.get(j.id)).toEqual({ id: j.id, ...job() });
    expect(s.jobs.update(j.id, { phase: 'question', autoReplied: true }).autoReplied).toBe(true);
  });

  it('says a missing job is not found', () => {
    expect(s.jobs.get(99)).toBeUndefined();
    expect(() => s.jobs.update(99, { phase: 'ended' })).toThrow(NotFoundError);
  });

  it('lists newest first, by project, phase, CEO jobs only, and before an id', () => {
    const a = s.jobs.insert(job());
    const b = s.jobs.insert(job({ projectId: 2, phase: 'approved' }));
    const auto = s.automations.insert({
      name: 'A', enabled: true, scheduleJson: '{}', nextRunAt: null, offReason: null, createdAt: T0, updatedAt: T0, deletedAt: null,
    });
    const run = s.automationRuns.insert({
      automationId: auto.id, trigger: 'manual', dueAt: T0, createdAt: T0, skipReason: null, skipCount: 0, resumed: false, unattended: true, asksClosed: false,
    });
    const c = s.jobs.insert(job({ phase: 'done', text: null, automationRunId: run.id }));
    expect(s.jobs.list().map((j) => j.id)).toEqual([c.id, b.id, a.id]);
    expect(s.jobs.list({ projectId: 1 }).map((j) => j.id)).toEqual([c.id, a.id]);
    expect(s.jobs.list({ phases: ['approved', 'done'] }).map((j) => j.id)).toEqual([c.id, b.id]);
    expect(s.jobs.list({ phases: [] })).toEqual([]);
    expect(s.jobs.list({ ceo: true }).map((j) => j.id)).toEqual([b.id, a.id]);
    expect(s.jobs.list({ automationRunId: run.id }).map((j) => j.id)).toEqual([c.id]);
    expect(s.jobs.list({ beforeId: c.id, limit: 1 }).map((j) => j.id)).toEqual([b.id]);
  });

  it('keeps a task\'s job, step and handover, and lists a job\'s tasks', () => {
    const j = s.jobs.insert(job());
    const planning = s.tasks.insert(task({ jobId: j.id }));
    const step = s.tasks.insert(task({ jobId: j.id, jobStep: 0, handover: 'The job: …' }));
    s.tasks.insert(task());
    expect(s.tasks.get(planning.id)).toMatchObject({ jobId: j.id, jobStep: null, handover: null });
    expect(s.tasks.get(step.id)).toMatchObject({ jobId: j.id, jobStep: 0, handover: 'The job: …' });
    expect(s.tasks.list({ jobId: j.id }).map((t) => t.id)).toEqual([planning.id, step.id]);
  });

});

it('008 upgrades a version 7 database and its tasks belong to no job', async () => {
  const { default: Database } = await import('better-sqlite3');
  const dir = mkdtempSync(join(tmpdir(), 'ao-db-'));
  try {
    const file = join(dir, 'o.db');
    const folder = new URL('../../migrations/', import.meta.url);
    const v7 = new Database(file);
    for (const m of readdirSync(folder).filter((f) => f.endsWith('.sql')).sort().slice(0, 7)) v7.exec(readFileSync(new URL(m, folder), 'utf8'));
    v7.pragma('user_version = 7');
    v7.exec("INSERT INTO hired_agents (roster_slug, division, nickname, emoji, color, model, persona_snapshot, persona_hash, desk_index, hired_at) VALUES ('a','d','n','e','c','claude-opus-5-5','p','h',0,'t')");
    v7.exec("INSERT INTO projects (name, folder_path, created_at) VALUES ('p','/p','t')");
    v7.exec("INSERT INTO tasks (project_id, agent_id, instructions, status, budget_usd, created_at) VALUES (1,1,'i','done',1,'t')");
    v7.close();
    const up = openStore(file);
    expect(up.tasks.get(1)).toMatchObject({ instructions: 'i', jobId: null, jobStep: null, handover: null });
    expect(up.jobs.list()).toEqual([]);
    up.close();
    const db = new Database(file);
    expect(db.pragma('user_version', { simple: true })).toBe(11);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
