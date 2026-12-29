import {
  JOBS_PAGE, JOBS_RECENT, JOB_STEPS_MAX, LOBBY_DIVISION, REPLYABLE_STATUSES, RESUMABLE_STATUSES, isCeo,
  type AutomationStep, type CreateJobBody, type Job, type JobHold, type JobPlan, type JobStatus, type JobStep, type TaskStatus,
} from '@agent-office/shared';
import { buildCeoBriefing, parsePlan, type TeamLine } from '../ceo/plan.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import type { Projects } from '../projects/projects.js';
import type { AutomationRunRow, JobRow, Store, TaskRow } from '../store/types.js';
import { FIRED_MESSAGE, LIVE, type TaskScheduler } from '../tasks/scheduler.js';
import { asProvider, type RosterLike, type Team } from '../team/team.js';
import { buildHandover, isBlocked } from './handover.js';

/** A current step in one of these lets the next job in the project start. An interrupted one keeps its place. */
const RELEASES: TaskStatus[] = ['failed', 'stopped', 'limit_reached'];
const BUSY = 'Another job is running in this project. Try again once it has finished, or end it.';

type Answer = { kind: 'plan'; plan: JobPlan } | { kind: 'question'; text: string };

/** A step with exactly what a job keeps of it: no budget (no-budgets spec §5), whatever was sent or stored. */
const plain = (s: Pick<JobStep, 'agentId' | 'instructions' | 'checkAfter'>): JobStep => ({ agentId: s.agentId, instructions: s.instructions, checkAfter: s.checkAfter === true });

/** What a job shows (CEO spec §6.1). `planning` and `current` are the statuses of its planning task and current step. */
export function jobStatus(j: Pick<JobRow, 'phase' | 'hold' | 'planError'>, planning: TaskStatus | null, current: TaskStatus | null): JobStatus {
  switch (j.phase) {
    case 'ended':
    case 'done':
    case 'question':
    case 'proposed':
      return j.phase;
    case 'planning':
      if (j.planError !== null) return 'plan_failed';
      return planning !== null && RESUMABLE_STATUSES.includes(planning) ? 'stopped' : 'planning';
    case 'approved':
      if (j.hold !== null) return 'held';
      if (current === null) return 'queued';
      return RESUMABLE_STATUSES.includes(current) ? 'stopped' : 'running';
  }
}

/**
 * Jobs (CEO spec §5, §6): the CEO plans, the owner approves, and the steps run one after another through the scheduler.
 * It hears every job task's `task.updated` and acts once the event has reached every listener.
 */
export class Jobs {
  private readonly now: () => Date;
  private readonly unsubscribe: () => void;
  private stopped = false;

  constructor(
    private d: {
      store: Store;
      scheduler: TaskScheduler;
      team: Team;
      projects: Projects;
      events: EventBus;
      roster: RosterLike;
      now?: () => Date;
    },
  ) {
    this.now = d.now ?? (() => new Date());
    this.unsubscribe = d.events.subscribe((e) => {
      if (e.type !== 'task.updated' || e.task.jobId == null) return;
      const taskId = e.task.id;
      setImmediate(() => {
        if (this.stopped) return;
        try {
          this.onTask(taskId);
        } catch (err) {
          console.error('Jobs: acting on a task failed:', err);
        }
      });
    });
  }

  /** Stops listening (shutdown, tests). */
  stop(): void {
    this.stopped = true;
    this.unsubscribe();
  }

  // ---- reading ----

  private get(id: number): JobRow {
    const row = this.d.store.jobs.get(id);
    if (!row) throw new NotFoundError('Job not found');
    return row;
  }

  /** A job's steps as stored. One approved by 0.3.0 still carries a budget for each step: it's left behind here. */
  private steps(job: JobRow): JobStep[] {
    return job.stepsJson === null ? [] : (JSON.parse(job.stepsJson) as JobStep[]).map(plain);
  }

