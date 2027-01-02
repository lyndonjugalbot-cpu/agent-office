import type { Approval, Automation, Job, StateSnapshot, Task, TaskEvent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { initialState, reduce, type OfficeState } from '../src/state/reduce';

const task = (id: number, status: Task['status']): Task => ({
  id, projectId: 1, agentId: 1, instructions: 'x', status, costUsd: 0, sessionId: null,
  error: null, createdAt: '2026-01-01T00:00:00Z', startedAt: null, finishedAt: null, currentAction: null,
});
const approval = (id: number, status: Approval['status'] = 'pending'): Approval => ({
  id, taskId: 1, toolName: 'Bash', input: {}, summary: 's', rule: 1, status, note: null,
  createdAt: '2026-01-01T00:00:00Z', resolvedAt: null,
});
const ev = (taskId: number, seq: number): { type: 'task.event'; event: TaskEvent } => ({
  type: 'task.event',
  event: { id: seq, taskId, seq, at: '2026-01-01T00:00:00Z', kind: 'said', summary: `e${seq}`, detail: null },
});
const snapshot: StateSnapshot = {
  team: [], departments: [], divisions: [], projects: [], tasks: [task(1, 'working')], approvals: [], automations: [], jobs: [], schedulesRun: true, offlineCommands: true,
  settings: { concurrency: 3, claude: { state: 'signed_in', email: null, plan: null, expiresAt: null, checkedAt: null, held: null }, providers: [], providerOrder: ['claude', 'chatgpt', 'gemini'], github: { state: 'unknown', login: null, code: null, url: null, error: null } }, todaySpendUsd: 0,
  roster: { available: true, error: null, updatedAt: null },
  planUsage: { windows: {}, limitedUntil: null, updatedAt: null },
};
const s: OfficeState = { ...initialState, snapshot };
const job = (id: number, status: Job['status']): Job => ({
  id, projectId: 1, text: 'Build it', automationRunId: null, phase: 'planning', status, hold: null, plan: null, question: null,
  planError: null, steps: [], currentStep: null, planningTaskId: 1, costUsd: 0, createdAt: '2026-01-01T00:00:00Z', approvedAt: null, endedAt: null,
});

describe('job.updated', () => {
  it('adds a new job and replaces a known one', () => {
    const added = reduce(s, { type: 'job.updated', job: job(1, 'planning') });
    expect(added.snapshot!.jobs.map((j) => j.status)).toEqual(['planning']);
    const replaced = reduce(added, { type: 'job.updated', job: job(1, 'proposed') });
    expect(replaced.snapshot!.jobs.map((j) => j.status)).toEqual(['proposed']);
  });
});

describe('reduce', () => {
  it('plan.usage replaces the plan usage', () => {
    const usage = { windows: { five_hour: { utilization: 42, resetsAt: null } }, limitedUntil: null, updatedAt: 'now' };
    expect(reduce(s, { type: 'plan.usage', usage }).snapshot!.planUsage).toEqual(usage);
  });
  it('automation.updated replaces the automations', () => {
    const a: Automation = {
      id: 1, name: 'Daily report', enabled: true, start: { kind: 'daily', time: '09:00' }, steps: [], nextRunAt: null, offReason: null,
      lastRun: null, lastTaskId: null, waitingFiles: 0, repo: null, waitingPulls: 0, newReviews: 0, problem: null,
    };
    expect(reduce(s, { type: 'automation.updated', automations: [a] }).snapshot!.automations).toEqual([a]);
  });
  it('automation.updated drops ended runs that are no longer the latest', () => {
    const run = (id: number, status: Task['status']): Task => ({ ...task(id, status), automationRunId: id });
    const tasks = [task(1, 'done'), run(2, 'failed'), run(3, 'done'), run(4, 'working')];
    const a = { id: 1, lastTaskId: 3 } as Automation;
    const next = reduce({ ...s, snapshot: { ...snapshot, tasks } }, { type: 'automation.updated', automations: [a] });
    expect(next.snapshot!.tasks.map((t) => t.id)).toEqual([1, 3, 4]);
  });
  it('upserts tasks', () => {
    const next = reduce(s, { type: 'task.updated', task: task(1, 'done') });
    expect(next.snapshot!.tasks).toHaveLength(1);
    expect(next.snapshot!.tasks[0]!.status).toBe('done');
    expect(reduce(s, { type: 'task.updated', task: task(2, 'queued') }).snapshot!.tasks).toHaveLength(2);
  });
  it('dedupes events by seq and keeps them sorted', () => {
    const s1 = reduce(reduce(s, ev(1, 2)), ev(1, 1));
    expect(s1.events[1]!.map((e) => e.seq)).toEqual([1, 2]);
    expect(reduce(s1, ev(1, 1)).events[1]).toHaveLength(2);
  });
  it('adds a pending approval and removes it once resolved', () => {
    const withPending = reduce(s, { type: 'approval.created', approval: approval(7) });
    expect(withPending.snapshot!.approvals).toHaveLength(1);
    const resolved = reduce(withPending, { type: 'approval.resolved', approval: approval(7, 'approved') });
    expect(resolved.snapshot!.approvals).toHaveLength(0);
  });
  it('replaces the team slice', () => {
    const full = reduce(s, { type: 'team.updated', team: [{ id: 1 } as never], departments: [] });
    expect(reduce(full, { type: 'team.updated', team: [], departments: [] }).snapshot!.team).toEqual([]);
  });
  it('replaces the project, roster and settings slices', () => {
    expect(reduce(s, { type: 'project.updated', projects: [{ id: 1 } as never] }).snapshot!.projects).toHaveLength(1);
    expect(reduce(s, { type: 'roster.updated', roster: { available: false, error: 'x', updatedAt: null } }).snapshot!.roster.error).toBe('x');
    expect(reduce(s, { type: 'settings.updated', settings: { concurrency: 1, claude: { state: 'signed_out', email: null, plan: null, expiresAt: null, checkedAt: null, held: null }, providers: [], providerOrder: ['claude', 'chatgpt', 'gemini'], github: { state: 'unknown', login: null, code: null, url: null, error: null } } }).snapshot!.settings.claude.state).toBe('signed_out');
  });
  it('ignores snapshot events before the first snapshot arrives', () => {
    expect(reduce(initialState, { type: 'task.updated', task: task(1, 'done') }).snapshot).toBeNull();
  });
});
