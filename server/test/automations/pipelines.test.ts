import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CreateAutomationBody } from '@agent-office/shared';
import { DONE, FAIL, Harness, HOLD, LIMIT } from './harness.js';

/** CEO spec §8: an automation with several steps runs each time as an approved job with no CEO. */
let h: Harness;
beforeEach(() => {
  h = new Harness();
});
afterEach(async () => {
  await h.close();
});

const twoSteps = (o: { check?: boolean } = {}): CreateAutomationBody => ({
  name: 'Review and fix', schedule: { kind: 'daily', time: '09:00' }, enabled: true,
  steps: [
    { agentId: h.agents[0]!, projectId: h.projectId, instructions: 'Review the project', checkAfter: o.check ?? false },
    { agentId: h.agents[1]!, projectId: h.projectId, instructions: 'Fix the top problem', checkAfter: false },
  ],
});
const jobOf = (runId: number) => h.store.jobs.list({ automationRunId: runId })[0];
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

describe('a scheduled pipeline', () => {
  it('runs each step in turn as an approved job of the run, with no CEO', async () => {
    h.script(DONE, DONE);
    const a = h.automations.create(twoSteps());
    expect(a.steps.map((s) => s.checkAfter)).toEqual([false, false]);
    const run = h.automations.runNow(a.id);
    const job = jobOf(run.id)!;
    expect(job).toMatchObject({ phase: 'approved', text: null, automationRunId: run.id, projectId: h.projectId });
    await h.until(() => h.store.jobs.get(job.id)!.phase === 'done');
    const tasks = h.store.tasks.list({ jobId: job.id });
    expect(tasks.map((t) => [t.jobStep, t.automationRunId, t.status])).toEqual([[0, run.id, 'done'], [1, run.id, 'done']]);
    expect(h.calls[1]!.prompt).toContain('Fix the top problem');
    expect(h.calls[1]!.prompt).toContain('All good');
    const view = h.automations.runs(a.id)[0]!;
    expect(view.jobId).toBe(job.id);
    expect(view.steps.map((s) => s.status)).toEqual(['done', 'done']);
    expect(view.status).toBe('done');
  });

  it('a pipeline step at its step limit stops the run there, and the problem says so (no-budgets spec §5)', async () => {
    h.script(LIMIT, DONE, DONE);
    const a = h.automations.create(twoSteps());
    const run = h.automations.runNow(a.id);
    const job = jobOf(run.id)!;
    await h.until(() => h.store.tasks.list({ jobId: job.id })[0]?.status === 'limit_reached');
    await settle();
    expect(h.store.tasks.list({ jobId: job.id }).map((t) => [t.jobStep, t.status, t.budgetUsd])).toEqual([[0, 'limit_reached', 0]]);
    expect(h.automations.list().find((x) => x.id === a.id)!.problem).toBe('The last run reached its step limit.');
    expect(h.automations.runs(a.id)[0]).toMatchObject({ status: 'limit_reached', jobStatus: 'stopped' });
    // Continue gives the step another run, and the second step follows.
    h.sched.resume(h.store.tasks.list({ jobId: job.id })[0]!.id);
    await h.until(() => h.store.jobs.get(job.id)!.phase === 'done');
    expect(h.automations.list().find((x) => x.id === a.id)!.problem).toBeNull();
  });

  it('a one-step automation still runs as a plain task, with no job', async () => {
    h.script(DONE);
    const a = h.automations.create(h.body());
    const run = h.automations.runNow(a.id);
    await h.ended(h.task(a.id).id);
    expect(jobOf(run.id)).toBeUndefined();
    expect(h.task(a.id).jobId).toBeNull();
    expect(h.automations.runs(a.id)[0]).toMatchObject({ jobId: null, steps: [] });
  });

  it('counts as still running while it waits for a check, so the next run is skipped', async () => {
    h.script(DONE, DONE);
    const a = h.automations.create(twoSteps({ check: true }));
    const run = h.automations.runNow(a.id);
    await h.until(() => h.store.jobs.get(jobOf(run.id)!.id)!.hold === 'check');
    expect(() => h.automations.runNow(a.id)).toThrow('This automation is still running');
    h.now = new Date(2026, 11, 29, 9, 0);
    h.automations.fireDue(a.id);
    expect(h.automations.runs(a.id)[0]).toMatchObject({ skipReason: 'still_running' });
    expect(h.automations.list()[0]!.problem).toBe('The last run is waiting for you.');
  });

  it('gives each step its own 15 minutes and its own automatic resume', async () => {
    h.script(DONE, HOLD);
    const a = h.automations.create(twoSteps({ check: true }));
    const run = h.automations.runNow(a.id);
    const job = jobOf(run.id)!;
    await h.until(() => h.store.jobs.get(job.id)!.hold === 'check');
    h.store.automationRuns.update(run.id, { resumed: true, asksClosed: true, unattended: false });
    h.jobs.continue(job.id);
    await h.until(() => h.store.tasks.list({ jobId: job.id }).length === 2);
    expect(h.store.automationRuns.get(run.id)).toMatchObject({ resumed: false, asksClosed: false, unattended: true });
  });

  it('turns off when an agent in any step leaves the team', () => {
    const a = h.automations.create(twoSteps());
    h.team.fire(h.agents[1]!);
    expect(h.automations.list()[0]).toMatchObject({ enabled: false, offReason: 'agent_fired' });
  });

  it('turning it off ends a run whose first step has not started; one that started goes on', async () => {
    h.signedIn = false;
    const a = h.automations.create(twoSteps());
    h.now = new Date(2026, 11, 29, 9, 0);
    h.automations.fireDue(a.id);
    const first = jobOf(h.automations.runs(a.id)[0]!.id)!;
    await settle();
    h.automations.edit(a.id, { enabled: false });
    await settle();
    expect(h.store.jobs.get(first.id)!.phase).toBe('ended');

    h.signedIn = true;
    h.script(HOLD);
    h.automations.edit(a.id, { enabled: true });
    h.now = new Date(2026, 11, 30, 9, 0);
    h.automations.fireDue(a.id);
    const second = jobOf(h.automations.runs(a.id)[0]!.id)!;
    await h.until(() => h.store.tasks.list({ jobId: second.id })[0]?.status === 'working');
    h.automations.edit(a.id, { enabled: false });
    await settle();
    expect(h.store.jobs.get(second.id)!.phase).toBe('approved');
  });

  it('deleting old runs deletes their jobs too, but never a run whose job is still open', async () => {
    h.script(DONE, DONE, DONE);
    const a = h.automations.create(twoSteps({ check: true }));
    const old = h.automations.runNow(a.id);
    const oldJob = jobOf(old.id)!;
    await h.until(() => h.store.jobs.get(oldJob.id)!.hold === 'check');
    // Held for a check: kept.
    h.store.automationRuns.insert({ ...h.store.automationRuns.get(old.id)!, skipReason: 'folder_missing', skipCount: 1 });
    expect(h.store.automationRuns.prune(a.id, 1)).toBe(0);
    h.jobs.continue(oldJob.id);
    await h.until(() => h.store.jobs.get(oldJob.id)!.phase === 'done');
    expect(h.store.automationRuns.prune(a.id, 1)).toBe(1);
    expect(h.store.jobs.get(oldJob.id)).toBeUndefined();
    expect(h.store.tasks.list({ automationRunId: old.id })).toEqual([]);
  });

  it("can't be deleted while its job is going, as with a one-step run", async () => {
    h.script(DONE, DONE);
    const a = h.automations.create(twoSteps({ check: true }));
    const run = h.automations.runNow(a.id);
    await h.until(() => h.store.jobs.get(jobOf(run.id)!.id)!.hold === 'check');
    expect(() => h.automations.remove(a.id)).toThrow('Stop the current run before deleting this automation.');
    h.jobs.end(jobOf(run.id)!.id);
    h.automations.remove(a.id);
    expect(h.automations.list()).toEqual([]);
  });

  it('refuses steps in two projects', () => {
    const p2 = h.store.projects.insert({ name: 'Q', folderPath: h.folder, brief: '', createdAt: '2026-12-01T10:00:00.000Z' }).id;
    const body = twoSteps();
    body.steps[1]!.projectId = p2;
    expect(() => h.automations.create(body)).toThrow('Every step works in one project.');
  });

  it('starts its job once after a restart that came between the run and its first task', async () => {
    h.script(HOLD);
    const a = h.automations.create(twoSteps());
    const run = h.automations.runNow(a.id);
    await h.restart();
    h.automations.startTask(h.store.automationRuns.get(run.id)!);
    expect(h.store.jobs.list({ automationRunId: run.id })).toHaveLength(1);
  });
});