  /** The CEO's answer as stored. A plan made by 0.3.0 still carries budgets: they're left behind here too. */
  private answer(job: JobRow): Answer | null {
    if (job.planJson === null) return null;
    const answer = JSON.parse(job.planJson) as Answer;
    return answer.kind === 'plan' ? { kind: 'plan', plan: { ...answer.plan, steps: answer.plan.steps.map(plain) } } : answer;
  }

  private planningTask(jobId: number): TaskRow | undefined {
    return this.d.store.tasks.list({ jobId }).filter((t) => t.jobStep === null).at(-1);
  }

  /** The newest task of each started step, by index. */
  private stepTasks(jobId: number): Map<number, TaskRow> {
    const m = new Map<number, TaskRow>();
    for (const t of this.d.store.tasks.list({ jobId })) if (t.jobStep !== null) m.set(t.jobStep, t);
    return m;
  }

  private current(jobId: number): { index: number; task: TaskRow } | null {
    const tasks = this.stepTasks(jobId);
    if (tasks.size === 0) return null;
    const index = Math.max(...tasks.keys());
    return { index, task: tasks.get(index)! };
  }

  view(id: number): Job {
    const { store } = this.d;
    const job = this.get(id);
    const all = store.tasks.list({ jobId: id });
    const planning = all.filter((t) => t.jobStep === null).at(-1) ?? null;
    const byStep = this.stepTasks(id);
    const cur = this.current(id);
    const answer = this.answer(job);
    return {
      id: job.id,
      projectId: job.projectId,
      text: job.text,
      automationRunId: job.automationRunId,
      phase: job.phase,
      status: jobStatus(job, planning?.status ?? null, cur?.task.status ?? null),
      hold: job.hold,
      plan: answer?.kind === 'plan' ? answer.plan : null,
      question: answer?.kind === 'question' && job.phase === 'question' ? answer.text : null,
      planError: job.planError,
      steps: this.steps(job).map((s, i) => {
        const t = byStep.get(i);
        return {
          ...s,
          taskId: t?.id ?? null,
          status: t?.status ?? null,
          costUsd: t?.costUsd ?? 0,
          result: t && !LIVE.includes(t.status) ? store.events.lastSaid(t.id) : null,
        };
      }),
      currentStep: cur?.index ?? null,
      planningTaskId: planning?.id ?? null,
      costUsd: Math.round(all.reduce((sum, t) => sum + t.costUsd, 0) * 1e6) / 1e6,
      createdAt: job.createdAt,
      approvedAt: job.approvedAt,
      endedAt: job.endedAt,
    };
  }

  /** CEO jobs, newest first, a page at a time. */
  list(o: { beforeId?: number }): Job[] {
    return this.d.store.jobs.list({ ceo: true, limit: JOBS_PAGE, ...(o.beforeId !== undefined ? { beforeId: o.beforeId } : {}) }).map((j) => this.view(j.id));
  }

  /** Every job not done or ended, and the newest finished CEO jobs (CEO spec §9.1). */
  snapshot(): Job[] {
    const { jobs } = this.d.store;
    const rows = [
      ...jobs.list({ phases: ['planning', 'question', 'proposed', 'approved'] }),
      ...jobs.list({ phases: ['done', 'ended'], ceo: true, limit: JOBS_RECENT }),
    ];
    return rows.sort((a, b) => b.id - a.id).map((j) => this.view(j.id));
  }

  private changed(id: number): void {
    this.d.events.emit({ type: 'job.updated', job: this.view(id) });
  }

  /**
   * A multi-step automation's run (CEO spec §8): an approved job with the automation's steps and no CEO, started when
   * its project is free. Once per run: a second call, after a restart say, does nothing.
   */
  startPipeline(run: AutomationRunRow, steps: AutomationStep[]): void {
    const { store } = this.d;
    if (store.jobs.list({ automationRunId: run.id }).length > 0) return;
    const at = this.now().toISOString();
    const job = store.jobs.insert({
      projectId: steps[0]!.projectId, text: null, automationRunId: run.id, phase: 'approved', planJson: null, planError: null,
      stepsJson: JSON.stringify(this.lastNoCheck(steps.map(plain))),
      hold: null, autoReplied: false, createdAt: at, approvedAt: at, endedAt: null,
    });
    this.startNext(job.projectId);
    this.changed(job.id);
  }

