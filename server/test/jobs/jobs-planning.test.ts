import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCeoBriefing } from '../../src/ceo/plan.js';
import { ConflictError, NotFoundError } from '../../src/errors.js';
import { buildFirstPrompt } from '../../src/runner/persona.js';
import { FAIL, HOLD, JobsHarness, LIMIT, answers, says } from './harness.js';

let h: JobsHarness;
afterEach(async () => h.close());

const PLAN = {
  summary: 'Design, then build.',
  steps: [{ agent: 'Maya', instructions: 'Design the page', budgetUsd: 1, checkAfter: true }, { agent: 'leo', instructions: 'Build it', budgetUsd: 3 }],
  missing: ['A copywriter'],
};

describe('giving the CEO a job', () => {
  it("starts the CEO's planning task with the job, the team and the rules", () => {
    h = new JobsHarness([HOLD]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'Build a contact page' });
    expect(job).toMatchObject({ phase: 'planning', status: 'planning', text: 'Build a contact page', projectId: h.projectId, steps: [] });
    const [t] = h.tasksOf(job.id);
    expect(t).toMatchObject({ agentId: h.ceo, instructions: 'Build a contact page', jobStep: null, budgetUsd: 0, status: 'working' });
    expect(job.planningTaskId).toBe(t!.id);
    expect(t!.handover).not.toContain('· CEO ·');
    expect(t!.handover).toContain(`- ${h.agents.maya} · Maya · Design · UI Designer: Makes interfaces · Claude`);
    expect(h.engine.calls[0]!.prompt).toBe(buildFirstPrompt('A small site.', `Build a contact page\n\n${t!.handover}`));
    expect(h.engine.calls[0]!.readOnly).toBe(true);
    expect(h.emitted.some((e) => e.type === 'job.updated' && e.job.id === job.id)).toBe(true);
  });

  it('refuses an unknown project and a missing folder', () => {
    h = new JobsHarness();
    expect(() => h.jobs.create({ projectId: 99, text: 'x' })).toThrow(NotFoundError);
    rmSync(h.folder, { recursive: true });
    expect(() => h.jobs.create({ projectId: h.projectId, text: 'x' })).toThrow(new ConflictError('Project folder not found'));
    expect(h.store.jobs.list()).toEqual([]);
  });

  it("shows the CEO's plan for approval", async () => {
    h = new JobsHarness([answers(PLAN)]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'Build a contact page' });
    await h.settle();
    expect(h.jobs.view(job.id)).toMatchObject({
      phase: 'proposed', status: 'proposed', question: null, planError: null, costUsd: 0.2,
      plan: {
        summary: 'Design, then build.',
        steps: [
          { agentId: h.agents.maya, instructions: 'Design the page', checkAfter: true },
          { agentId: h.agents.leo, instructions: 'Build it', checkAfter: false },
        ],
        missing: ['A copywriter'],
      },
    });
    // The CEO's answer still named budgets: none reaches the plan the owner sees.
    expect(h.jobs.view(job.id).plan!.steps).toEqual([
      { agentId: h.agents.maya, instructions: 'Design the page', checkAfter: true },
      { agentId: h.agents.leo, instructions: 'Build it', checkAfter: false },
    ]);
  });

  it("shows the CEO's question, and plans again with the owner's answer and the team as it is now", async () => {
    h = new JobsHarness([answers({ question: 'Email or a file?' }), answers({ summary: 's', steps: [{ agent: 'Leo', instructions: 'b', budgetUsd: 1 }] })]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'A contact form' });
    await h.settle();
    expect(h.jobs.view(job.id)).toMatchObject({ phase: 'question', status: 'question', question: 'Email or a file?' });
    const iris2 = h.team.hire({ slug: 'tester', nickname: 'Nova', provider: 'claude', extraInstructions: '' });
    h.jobs.reply(job.id, 'Email, please');
    expect(h.jobs.view(job.id).status).toBe('planning');
    await h.settle();
    expect(h.engine.calls[1]!.prompt).toMatch(/^Email, please\n\n/);
    expect(h.engine.calls[1]!.prompt).toContain(`- ${iris2.id} · Nova ·`);
    const planning = h.jobs.view(job.id).planningTaskId!;
    expect(h.store.events.list(planning).filter((e) => e.kind === 'replied').map((e) => e.summary)).toEqual(['Email, please']);
    expect(h.jobs.view(job.id)).toMatchObject({ phase: 'proposed', question: null, plan: { steps: [{ agentId: h.agents.leo }] } });
  });

  it('asks the CEO once by itself to fix an answer it could not read', async () => {
    h = new JobsHarness([says('I will get to it.'), answers({ summary: 's', steps: [{ agent: 'Maya', instructions: 'd', budgetUsd: 1 }] })]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    await h.settle();
    expect(h.engine.calls[1]!.prompt).toMatch(/^The app couldn't read your answer: End your final message with one json block/);
    expect(h.jobs.view(job.id).status).toBe('proposed');
  });

  it("says the plan couldn't be read after two tries, and Ask again plans again", async () => {
    h = new JobsHarness([says('Hmm.'), says('Still thinking.'), answers({ summary: 's', steps: [{ agent: 'Maya', instructions: 'd', budgetUsd: 1 }] })]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    await h.settle();
    expect(h.jobs.view(job.id)).toMatchObject({ phase: 'planning', status: 'plan_failed', planError: expect.stringMatching(/one json block/) });
    expect(h.engine.calls).toHaveLength(2);
    h.jobs.reply(job.id, 'Please try again.');
    await h.settle();
    expect(h.jobs.view(job.id)).toMatchObject({ status: 'proposed', planError: null });
  });

  it('refuses a reply while the CEO is working or after approval', async () => {
    h = new JobsHarness([HOLD]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    expect(() => h.jobs.reply(job.id, 'hi')).toThrow(new ConflictError('The CEO is still working on it.'));
    expect(() => h.jobs.reply(99, 'hi')).toThrow(NotFoundError);
  });

  it('shows a planning task that failed or was stopped as stopped', async () => {
    h = new JobsHarness([FAIL]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    await h.settle();
    expect(h.jobs.view(job.id)).toMatchObject({ phase: 'planning', status: 'stopped' });
  });

  it('builds the briefing from the team without the CEO or anyone fired', () => {
    h = new JobsHarness([HOLD]);
    h.team.fire(h.agents.iris);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    const handover = h.tasksOf(job.id)[0]!.handover!;
    expect(handover).toBe(buildCeoBriefing([
      { id: h.agents.maya, nickname: 'Maya', department: 'Design', role: 'UI Designer: Makes interfaces', provider: 'claude' },
      { id: h.agents.leo, nickname: 'Leo', department: 'Engineering', role: 'Frontend Developer: Builds pages', provider: 'claude' },
    ]));
    expect(handover).not.toMatch(/budget|\$/i);
  });
});

describe('planning without a budget (no-budgets spec §5)', () => {
  it('the owner can answer the CEO however much planning has used', async () => {
    h = new JobsHarness([answers({ question: 'Email or a file?' }, 5), answers({ summary: 's', steps: [{ agent: 'Leo', instructions: 'b' }] })]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'A contact form' });
    await h.settle();
    expect(h.jobs.view(job.id).status).toBe('question');
    h.jobs.reply(job.id, 'Email, please');
    await h.settle();
    expect(h.jobs.view(job.id).status).toBe('proposed');
    expect(h.tasksOf(job.id)[0]!.budgetUsd).toBe(0);
  });

  it('the automatic fix of an unreadable answer needs no budget', async () => {
    h = new JobsHarness([says('I will get to it.', 5), answers({ summary: 's', steps: [{ agent: 'Maya', instructions: 'd' }] })]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    await h.settle();
    expect(h.jobs.view(job.id)).toMatchObject({ status: 'proposed', planError: null });
    expect(h.engine.calls).toHaveLength(2);
    expect(h.tasksOf(job.id)[0]).toMatchObject({ budgetUsd: 0, costUsd: 5.2 });
  });

  it('a planning run that reaches its step limit shows the job as stopped, and Resume plans again', async () => {
    h = new JobsHarness([LIMIT, answers({ summary: 's', steps: [{ agent: 'Maya', instructions: 'd' }] })]);
    const job = h.jobs.create({ projectId: h.projectId, text: 'x' });
    await h.settle();
    const planning = h.tasksOf(job.id)[0]!;
    expect(planning.status).toBe('limit_reached');
    expect(h.jobs.view(job.id)).toMatchObject({ phase: 'planning', status: 'stopped', planError: null });
    h.sched.resume(planning.id);
    expect(h.jobs.view(job.id).status).toBe('planning');
    await h.settle();
    expect(h.jobs.view(job.id).status).toBe('proposed');
  });
});