describe('review fixes', () => {
  const lastAnnounced = () => {
    const e = h.events.filter((x) => x.type === 'automation.updated').at(-1);
    return e?.type === 'automation.updated' ? e.automations[0] : undefined;
  };

  it('tells clients when a run starts waiting for the owner, and when it ends', async () => {
    h.script(DONE, DONE);
    const a = h.automations.create(twoSteps({ check: true }));
    const run = h.automations.runNow(a.id);
    const job = jobOf(run.id)!;
    await h.until(() => h.store.jobs.get(job.id)!.hold === 'check');
    await settle();
    expect(lastAnnounced()).toMatchObject({ problem: 'The last run is waiting for you.', lastRun: { jobStatus: 'held' } });
    h.jobs.end(job.id);
    await settle();
    expect(lastAnnounced()).toMatchObject({ problem: null, lastRun: { jobStatus: 'ended' } });
  });

  it("shows a run's job status, and none for a one-step run", async () => {
    h.script(DONE);
    const one = h.automations.create(h.body());
    h.automations.runNow(one.id);
    await h.ended(h.task(one.id).id);
    expect(h.automations.runs(one.id)[0]!.jobStatus).toBeNull();
  });

  it("a newer run ends a stopped run's job, so nothing stays open", async () => {
    h.script(DONE, FAIL, DONE, DONE);
    const a = h.automations.create(twoSteps());
    const first = jobOf(h.automations.runNow(a.id).id)!;
    await h.until(() => h.jobs.view(first.id).status === 'stopped');
    const second = jobOf(h.automations.runNow(a.id).id)!;
    expect(h.store.jobs.get(first.id)!.phase).toBe('ended');
    await h.until(() => h.store.jobs.get(second.id)!.phase === 'done');
  });

  it("deleting the automation ends a stopped run's job", async () => {
    h.script(DONE, FAIL);
    const a = h.automations.create(twoSteps());
    const job = jobOf(h.automations.runNow(a.id).id)!;
    await h.until(() => h.jobs.view(job.id).status === 'stopped');
    h.automations.remove(a.id);
    expect(h.store.jobs.get(job.id)!.phase).toBe('ended');
  });

  it('counts an interrupted step as still running, as with a one-step run', async () => {
    h.script(DONE, HOLD);
    const a = h.automations.create(twoSteps());
    const run = h.automations.runNow(a.id);
    const job = jobOf(run.id)!;
    await h.until(() => h.store.tasks.list({ jobId: job.id })[1]?.status === 'working');
    await h.restart();
    expect(h.store.tasks.list({ jobId: job.id })[1]!.status).toBe('interrupted');
    expect(() => h.automations.runNow(a.id)).toThrow('This automation is still running');
  });

  it('never starts a run twice when its job waits for its turn and the automation changes to one step', async () => {
    h.script(HOLD);
    const other = h.automations.create({ ...twoSteps(), name: 'Other' });
    h.automations.runNow(other.id);
    await settle();
    const a = h.automations.create(twoSteps());
    const run = h.automations.runNow(a.id);
    expect(h.jobs.view(jobOf(run.id)!.id).status).toBe('queued');
    h.automations.edit(a.id, { steps: [twoSteps().steps[0]!] });
    h.automations.startTask(h.store.automationRuns.get(run.id)!);
    expect(h.store.tasks.list({ automationRunId: run.id })).toEqual([]);
  });
});