  /** Whether a job of one of the automation's runs is still going: waiting for its turn, running, or held for a check (§6.1). */
  pipelineGoing(automationId: number): boolean {
    const { store } = this.d;
    return store.jobs.list({ phases: ['approved'] }).some((j) => {
      if (j.automationRunId === null || store.automationRuns.get(j.automationRunId)?.automationId !== automationId) return false;
      const cur = this.current(j.id);
      if (j.hold !== null) return j.hold === 'check';
      // An interrupted step keeps its place, as a one-step run's interrupted task does.
      return cur === null || !RELEASES.includes(cur.task.status);
    });
  }

  /**
   * Ends the open jobs of the automation's runs (but `exceptRunId`'s) that aren't going: stopped, or held other than for
   * a check. A newer run, or deleting the automation, replaces them.
   */
  endStale(automationId: number, exceptRunId?: number): void {
    const { store } = this.d;
    for (const j of store.jobs.list({ phases: ['approved'] })) {
      if (j.automationRunId === null || j.automationRunId === exceptRunId) continue;
      if (store.automationRuns.get(j.automationRunId)?.automationId !== automationId) continue;
      const cur = this.current(j.id);
      const stale = j.hold !== null ? j.hold !== 'check' : cur !== null && RELEASES.includes(cur.task.status);
      if (stale) this.end(j.id);
    }
  }

  /** The run's job, if it has one. */
  ofRun(runId: number): Job | null {
    const row = this.d.store.jobs.list({ automationRunId: runId })[0];
    return row ? this.view(row.id) : null;
  }

  /**
   * Turning an automation off (CEO spec §8): ends the run's job while its first step hasn't started. True when the run
   * has a job, whatever became of it.
   */
  endUnstarted(runId: number): boolean {
    const row = this.d.store.jobs.list({ automationRunId: runId })[0];
    if (!row) return false;
    if (row.phase !== 'approved') return true;
    const cur = this.current(row.id);
    if (cur === null || (cur.index === 0 && cur.task.startedAt === null && LIVE.includes(cur.task.status))) this.end(row.id);
    return true;
  }

  /** The hired agents the CEO can plan with: not the CEO, not fired. */
  private teamLines(): TeamLine[] {
    const departments = this.d.team.departments();
    return this.d.store.agents.list().filter((a) => !isCeo(a)).map((a) => {
      const card = this.d.roster.get(a.rosterSlug);
      const department = a.division === LOBBY_DIVISION ? 'Lobby' : departments.find((x) => x.division === a.division)?.label ?? a.division;
      const role = card ? (card.description.trim() ? `${card.name}: ${card.description.trim()}` : card.name) : 'Agent';
      return { id: a.id, nickname: a.nickname, department, role, provider: asProvider(a.provider) };
    });
  }

  private briefing(): string {
    return buildCeoBriefing(this.teamLines());
  }

  // ---- planning (CEO spec §5) ----

  create(b: CreateJobBody): Job {
    const { store, scheduler } = this.d;
    const project = this.d.projects.get(b.projectId);
    if (!project.folderExists) throw new ConflictError('Project folder not found');
    const ceo = this.d.team.ceo();
    const text = b.text.trim();
    const id = store.transaction(() => {
      const job = store.jobs.insert({
        projectId: project.id, text, automationRunId: null, phase: 'planning', planJson: null, planError: null, stepsJson: null,
        hold: null, autoReplied: false, createdAt: this.now().toISOString(), approvedAt: null, endedAt: null,
      });
      scheduler.create({ agentId: ceo.id, projectId: project.id, instructions: text }, { jobId: job.id, handover: this.briefing() });
      return job.id;
    });
    this.changed(id);
    return this.view(id);
  }

