import { rmSync } from 'node:fs';
import type { JobStep } from '@agent-office/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, NotFoundError, ValidationError } from '../../src/errors.js';
import { buildHandover, stepNote } from '../../src/jobs/handover.js';
import { FAIL, HOLD, JobsHarness, LIMIT, T, answers, says } from './harness.js';
import type { FakeStep } from '../../src/runner/fake-engine.js';

let h: JobsHarness;
afterEach(async () => h.close());

const PLAN = { summary: 's', steps: [{ agent: 'Maya', instructions: 'd', budgetUsd: 1 }] };

/** A job whose CEO plan is ready; the steps the owner approves come from the test. */
async function proposed(scripts: FakeStep[][], text = 'Build a contact page', projectId?: number): Promise<number> {
  h ??= new JobsHarness();
  const job = h.jobs.create({ projectId: projectId ?? h.projectId, text });
  await h.settle();
  expect(h.jobs.view(job.id).status).toBe('proposed');
  return job.id;
}
function start(scripts: FakeStep[][]): void {
  h = new JobsHarness([answers(PLAN), ...scripts]);
}

describe('approving a plan', () => {
  it('runs every step in order, each with the job and the earlier results', async () => {
    start([says('Designed it in DESIGN.md.', 1), says('Built it.', 2)]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya', 'Design'), h.step('leo', 'Build')]);
    await h.settle();
    const job = h.jobs.view(id);
    expect(job).toMatchObject({ phase: 'done', status: 'done', currentStep: 1, costUsd: 3.2 });
    expect(job.steps.map((s) => [s.agentId, s.status, s.result])).toEqual([
      [h.agents.maya, 'done', 'Designed it in DESIGN.md.'],
      [h.agents.leo, 'done', 'Built it.'],
    ]);
    const [, first, second] = h.tasksOf(id);
    expect(first).toMatchObject({ jobStep: 0, instructions: 'Design', handover: buildHandover({ text: 'Build a contact page', results: [], index: 0, total: 2 }) });
    expect(second!.handover).toBe(buildHandover({ text: 'Build a contact page', results: [{ agent: 'Maya', message: 'Designed it in DESIGN.md.' }], index: 1, total: 2 }));
    expect(second!.handover).toContain(stepNote(1, 2));
  });

  it('checks every step again', async () => {
    start([]);
    const id = await proposed([]);
    h.team.fire(h.agents.iris);
    expect(() => h.jobs.approve(id, [h.step('iris')])).toThrow(ConflictError);
    expect(() => h.jobs.approve(id, [{ ...h.step('maya'), agentId: h.ceo }])).toThrow(new ConflictError('The CEO only plans: pick another agent for this step.'));
    expect(() => h.jobs.approve(id, [{ ...h.step('maya'), agentId: 99 }])).toThrow(NotFoundError);
    rmSync(h.folder, { recursive: true });
    expect(() => h.jobs.approve(id, [h.step('maya')])).toThrow(new ConflictError('Project folder not found'));
    expect(h.jobs.view(id).phase).toBe('proposed');
  });

  it('only approves a plan that is shown', async () => {
    start([HOLD]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya')]);
    expect(() => h.jobs.approve(id, [h.step('maya')])).toThrow(new ConflictError("There's no plan to approve."));
  });

  it('never asks for a check after the last step', async () => {
    start([says('done')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya', 'x', { checkAfter: true })]);
    await h.settle();
    expect(h.jobs.view(id)).toMatchObject({ status: 'done', steps: [{ checkAfter: false }] });
  });
});

describe('holds', () => {
  it('waits for a check, then Continue starts the next step', async () => {
    start([says('Designed.'), says('Built.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya', 'd', { checkAfter: true }), h.step('leo')]);
    await h.settle();
    expect(h.jobs.view(id)).toMatchObject({ status: 'held', hold: 'check', currentStep: 0 });
    h.jobs.continue(id);
    await h.settle();
    expect(h.jobs.view(id).status).toBe('done');
  });

  it('stops at a step that says BLOCKED:, and continuing hands its message on', async () => {
    start([says('**BLOCKED:** no mail helper'), says('Built without mail.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    await h.settle();
    expect(h.jobs.view(id)).toMatchObject({ status: 'held', hold: 'blocked', currentStep: 0 });
    h.jobs.continue(id);
    await h.settle();
    expect(h.tasksOf(id).at(-1)!.handover).toContain('**BLOCKED:** no mail helper');
    expect(h.jobs.view(id).status).toBe('done');
  });

  it("won't continue past a last step that couldn't go on", async () => {
    start([says('BLOCKED: no key')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya')]);
    await h.settle();
    expect(h.jobs.view(id).hold).toBe('blocked');
    expect(() => h.jobs.continue(id)).toThrow(ConflictError);
  });

  it('stops before a step whose agent left, and goes on once the step names another', async () => {
    start([says('Designed.'), says('Built.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('iris')]);
    h.team.fire(h.agents.iris);
    await h.settle();
    expect(h.jobs.view(id)).toMatchObject({ status: 'held', hold: 'agent_gone', currentStep: 0 });
    h.jobs.editSteps(id, [h.step('leo', 'Build')]);
    expect(h.jobs.view(id)).toMatchObject({ hold: 'agent_gone', steps: [{ agentId: h.agents.maya }, { agentId: h.agents.leo, instructions: 'Build' }] });
    h.jobs.continue(id);
    await h.settle();
    expect(h.jobs.view(id).status).toBe('done');
  });

  it('stops before a step when the folder is gone', async () => {
    start([[{ say: 'Designed.' }, { result: { costUsd: 0.5 } }]]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    rmSync(h.folder, { recursive: true });
    await h.settle();
    expect(h.jobs.view(id).hold).toBe('folder_missing');
  });

  it("stops when the next step couldn't start", async () => {
    start([says('Designed.')]);
    const id = await proposed([]);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const create = h.sched.create.bind(h.sched);
    vi.spyOn(h.sched, 'create').mockImplementation((b, o) => {
      if (o?.jobStep === 1) throw new Error('disk full');
      return create(b, o);
    });
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    await h.settle();
    expect(h.jobs.view(id).hold).toBe('could_not_start');
    expect(errors).toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('changes the steps not started yet only while held, within 6 steps', async () => {
    start([says('Designed.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya', 'd', { checkAfter: true }), h.step('leo')]);
    await h.settle();
    const six: JobStep[] = Array.from({ length: 6 }, () => h.step('leo'));
    expect(() => h.jobs.editSteps(id, six)).toThrow(ValidationError);
    h.jobs.editSteps(id, [h.step('iris', 'Test', { checkAfter: true })]);
    expect(h.jobs.view(id)).toMatchObject({ hold: 'check', steps: [{ instructions: 'd' }, { agentId: h.agents.iris, instructions: 'Test', checkAfter: false }] });
  });

  it('refuses Continue and step changes when nothing is held', async () => {
    start([HOLD]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    expect(() => h.jobs.continue(id)).toThrow(new ConflictError("This job isn't waiting for you."));
    expect(() => h.jobs.editSteps(id, [h.step('leo')])).toThrow(ConflictError);
  });
});

describe('the owner and a step', () => {
  it('a failed step stops the job; once it is resumed and done, the rest follows', async () => {
    start([FAIL, says('Fixed and designed.'), says('Built.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    await h.settle();
    expect(h.jobs.view(id)).toMatchObject({ status: 'stopped', currentStep: 0 });
    h.sched.resume(h.jobs.view(id).steps[0]!.taskId!);
    await h.settle();
    expect(h.jobs.view(id).status).toBe('done');
  });

  it('a reply to the checked step clears the hold and asks for the check again', async () => {
    start([says('Designed.'), says('Designed again.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya', 'd', { checkAfter: true }), h.step('leo')]);
    await h.settle();
    h.sched.reply(h.jobs.view(id).steps[0]!.taskId!, 'Make it blue');
    expect(h.jobs.view(id).hold).toBeNull();
    await h.settle();
    expect(h.jobs.view(id)).toMatchObject({ hold: 'check', steps: [{ result: 'Designed again.' }, { taskId: null }] });
  });

  it('a reply to an earlier step gets an answer but starts nothing', async () => {
    start([says('Designed.'), HOLD, says('Answered.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo'), h.step('iris')]);
    await h.settle();
    const steps = h.jobs.view(id).steps;
    expect(steps[1]!.status).toBe('working');
    h.sched.reply(steps[0]!.taskId!, 'Why blue?');
    await h.settle();
    expect(h.tasksOf(id).filter((t) => t.jobStep !== null).map((t) => [t.jobStep, t.status])).toEqual([[0, 'done'], [1, 'working']]);
  });

  it('End stops whatever runs and nothing starts after it', async () => {
    start([HOLD]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    expect(h.jobs.end(id)).toMatchObject({ phase: 'ended', status: 'ended' });
    await h.settle();
    expect(h.tasksOf(id).filter((t) => t.jobStep !== null).map((t) => t.status)).toEqual(['stopped']);
    expect(() => h.jobs.end(id)).toThrow(ConflictError);
  });

  it('End also stops a planning CEO', async () => {
    h = new JobsHarness([HOLD]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    h.jobs.end(job.id);
    await h.settle();
    expect(h.tasksOf(job.id)[0]!.status).toBe('stopped');
    expect(h.jobs.view(job.id).status).toBe('ended');
  });

  it('a double event or a second look never starts a step twice', async () => {
    start([says('Designed.'), HOLD]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    await h.settle();
    const first = h.jobs.view(id).steps[0]!.taskId!;
    h.bus.emit({ type: 'task.updated', task: h.sched.view(first) });
    h.bus.emit({ type: 'task.updated', task: h.sched.view(first) });
    await h.settle();
    h.jobs.recover();
    expect(h.tasksOf(id).filter((t) => t.jobStep === 1)).toHaveLength(1);
  });
});

describe('one job at a time in a project', () => {
  it('a job waits for the one before it; another project runs alongside', async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), answers(PLAN), HOLD, HOLD, says('B done.')]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    const c = await proposed([], 'C', h.project2);
    h.jobs.approve(a, [h.step('maya')]);
    h.jobs.approve(b, [h.step('leo')]);
    h.jobs.approve(c, [h.step('iris')]);
    expect([a, b, c].map((id) => h.jobs.view(id).status)).toEqual(['running', 'queued', 'running']);
    h.sched.stop(h.jobs.view(a).steps[0]!.taskId!);
    await h.settle();
    expect(h.jobs.view(a).status).toBe('stopped');
    expect(h.jobs.view(b).status).toBe('done');
  });

  it("a stopped job's step can't run again while another job runs in its folder", async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), FAIL, HOLD]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    h.jobs.approve(a, [h.step('maya')]);
    h.jobs.approve(b, [h.step('leo')]);
    await h.settle();
    expect(h.jobs.view(b).status).toBe('running');
    expect(() => h.sched.resume(h.jobs.view(a).steps[0]!.taskId!)).toThrow(ConflictError);
  });

  it('a job held for a check keeps the folder; any other hold lets the next job start', async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), says('Designed.'), says('B done.')]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    h.jobs.approve(a, [h.step('maya', 'd', { checkAfter: true }), h.step('iris')]);
    h.jobs.approve(b, [h.step('leo')]);
    h.team.fire(h.agents.iris);
    await h.settle();
    expect(h.jobs.view(a).hold).toBe('check');
    expect(h.jobs.view(b).status).toBe('queued');
    h.jobs.continue(a);
    await h.settle();
    expect(h.jobs.view(a).hold).toBe('agent_gone');
    expect(h.jobs.view(b).status).toBe('done');
  });
});

describe('after a restart', () => {
  it("reads a planning answer that wasn't read", async () => {
    h = new JobsHarness([HOLD]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    const planning = h.tasksOf(job.id)[0]!;
    h.sched.stop(planning.id);
    await h.settle();
    h.store.events.append(planning.id, 'said', 'Plan:\n```json\n{"summary":"s","steps":[{"agent":"Maya","instructions":"d","budgetUsd":1}]}\n```', undefined, T);
    h.store.tasks.update(planning.id, { status: 'done' });
    h.restart([]);
    expect(h.jobs.view(job.id).status).toBe('proposed');
  });

  it('never makes a step again that already has a task', async () => {
    start([says('Designed.'), HOLD]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    await h.settle();
    // As if the app closed between step 1 ending and step 2 being made.
    const step2 = h.tasksOf(id).find((t) => t.jobStep === 1)!;
    h.sched.stop(step2.id);
    await h.settle();
    h.store.events.append(step2.id, 'said', 'gone', undefined, T);
    h.restart([HOLD]);
    expect(h.tasksOf(id).filter((t) => t.jobStep === 1)).toHaveLength(1);
  });

  it('starts the step a crash left unstarted, once', async () => {
    start([says('Designed.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya'), h.step('leo')]);
    h.jobs.stop(); // the app "crashes" before it hears step 1 end
    await h.settle();
    expect(h.tasksOf(id).filter((t) => t.jobStep === 1)).toHaveLength(0);
    h.restart([HOLD]);
    h.jobs.recover();
    expect(h.tasksOf(id).filter((t) => t.jobStep === 1)).toHaveLength(1);
  });

  it('an interrupted step waits for Resume and keeps its folder', async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), HOLD]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    h.jobs.approve(a, [h.step('maya')]);
    h.jobs.approve(b, [h.step('leo')]);
    h.restart([]);
    await h.settle();
    expect(h.jobs.view(a).status).toBe('stopped');
    expect(h.jobs.view(a).steps[0]!.status).toBe('interrupted');
    expect(h.jobs.view(b).status).toBe('queued');
  });
});

describe('lists', () => {
  it('pages CEO jobs newest first, and the snapshot has every open job and the newest finished', async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), says('done')]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    h.jobs.approve(b, [h.step('maya')]);
    await h.settle();
    expect(h.jobs.list({}).map((j) => j.id)).toEqual([b, a]);
    expect(h.jobs.list({ beforeId: b }).map((j) => j.id)).toEqual([a]);
    expect(h.jobs.snapshot().map((j) => j.id).sort()).toEqual([a, b].sort());
  });
});

describe('no budgets (no-budgets spec §5, §7)', () => {
  it('a step that reaches its step limit stops the job, and the next job in the project can start', async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), LIMIT, says('B done.'), says('Designed after all.'), says('Built.')]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    h.jobs.approve(a, [h.step('maya'), h.step('leo')]);
    h.jobs.approve(b, [h.step('iris')]);
    await h.settle();
    const first = h.jobs.view(a);
    expect(first).toMatchObject({ status: 'stopped', currentStep: 0 });
    expect(first.steps.map((s) => s.status)).toEqual(['limit_reached', null]);
    expect(h.tasksOf(a).filter((t) => t.jobStep === 1)).toEqual([]);
    expect(h.jobs.view(b).status).toBe('done');
    // Continue gives the step another run, and the rest of the job follows.
    h.sched.resume(first.steps[0]!.taskId!);
    await h.settle();
    expect(h.jobs.view(a).status).toBe('done');
  });

  it('a job approved by 0.3.0 with step budgets runs, and its view has none', async () => {
    start([says('Designed.'), says('Built.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya', 'd', { checkAfter: true }), h.step('leo')]);
    await h.settle();
    expect(h.jobs.view(id).status).toBe('held');
    // As 0.3.0 saved it: every step carries the budget its owner approved.
    h.store.jobs.update(id, { stepsJson: JSON.stringify([
      { agentId: h.agents.maya, instructions: 'd', budgetUsd: 5, checkAfter: true },
      { agentId: h.agents.leo, instructions: 'Build', budgetUsd: 5, checkAfter: false },
    ]) });
    h.jobs.continue(id);
    await h.settle();
    const job = h.jobs.view(id);
    expect(job.status).toBe('done');
    for (const s of job.steps) expect(s).not.toHaveProperty('budgetUsd');
    expect(h.tasksOf(id).map((t) => t.budgetUsd)).toEqual([0, 0, 0]);
  });

  it('a plan the CEO proposed in 0.3.0 shows without its budgets', async () => {
    start([]);
    const id = await proposed([]);
    h.store.jobs.update(id, { planJson: JSON.stringify({ kind: 'plan', plan: { summary: 's', steps: [{ agentId: h.agents.maya, instructions: 'd', budgetUsd: 1, checkAfter: false }], missing: [] } }) });
    expect(h.jobs.view(id).plan).toEqual({ summary: 's', steps: [{ agentId: h.agents.maya, instructions: 'd', checkAfter: false }], missing: [] });
  });

  it('stores the steps the owner approves without a budget, whatever was sent', async () => {
    start([HOLD]);
    const id = await proposed([]);
    h.jobs.approve(id, [{ ...h.step('maya'), budgetUsd: 1000 } as JobStep]);
    expect(JSON.parse(h.store.jobs.get(id)!.stepsJson!)).toEqual([{ agentId: h.agents.maya, instructions: 'Work as maya', checkAfter: false }]);
  });
});

describe('review fixes', () => {
  it('changes the next steps after a finished step whose agent has since left', async () => {
    start([says('Designed.'), says('Tested.')]);
    const id = await proposed([]);
    h.jobs.approve(id, [h.step('maya', 'd', { checkAfter: true }), h.step('leo')]);
    await h.settle();
    h.team.fire(h.agents.maya);
    h.jobs.editSteps(id, [h.step('iris', 'Test')]);
    h.jobs.continue(id, [h.step('iris', 'Test')]);
    await h.settle();
    expect(h.jobs.view(id)).toMatchObject({ status: 'done', steps: [{ agentId: h.agents.maya }, { agentId: h.agents.iris }] });
  });

  it("won't let a finished job's step run again while another job runs in its folder", async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), says('A done.'), HOLD]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    h.jobs.approve(a, [h.step('maya')]);
    await h.settle();
    expect(h.jobs.view(a).status).toBe('done');
    h.jobs.approve(b, [h.step('leo')]);
    expect(h.jobs.view(b).status).toBe('running');
    expect(() => h.sched.reply(h.jobs.view(a).steps[0]!.taskId!, 'Why?')).toThrow(ConflictError);
  });

  it('tells clients when a job that just started is held before its first step', async () => {
    h = new JobsHarness([answers(PLAN), answers(PLAN), HOLD]);
    const a = await proposed([], 'A');
    const b = await proposed([], 'B');
    h.jobs.approve(a, [h.step('maya')]);
    h.jobs.approve(b, [h.step('iris')]);
    h.team.fire(h.agents.iris);
    h.emitted.length = 0;
    h.sched.stop(h.jobs.view(a).steps[0]!.taskId!);
    await h.settle();
    expect(h.jobs.view(b).hold).toBe('agent_gone');
    expect(h.emitted.some((e) => e.type === 'job.updated' && e.job.id === b && e.job.hold === 'agent_gone')).toBe(true);
  });
});