  /** The owner answers the CEO's question, asks for changes to its plan, or asks again after an unreadable one. */
  reply(id: number, text: string): Job {
    const job = this.get(id);
    const planning = this.planningTask(id);
    if (!planning || !['planning', 'question', 'proposed'].includes(job.phase)) throw new ConflictError('The CEO has finished planning this job.');
    if (!REPLYABLE_STATUSES.includes(planning.status)) throw new ConflictError('The CEO is still working on it.');
    // beforeRequeue puts the job back to planning.
    this.d.scheduler.reply(planning.id, text.trim(), { hidden: `The team and the rules as they are now:\n\n${this.briefing()}` });
    this.changed(id);
    return this.view(id);
  }

  /** Reads the CEO's finished answer once: a plan, a question, or one automatic reply about what was wrong. */
  private readPlan(job: JobRow, t: TaskRow): void {
    if (job.phase !== 'planning' || t.status !== 'done' || job.planError !== null) return;
    const { store } = this.d;
    const answer = parsePlan(store.events.lastSaid(t.id), this.teamLines());
    if (answer.kind !== 'error') {
      store.jobs.update(job.id, { phase: answer.kind === 'plan' ? 'proposed' : 'question', planJson: JSON.stringify(answer) });
      return;
    }
    if (job.autoReplied) {
      store.jobs.update(job.id, { planError: answer.error });
      return;
    }
    store.jobs.update(job.id, { autoReplied: true });
    try {
      this.d.scheduler.reply(t.id, `The app couldn't read your answer: ${answer.error}`);
    } catch {
      store.jobs.update(job.id, { planError: answer.error });
    }
  }

  // ---- running (CEO spec §6) ----

  /** Every step's agent is hired, not fired, and not the CEO. The last step never asks for a check. */
  private checkSteps(steps: JobStep[]): JobStep[] {
    const out = steps.map((s) => {
      const agent = this.d.store.agents.get(s.agentId);
      if (!agent) throw new NotFoundError('Agent not found');
      if (agent.firedAt !== null) throw new ConflictError(FIRED_MESSAGE);
      if (isCeo(agent)) throw new ConflictError('The CEO only plans: pick another agent for this step.');
      return { agentId: s.agentId, instructions: s.instructions.trim(), checkAfter: s.checkAfter === true };
    });
    if (out.length > JOB_STEPS_MAX) throw new ValidationError(`A job has at most ${JOB_STEPS_MAX} steps.`);
    return out;
  }

  private lastNoCheck(steps: JobStep[]): JobStep[] {
    return steps.map((s, i) => (i === steps.length - 1 ? { ...s, checkAfter: false } : s));
  }

  approve(id: number, steps: JobStep[]): Job {
    const job = this.get(id);
    if (job.phase !== 'proposed') throw new ConflictError("There's no plan to approve.");
    const checked = this.lastNoCheck(this.checkSteps(steps));
    if (!this.d.projects.get(job.projectId).folderExists) throw new ConflictError('Project folder not found');
    this.d.store.jobs.update(id, { phase: 'approved', stepsJson: JSON.stringify(checked), approvedAt: this.now().toISOString(), hold: null });
    this.startNext(job.projectId);
    this.changed(id);
    return this.view(id);
  }

  /** Changes the steps not started yet while the job is held (CEO spec §6.4). The hold stays. */
  editSteps(id: number, steps: JobStep[]): Job {
    const job = this.get(id);
    if (job.phase !== 'approved' || job.hold === null) throw new ConflictError('Steps can only change while the job waits between steps.');
    this.replaceRest(job, steps);
    this.changed(id);
    return this.view(id);
  }

  private replaceRest(job: JobRow, steps: JobStep[]): JobRow {
    // Only the new steps are checked: a step that already ran keeps its agent, even one who has left since.
    const started = this.steps(job).slice(0, (this.current(job.id)?.index ?? -1) + 1);
    if (started.length + steps.length > JOB_STEPS_MAX) throw new ValidationError(`A job has at most ${JOB_STEPS_MAX} steps.`);
    const all = this.lastNoCheck([...started, ...this.checkSteps(steps)]);
    return this.d.store.jobs.update(job.id, { stepsJson: JSON.stringify(all) });
  }

  continue(id: number, steps?: JobStep[]): Job {
    let job = this.get(id);
    if (job.phase !== 'approved' || job.hold === null) throw new ConflictError("This job isn't waiting for you.");
    if (steps) job = this.replaceRest(job, steps);
    const next = (this.current(id)?.index ?? -1) + 1;
    if (next >= this.steps(job).length) throw new ConflictError("The last step couldn't go on. Retry it, or end the job.");
    if (this.busyByOthers(job)) throw new ConflictError(BUSY);
    job = this.d.store.jobs.update(id, { hold: null });
    this.startStep(job, next);
    this.changed(id);
    return this.view(id);
  }

  end(id: number): Job {
    const job = this.get(id);
    if (job.phase === 'done' || job.phase === 'ended') throw new ConflictError('This job has already finished.');
    this.d.store.jobs.update(id, { phase: 'ended', endedAt: this.now().toISOString(), hold: null });
    for (const t of this.d.store.tasks.list({ jobId: id, statuses: LIVE })) this.d.scheduler.stop(t.id);
    this.startNext(job.projectId);
    this.changed(id);
    return this.view(id);
  }

  /**
   * Called by the scheduler before the owner's Retry, Resume or Reply requeues a task (CEO spec §6.4). A planning task
   * puts its job back to planning. A step may not run while another job runs in its folder; the current one clears a hold.
   */
  beforeRequeue(row: TaskRow): void {
    if (row.jobId === null) return;
    const job = this.d.store.jobs.get(row.jobId);
    if (!job) return;
    if (row.jobStep === null) {
      if (job.phase === 'question' || job.phase === 'proposed' || (job.phase === 'planning' && job.planError !== null)) {
        this.d.store.jobs.update(job.id, { phase: 'planning', planError: null, autoReplied: false });
      }
      return;
    }
    // Even a finished or ended job's step may not run beside another job's in the same folder.
    if (this.busyByOthers(job)) throw new ConflictError(BUSY);
    if (job.phase !== 'approved') return;
    if (job.hold !== null && row.jobStep === this.current(job.id)?.index) this.d.store.jobs.update(job.id, { hold: null });
  }

  /** Whether the job keeps its project to itself: running, between steps, held for a check, or interrupted. */
  private holdsProject(job: JobRow): boolean {
    if (job.phase !== 'approved') return false;
    const cur = this.current(job.id);
    if (!cur) return false;
    return job.hold === 'check' || (job.hold === null && !RELEASES.includes(cur.task.status));
  }

  /** Another job holds the folder, or still has a step running in it (an ended one closing, say). */
  private busyByOthers(job: JobRow): boolean {
    const { store } = this.d;
    const others = store.jobs.list({ projectId: job.projectId, phases: ['approved'] }).filter((j) => j.id !== job.id);
    if (others.some((j) => this.holdsProject(j))) return true;
    return store.tasks.list({ projectId: job.projectId, statuses: LIVE }).some((t) => t.jobId !== null && t.jobId !== job.id && t.jobStep !== null);
  }

  /** Starts the oldest approved job waiting in the project, if nothing else runs there (CEO spec §6.1). */
  private startNext(projectId: number): void {
    const { store } = this.d;
    const approved = store.jobs.list({ projectId, phases: ['approved'] });
    if (approved.some((j) => this.holdsProject(j))) return;
    if (store.tasks.list({ projectId, statuses: LIVE }).some((t) => t.jobId !== null && t.jobStep !== null)) return;
    const waiting = approved
      .filter((j) => j.hold === null && this.current(j.id) === null)
      .sort((a, b) => (a.approvedAt ?? '').localeCompare(b.approvedAt ?? '') || a.id - b.id);
    if (waiting[0]) this.startStep(waiting[0], 0);
  }

  private hold(job: JobRow, hold: JobHold): void {
    this.d.store.jobs.update(job.id, { hold });
    // A job held as it starts (startNext started it for another job's task) has no event of its own yet.
    this.changed(job.id);
    if (hold !== 'check') this.startNext(job.projectId);
  }

  /** Creates step `index`'s task, unless a task for it or a later step exists; holds when it can't (CEO spec §6.3). */
  private startStep(job: JobRow, index: number): void {
    const { store } = this.d;
    if (store.tasks.list({ jobId: job.id }).some((t) => t.jobStep !== null && t.jobStep >= index)) return;
    const steps = this.steps(job);
    const step = steps[index];
    if (!step) return;
    const agent = store.agents.get(step.agentId);
    if (!agent || agent.firedAt !== null) return this.hold(job, 'agent_gone');
    if (!this.d.projects.get(job.projectId).folderExists) return this.hold(job, 'folder_missing');
    const byStep = this.stepTasks(job.id);
    const results = steps.slice(0, index).map((_, i) => {
      const t = byStep.get(i);
      return { agent: (t && store.agents.get(t.agentId)?.nickname) ?? 'An agent', message: t ? store.events.lastSaid(t.id) : null };
    });
    const handover = buildHandover({ text: job.text, results, index, total: steps.length });
    // Each step of a scheduled pipeline gets its own 15 minutes and its own automatic resume (CEO spec §8).
    if (job.automationRunId !== null) store.automationRuns.update(job.automationRunId, { resumed: false, unattended: true, asksClosed: false });
    try {
      this.d.scheduler.create(
        { agentId: step.agentId, projectId: job.projectId, instructions: step.instructions },
        { jobId: job.id, jobStep: index, handover, ...(job.automationRunId !== null ? { automationRunId: job.automationRunId } : {}) },
      );
    } catch (err) {
      console.error(`Jobs: step ${index + 1} of job ${job.id} couldn't start:`, err);
      this.hold(job, 'could_not_start');
    }
  }

  /** The current step is done (CEO spec §6.2): hold, finish, or start the next step. */
  private moveOn(job: JobRow, t: TaskRow): void {
    const steps = this.steps(job);
    const index = t.jobStep!;
    if (isBlocked(this.d.store.events.lastSaid(t.id))) return this.hold(job, 'blocked');
    if (index >= steps.length - 1) {
      this.d.store.jobs.update(job.id, { phase: 'done' });
      this.startNext(job.projectId);
      return;
    }
    if (steps[index]!.checkAfter) return this.hold(job, 'check');
    this.startStep(job, index + 1);
  }

  private onTask(taskId: number): void {
    const { store } = this.d;
    const t = store.tasks.get(taskId);
    if (!t || t.jobId === null) return;
    const job = store.jobs.get(t.jobId);
    if (!job) return;
    if (t.jobStep === null) this.readPlan(job, t);
    else if (!LIVE.includes(t.status)) {
      const cur = this.current(job.id);
      if (job.phase === 'approved' && job.hold === null && t.status === 'done' && cur?.index === t.jobStep) this.moveOn(job, t);
      else this.startNext(job.projectId);
    }
    this.changed(job.id);
  }

  /**
   * At start-up, after interrupted tasks are marked (CEO spec §6.5): reads planning answers not yet read, moves on from
   * finished steps, and starts waiting jobs in free projects.
   */
  recover(): void {
    const { store } = this.d;
    for (const job of store.jobs.list({ phases: ['planning'] })) {
      const t = this.planningTask(job.id);
      if (t) this.readPlan(job, t);
      this.changed(job.id);
    }
    const projects = new Set<number>();
    for (const { id } of store.jobs.list({ phases: ['approved'] })) {
      const job = this.get(id);
      projects.add(job.projectId);
      const cur = this.current(id);
      if (job.phase === 'approved' && job.hold === null && cur?.task.status === 'done') this.moveOn(job, cur.task);
    }
    for (const p of projects) this.startNext(p);
    for (const { id } of store.jobs.list({ phases: ['approved', 'done'] }).filter((j) => projects.has(j.projectId))) this.changed(id);
  }
}
