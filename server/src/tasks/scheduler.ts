import { statSync } from 'node:fs';
import {
  ACTIVE_STATUSES, CEO_DIVISION, LOBBY_DIVISION, PROVIDERS, PROVIDER_LABELS, REPLYABLE_STATUSES, REVIEW_NEEDS_CLAUDE, RUNNABLE_PROVIDERS, RESUMABLE_STATUSES, RESUME_PROMPT, TASK_STATUSES,
  formatResetTime, isCeo, type CreateTaskBody, type Provider, type Task, type TaskStatus,
} from '@agent-office/shared';
import type { Approvals } from '../approvals/approvals.js';
import { LIMIT_FALLBACK_MS, RESET_GRACE_MS } from '../claude/limits.js';
import type { PlanUsageStore } from '../claude/plan-usage.js';
import { AppError, ConflictError, NotFoundError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import type { Projects } from '../projects/projects.js';
import { redactSecrets } from '../redact.js';
import { explainError } from '../runner/explain-error.js';
import { buildFirstPrompt, taskInstructions } from '../runner/persona.js';
import { filesNote } from '../automations/files-note.js';
import { reviewNote } from '../reviews/note.js';
import { isReview } from '../reviews/run-pull.js';
import { isOffline } from '../gate/offline.js';
import { buildHandoff, gitChanges } from './handoff.js';
import { isSignInFailure, type RunOutcome, type Runner } from '../runner/runner.js';
import type { Store, TaskRow } from '../store/types.js';
import { asProvider, type Team } from '../team/team.js';

const SNAPSHOT_RECENT = 50;
/** Unfinished tasks: always in the snapshot. A task waiting for the plan resumes by itself, so it is one too. */
/** Tasks that haven't ended. */
export const LIVE: TaskStatus[] = ['queued', 'waiting_for_plan', ...ACTIVE_STATUSES];
const NOT_LIVE = TASK_STATUSES.filter((s) => !LIVE.includes(s));
export const FIRED_MESSAGE = 'This agent has left the team.';
const PREPARING = 'Getting the pull request';
/** setTimeout's longest delay: a later reset re-arms when this one fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Where a review works, for one turn (GitHub trigger spec §7). `skipped`: it isn't needed any more, and its run already says why. */
export type Workplace = { folder: string; release(): Promise<void> } | { skipped: true };

/** Queues agent tasks and runs them through the Runner: a concurrency limit, one task per agent (spec §6.2, §12). */
export class TaskScheduler {
  /** Tasks whose run is in flight (status working or waiting_for_you), by task id -> agent id. */
  private active = new Map<number, number>();
  /** The provider each active run started on: its limit is the one a limited ending sets (spec §5). */
  private activeProvider = new Map<number, Provider>();
  private readonly now: () => Date;
  /** Set by stopAll() at shutdown: nothing new starts again in this process. */
  private halted = false;
  /** Running tasks the owner asked to stop: they end `stopped`. */
  private ownerStops = new Set<number>();
  /** Running tasks stopped by a shutdown: they end `interrupted` (spec §12). */
  private interrupts = new Set<number>();
  /** Running tasks stopped because another run went into paid extra usage: they wait for the plan (R21). */
  private parks = new Set<number>();
  /** Reviews whose folder is being prepared: no agent runs yet, and this stops it. */
  private preparing = new Map<number, AbortController>();
  /** Tasks being moved to another provider (spec §6): no pump starts them until the handoff is ready. */
  private switching = new Set<number>();
  /** Fires a minute after the earliest provider's reset (`limitedUntil`, M1) and starts the work again. At most one. */
  private resetTimer: NodeJS.Timeout | null = null;

  constructor(
    private d: {
      store: Store;
      runner: Runner;
      approvals: Approvals;
      events: EventBus;
      team: Team;
      projects: Projects;
      /** `providerOrder`: where a task falls back when its provider reaches its limit (spec §6); empty: no fallback. */
      settings: () => { concurrency: number; providerOrder: readonly Provider[] };
      /** A provider's work starts only while this is true for it (its sign-in known and good). */
      signedIn: (p: Provider) => boolean;
      /** A run ended with a sign-in failure (`message`, its error): the owner's sign-in should be checked again. */
      onSignInFailed?: (message: string) => void;
      /** Each provider's plan limit: none of its work starts before its `limitedUntil` (spec §6.2, §5). */
      plan: PlanUsageStore;
      /** Before the owner's Reply or Resume requeues a task: may refuse it (throw) or update what the task belongs to. */
      beforeRequeue?: (row: TaskRow) => void;
      /** Prepares the folder a review works in. It rejects when that fails, and with an AbortError once `signal` aborts. */
      workplace?: (task: TaskRow, signal: AbortSignal) => Promise<Workplace>;
      now?: () => Date;
    },
  ) {
    this.now = d.now ?? (() => new Date());
  }

  private get(taskId: number): TaskRow {
    const row = this.d.store.tasks.get(taskId);
    if (!row) throw new NotFoundError('Task not found');
    return row;
  }

  private activeAgent(agentId: number): TaskRow['agentId'] {
    const row = this.d.team.getRow(agentId);
    if (row.firedAt !== null) throw new ConflictError(FIRED_MESSAGE);
    return row.id;
  }

  /**
   * Continue a resumable session, use a stopped handoff that has not run yet, or start from the brief.
   * An owner reply follows the saved context when there is no session. A review that stopped before its agent started
   * still has the prompt the agent never got, such as an earlier reply.
   */
  private promptFor(row: TaskRow, text?: string): string {
    const unsent = isReview(this.d.store, row) && row.nextPrompt !== RESUME_PROMPT ? row.nextPrompt : null;
    if (unsent !== null) return text === undefined ? unsent : `${unsent}\n\n${text}`;
    if (row.sessionId && !this.sessionElsewhere(row)) return text ?? RESUME_PROMPT;
    const pending = row.status === 'stopped' && row.sessionId === null ? row.nextPrompt : null;
    const first = pending ?? buildFirstPrompt(this.d.store.projects.get(row.projectId)?.brief ?? '', this.told(row));
    return text === undefined ? first : `${first}\n\n${text}`;
  }

  /** What the task's agent is asked to do. What its automation run adds is read from the run each time, so it is always there. */
  private told(t: Pick<TaskRow, 'instructions' | 'automationRunId' | 'handover' | 'jobStep'>): string {
    const run = t.automationRunId === null ? undefined : this.d.store.automationRuns.get(t.automationRunId);
    const review = run ? reviewNote(run) : null;
    return review ? taskInstructions(t, review, true) : taskInstructions(t, run ? filesNote(run, t.jobStep) : null);
  }

  /** Starts waiting and queued tasks. Call when concurrency rises or the Claude sign-in turns up. */
  kick(): void {
    this.pump(true);
  }

  view(taskId: number): Task {
    const { nextPrompt: _n, sessionCostUsd: _s, sessionProvider: _p, handover: _h, budgetUsd: _b, stepsUsed: _u, runProvider, ...rest } = this.get(taskId);
    return { ...rest, currentAction: this.preparing.has(taskId) ? PREPARING : this.d.runner.currentAction(taskId), runningOn: runProvider ?? null };
  }

  /** `automated`: only tasks an automation started, or only the owner's own. */
  list(o: { projectId?: number; agentId?: number; automated?: boolean } = {}): Task[] {
    return this.d.store.tasks.list(o).map((t) => this.view(t.id));
  }

  /**
   * All queued and running tasks, the 50 newest others the owner gave, and each automation's newest one, newest first.
   * However often automations run, they never push the owner's own tasks out.
   */
  snapshotTasks(): Task[] {
    const { store } = this.d;
    const rows = [
      ...store.tasks.list({ statuses: LIVE }),
      ...store.tasks.list({ statuses: NOT_LIVE, automated: false, limit: SNAPSHOT_RECENT }),
      ...store.automations.list().flatMap((a) => store.automationRuns.latestTask(a.id) ?? []),
    ];
    return [...new Map(rows.map((r) => [r.id, r])).values()].sort((a, b) => b.id - a.id).map((r) => this.view(r.id));
  }

  todaySpendUsd(): number {
    const n = this.now();
    return this.d.store.events.sumFinishedCostSince(new Date(n.getFullYear(), n.getMonth(), n.getDate()).toISOString());
  }

  /**
   * `automationRunId`: the automation run this task is for; left out for the owner's own tasks. `jobId`, `jobStep` and
   * `handover`: the job it is for, its step (none for the CEO's planning task) and what it hears about the job.
   */
  create(b: CreateTaskBody, o: { automationRunId?: number; jobId?: number; jobStep?: number; handover?: string } = {}): Task {
    const { store } = this.d;
    const agentId = this.activeAgent(b.agentId);
    if (isCeo(this.d.team.getRow(agentId)) && o.jobId === undefined) throw new ConflictError('Give the CEO a job instead.');
    const project = this.d.projects.get(b.projectId);
    const automationRunId = o.automationRunId ?? null;
    if (!project.folderExists && !isReview(store, { automationRunId })) throw new ConflictError('Project folder not found');
    const handover = o.handover ?? null;
    const row = store.tasks.insert({
      projectId: project.id, agentId, instructions: b.instructions, status: 'queued',
      // The budget column is unused but NOT NULL, so every task writes 0 (no-budgets spec §7).
      budgetUsd: 0, costUsd: 0, sessionId: null, error: null,
      createdAt: this.now().toISOString(), startedAt: null, finishedAt: null,
      automationRunId, jobId: o.jobId ?? null, jobStep: o.jobStep ?? null, handover,
      nextPrompt: buildFirstPrompt(project.brief, this.told({ instructions: b.instructions, automationRunId, handover, jobStep: o.jobStep ?? null })),
    });
    this.changed(row.id);
    this.pump();
    return this.view(row.id);
  }

  /** `hidden`: added to the agent's prompt after the owner's words, but not to the activity (the CEO's team list). */
  reply(taskId: number, text: string, o: { hidden?: string } = {}): Task {
    const row = this.get(taskId);
    this.activeAgent(row.agentId);
    if (!REPLYABLE_STATUSES.includes(row.status)) throw new ConflictError('Task is still running');
    this.d.beforeRequeue?.(row);
    return this.requeue(row, this.promptFor(row, o.hidden ? `${text}\n\n${o.hidden}` : text), {}, text);
  }

  /** Continuing starts the step limit again, so nothing has to be added first (no-budgets spec §3). */
  resume(taskId: number): Task {
    const row = this.get(taskId);
    if (!RESUMABLE_STATUSES.includes(row.status)) throw new ConflictError('Task cannot be resumed from its current state');
    this.activeAgent(row.agentId);
    this.d.beforeRequeue?.(row);
    return this.requeue(row, this.promptFor(row), {});
  }

  private requeue(row: TaskRow, nextPrompt: string, patch: Partial<TaskRow>, reply?: string): Task {
    this.d.store.tasks.update(row.id, { ...patch, status: 'queued', nextPrompt, error: null, finishedAt: null, stepsUsed: 0 });
    // Record the owner's words before clients see the queue change or a handoff reads the history.
    if (reply !== undefined) {
      const event = this.d.store.events.append(row.id, 'replied', reply, undefined, this.now().toISOString());
      this.d.events.emit({ type: 'task.event', event });
    }
    this.changed(row.id);
    this.pump();
    return this.view(row.id);
  }

  /** The owner's Stop. It wins over a shutdown's stop and over a stop for extra usage. */
  stop(taskId: number): Task {
    const row = this.get(taskId);
    // A task waiting for the plan has no run: like a queued one, it just never starts.
    if (row.status === 'queued' || row.status === 'waiting_for_plan') {
      // Both directions of a handoff clear the session. Replies can follow the provider event before dispatch.
      const pendingHandoff = row.status === 'queued' && row.sessionId === null && row.nextPrompt !== null
        && this.d.store.events.list(taskId).findLast((e) => e.kind !== 'replied')?.kind === 'provider';
      const nextPrompt = pendingHandoff || isReview(this.d.store, row) ? row.nextPrompt : null;
      this.d.store.tasks.update(taskId, { status: 'stopped', nextPrompt, finishedAt: this.now().toISOString() });
      this.changed(taskId);
    } else if (this.active.has(taskId)) {
      if (!this.interrupts.has(taskId)) this.ownerStops.add(taskId);
      this.halt(taskId);
    }
    return this.view(taskId);
  }

  /** A review whose folder is being prepared: it is working, but no agent has started. */
  isPreparing(taskId: number): boolean {
    return this.preparing.has(taskId);
  }

  /** Stops a running task's agent, or the preparing of its folder. */
  private halt(taskId: number): void {
    this.preparing.get(taskId)?.abort();
    this.d.runner.stop(taskId);
  }

  /** Number of tasks whose run is in flight. */
  activeCount(): number {
    return this.active.size;
  }

  /**
   * Shutdown: aborts every running task (they end `interrupted`, unless the owner already pressed Stop) and never
   * starts another one. Queued tasks stay queued, and waiting ones waiting, for the next start.
   */
  stopAll(): void {
    this.halted = true;
    this.clearResetTimer();
    for (const taskId of [...this.active.keys()]) {
      if (!this.ownerStops.has(taskId)) this.interrupts.add(taskId);
      this.halt(taskId);
    }
  }

  /**
   * After a restart nothing is running: working tasks become interrupted, stale approvals are cancelled. Tasks waiting
   * for the plan stay waiting: they resume at the saved `limitedUntil` (Review Focus 2). It starts nothing: the first
   * sign-in check (started by main.ts once the server is listening) kicks the queue, so no agent runs if the server fails to start.
   */
  recoverOnStartup(): void {
    const { store } = this.d;
    for (const t of store.tasks.list({ statuses: ACTIVE_STATUSES })) {
      store.tasks.update(t.id, { status: 'interrupted', finishedAt: this.now().toISOString() });
      this.changed(t.id);
    }
    // A limit handoff has already booked its cost but has no next prompt until the git read completes.
    // Leave that marker intact until provider checks run after listen, even across another restart.
    for (const t of store.tasks.list({ statuses: ['waiting_for_plan'] })) {
      if (t.nextPrompt !== null) continue;
      const from = this.providerOf(t);
      if (!this.planLimited(from)) continue;
      const until = this.d.plan.limitedUntil(from)!;
      const last = store.events.list(t.id, { limit: 1 })[0];
      const resetsAt = (last?.detail as { resetsAt?: string } | null)?.resetsAt;
      if (last?.kind === 'waiting' && resetsAt === until.toISOString() && last.summary.startsWith(`Waiting for your ${PROVIDER_LABELS[from]} plan`)) continue;
      this.recordWait(t.id, until, from);
    }
    this.d.approvals.cancelAllPending();
  }

  onPendingChanged(taskId: number, pending: number): void {
    if (!this.active.has(taskId)) return;
    const row = this.d.store.tasks.get(taskId);
    if (!row) return;
    const next: TaskStatus | null = pending > 0 && row.status === 'working' ? 'waiting_for_you' : pending <= 0 && row.status === 'waiting_for_you' ? 'working' : null;
    if (!next) return;
    this.d.store.tasks.update(taskId, { status: next });
    this.changed(taskId);
  }

  private changed(taskId: number): void {
    this.d.events.emit({ type: 'task.updated', task: this.view(taskId) });
  }

  private clearResetTimer(): void {
    if (this.resetTimer) clearTimeout(this.resetTimer);
    this.resetTimer = null;
  }

  /**
   * True while the provider's limit holds, which is until a minute after its reset (M1: a clock a little ahead of the
   * provider's must not meet the same limit again). A limit already past is cleared.
   */
  private planLimited(p: Provider): boolean {
    const until = this.d.plan.limitedUntil(p);
    if (!until) return false;
    if (until.getTime() + RESET_GRACE_MS - this.now().getTime() <= 0) {
      this.d.plan.clearLimit(p);
      return false;
    }
    return true;
  }

  /** The one timer: a minute after the earliest reset among the limited providers, it starts the work again by itself. */
  private armResetTimer(limited: Provider[]): void {
    this.clearResetTimer();
    const waits = limited.map((p) => this.d.plan.limitedUntil(p)!.getTime() + RESET_GRACE_MS - this.now().getTime());
    if (waits.length === 0) return;
    this.resetTimer = setTimeout(() => {
      this.resetTimer = null;
      try {
        this.pump();
      } catch (err) {
        console.error('TaskScheduler: pump at the plan reset failed:', err);
      }
    }, Math.min(Math.min(...waits), MAX_TIMER_MS));
    this.resetTimer.unref(); // the timer alone never keeps the process alive
  }

  /** The task's saved session is another provider's than its agent's now: the runner starts it fresh (Review Focus 1). */
  private sessionElsewhere(t: TaskRow): boolean {
    return t.sessionId !== null && (t.sessionProvider ?? 'claude') !== this.providerOf(t);
  }

  /**
   * The provider the task runs on: its fallback while it has one, else its agent's (spec §6). A review only ever runs
   * on Claude: on an agent that was switched away from it, it ends at once instead (GitHub trigger spec §9).
   */
  private providerOf(t: TaskRow): Provider {
    if (isReview(this.d.store, t)) return 'claude';
    return asProvider(t.runProvider ?? this.ownProvider(t));
  }

  private ownProvider(t: TaskRow): Provider {
    return asProvider(this.d.store.agents.get(t.agentId)?.provider ?? 'claude');
  }

  /** Whether new work may start on `p` now: it can run, is signed in, and is not at its limit. */
  private available(p: Provider): boolean {
    return RUNNABLE_PROVIDERS.includes(p) && this.d.signedIn(p) && !this.planLimited(p);
  }

  /** The first provider in the owner's order, other than `from`, that is available now (spec §6); null if none. */
  private nextProvider(from: Provider): Provider | null {
    return this.d.settings().providerOrder.find((p) => p !== from && this.available(p)) ?? null;
  }

  /**
   * Moves a task between providers (spec §6): its next run starts on `to` from a handoff prompt, with no session (a
   * conversation can't move between companies). Async, for the folder's git summary; the task is in `switching` until
   * then, so no pump starts it. Gives up if the task left the queue meanwhile (the owner stopped it, say).
   */
  private async switchProvider(taskId: number, from: Provider, to: Provider, why: 'limit' | 'back'): Promise<void> {
    const { store, events } = this.d;
    this.switching.add(taskId);
    try {
      const before = store.tasks.get(taskId);
      const project = before && store.projects.get(before.projectId);
      if (!before || !project) return;
      // Files from someone else can set up commands for git to run, so git isn't run where they may have (file triggers spec §8.1).
      const changes = isOffline(store, before) ? null : await gitChanges(project.folderPath);
      const row = store.tasks.get(taskId);
      if (!row || this.active.has(taskId) || !(['queued', 'waiting_for_plan'] as TaskStatus[]).includes(row.status)) return;
      const own = this.ownProvider(row);
      // Sign-in, limits or the agent's provider may have changed during the git read.
      // Keep the fallback session intact so the next pump can still run the queued step.
      if (why === 'back' && (to !== own || !this.available(to))) return;
      const prompt = buildHandoff({
        instructions: this.told(row), brief: project.brief ?? '', events: store.events.list(taskId), changes, from, to, why,
      });
      store.tasks.update(taskId, {
        status: 'queued', runProvider: to === own ? null : to, sessionId: null, sessionProvider: null, sessionCostUsd: 0, nextPrompt: prompt, error: null,
      });
      const summary = to === own ? `Back on ${PROVIDER_LABELS[to]}` : `Continued on ${PROVIDER_LABELS[to]} (${PROVIDER_LABELS[from]} reached its limit)`;
      const event = store.events.append(taskId, 'provider', summary, { from, to }, this.now().toISOString());
      events.emit({ type: 'task.event', event });
      this.changed(taskId);
    } catch (err) {
      console.error('TaskScheduler: moving a task to another provider failed:', err);
    } finally {
      this.switching.delete(taskId);
      try {
        this.pump();
      } catch (err) {
        console.error('TaskScheduler: pump failed:', err);
      }
    }
  }

  /**
   * Starts work while there is capacity: tasks waiting for the plan first, oldest first, then the queue. A provider's
   * work starts only while it is signed in and before none of its limits (spec §6.2, §5): one provider's limit or
   * sign-in never holds another's work (Review Focus 2). Synchronous, so a task is marked active before another pump.
   */
  private pump(retryHandoffs = false): void {
    const { store } = this.d;
    if (this.halted) return;
    const limited = PROVIDERS.filter((p) => this.planLimited(p));
    this.armResetTimer(limited);
    // A task that fell back goes back to its agent's provider for its next step once that is available (spec §6).
    // Only tasks waiting to start: a working run is never interrupted.
    for (const t of store.tasks.list({ statuses: ['queued', 'waiting_for_plan'] })) {
      if (this.active.has(t.id) || this.switching.has(t.id)) continue;
      // Only retry on an external kick. The pump in switchProvider's finally must not spin on a failed read.
      if (retryHandoffs && t.status === 'waiting_for_plan' && t.nextPrompt === null && !isReview(store, t)) {
        const from = this.providerOf(t);
        const to = limited.includes(from) ? this.nextProvider(from) : null;
        if (to) {
          void this.switchProvider(t.id, from, to, 'limit');
          continue;
        }
      }
      if (t.runProvider === null) continue;
      const own = this.ownProvider(t);
      if (own !== t.runProvider && this.available(own)) void this.switchProvider(t.id, asProvider(t.runProvider), own, 'back');
    }
    for (;;) {
      if (this.halted || this.active.size >= this.d.settings().concurrency) return;
      const busy = new Set(this.active.values());
      const free = (t: TaskRow) => {
        if (busy.has(t.agentId) || this.switching.has(t.id)) return false;
        const p = this.providerOf(t);
        return !limited.includes(p) && this.d.signedIn(p);
      };
      const next = store.tasks.list({ statuses: ['waiting_for_plan'] }).find(free) ?? store.tasks.list({ statuses: ['queued'] }).find(free);
      if (!next) return;
      const project = store.projects.get(next.projectId);
      const review = isReview(store, next);
      if (!project || (!review && !isDir(project.folderPath))) {
        store.tasks.update(next.id, { status: 'failed', error: 'Project folder not found.', nextPrompt: null, finishedAt: this.now().toISOString() });
        this.changed(next.id);
        continue;
      }
      const agent = store.agents.get(next.agentId);
      if (!agent || agent.firedAt !== null) {
        store.tasks.update(next.id, { status: 'failed', error: FIRED_MESSAGE, nextPrompt: null, finishedAt: this.now().toISOString() });
        this.changed(next.id);
        continue;
      }
      const started = store.tasks.update(next.id, {
        status: 'working', startedAt: this.now().toISOString(),
        ...(review ? {} : { nextPrompt: null }), // a review's agent starts later, and may not start at all
      });
      this.active.set(next.id, next.agentId);
      this.activeProvider.set(next.id, this.providerOf(next));
      this.changed(next.id);
      // A prompt saved to continue a session the agent's provider can't resume would reach it with no brief: start over.
      const saved = next.nextPrompt === RESUME_PROMPT ? undefined : (next.nextPrompt ?? undefined);
      const prompt = this.sessionElsewhere(next) ? this.promptFor(next, saved) : (next.nextPrompt ?? this.promptFor(next));
      this.start(started, prompt);
    }
  }

  private departmentLabel(division: string): string {
    if (division === LOBBY_DIVISION) return 'Lobby';
    if (division === CEO_DIVISION) return 'Executive';
    return this.d.team.departments().find((x) => x.division === division)?.label ?? division;
  }

  private start(task: TaskRow, prompt: string): void {
    void (async () => {
      let outcome: RunOutcome;
      try {
        const agent = this.d.team.getRow(task.agentId);
        const project = this.d.store.projects.get(task.projectId);
        if (!project) throw new NotFoundError('Project not found');
        const run = (p: typeof project): Promise<RunOutcome> =>
          this.d.runner.run({ task, agent, project: p, departmentLabel: this.departmentLabel(agent.division), prompt });
        outcome = isReview(this.d.store, task)
          ? await this.inItsFolder(task, agent.provider, (folderPath) => run({ ...project, folderPath }))
          : await run(project);
      } catch (err) {
        const text = explainError(err) || 'The agent stopped with an unexpected error.';
        outcome = { status: 'failed', costUsd: 0, error: redactSecrets(text) };
      }
      this.finish(task.id, outcome);
    })();
  }

  /** Prepares a review's folder, runs its agent there, and gives the folder back before the task ends. */
  private async inItsFolder(task: TaskRow, provider: string, run: (folder: string) => Promise<RunOutcome>): Promise<RunOutcome> {
    const stopped: RunOutcome = { status: 'stopped', costUsd: 0, error: null };
    const failed = (error: string): RunOutcome => ({ status: 'failed', costUsd: 0, error });
    if (asProvider(provider) !== 'claude') return failed(REVIEW_NEEDS_CLAUDE);
    if (!this.d.workplace) return failed("Reviews can't run here.");
    const stop = new AbortController();
    this.preparing.set(task.id, stop);
    let place: Workplace;
    try {
      this.changed(task.id);
      place = await this.d.workplace(task, stop.signal);
    } catch (err) {
      if (stop.signal.aborted) return stopped;
      return failed(redactSecrets(err instanceof AppError ? err.message : `The pull request couldn't be prepared: ${err instanceof Error ? err.message : String(err)}`));
    } finally {
      this.preparing.delete(task.id);
    }
    if ('skipped' in place) return stopped;
    try {
      if (stop.signal.aborted) return stopped;
      this.d.store.tasks.update(task.id, { nextPrompt: null }); // the agent gets it now
      this.changed(task.id);
      return await run(place.folder);
    } finally {
      await place.release().catch((err: unknown) => console.error("TaskScheduler: a review's folder could not be deleted:", err));
    }
  }

  /** The run reached the plan's limit: the task waits, keeping its session, to resume by itself at `until` (spec §6.2). */
  private wait(row: TaskRow, costUsd: number, until: Date, provider: Provider): void {
    const { store } = this.d;
    store.tasks.update(row.id, {
      status: 'waiting_for_plan', costUsd: row.costUsd + costUsd, error: null, nextPrompt: this.promptFor(row), finishedAt: null,
    });
    this.changed(row.id);
    this.recordWait(row.id, until, provider);
  }

  private recordWait(taskId: number, until: Date, provider: Provider): void {
    const { store, events } = this.d;
    // P9: written after the limit is set, so it names the reset actually in force.
    const summary = `Waiting for your ${PROVIDER_LABELS[provider]} plan · resets ${formatResetTime(until, this.now())}`;
    const event = store.events.append(taskId, 'waiting', summary, { resetsAt: until.toISOString() }, this.now().toISOString());
    events.emit({ type: 'task.event', event });
  }

  /**
   * R21: paid extra usage has started, so the next request of every other run would be paid. Each one stops at once
   * and waits for the plan like a limited run (`finish` turns its stop into waiting), to resume first after the reset.
   */
  private parkOthers(provider: Provider): void {
    for (const taskId of this.active.keys()) {
      if ((this.activeProvider.get(taskId) ?? 'claude') !== provider) continue; // another plan: not paid extra usage
      this.parks.add(taskId);
      this.halt(taskId);
    }
  }

  private finish(taskId: number, run: RunOutcome): void {
    this.active.delete(taskId);
    const provider = this.activeProvider.get(taskId) ?? 'claude';
    this.activeProvider.delete(taskId);
    const interrupted = this.interrupts.delete(taskId);
    const ownerStopped = this.ownerStops.delete(taskId);
    const parked = this.parks.delete(taskId);
    // The owner's Stop wins over a limit reached while the run was closing; the limit still holds for everyone.
    let settled: RunOutcome = run.status === 'waiting_for_plan' && ownerStopped ? { ...run, status: 'stopped' } : run;
    // A run stopped for another run's extra usage waits for the plan (not interrupted by a shutdown that came after),
    // unless the owner pressed Stop.
    if (parked && !ownerStopped && settled.status === 'stopped') settled = { ...settled, status: 'waiting_for_plan' };
    const outcome: Omit<RunOutcome, 'status'> & { status: RunOutcome['status'] | 'interrupted' } = interrupted && settled.status === 'stopped' ? { ...settled, status: 'interrupted' } : settled;
    try {
      const row = this.d.store.tasks.get(taskId);
      const fallback = (): Date => new Date(this.now().getTime() + LIMIT_FALLBACK_MS);
      // A limit the run reached holds for every task, whatever this one ends as. The pump below arms its reset timer.
      // A run stopped for extra usage waits for the limit already in force.
      const until = run.status === 'waiting_for_plan'
        ? this.d.plan.limit(run.resetsAt ?? fallback(), provider)
        : outcome.status === 'waiting_for_plan' ? (this.d.plan.limitedUntil(provider) ?? this.d.plan.limit(fallback(), provider)) : null;
      const to = row && until && outcome.status === 'waiting_for_plan' && !this.halted && !isReview(this.d.store, row) ? this.nextProvider(provider) : null;
      if (row && to) {
        // Another provider can take it now: it waits only until the handoff is ready (spec §6).
        this.d.store.tasks.update(taskId, { status: 'waiting_for_plan', costUsd: row.costUsd + outcome.costUsd, error: null, finishedAt: null });
        this.changed(taskId);
        void this.switchProvider(taskId, provider, to, 'limit');
      } else if (row && until && outcome.status === 'waiting_for_plan') {
        this.wait(row, outcome.costUsd, until, provider);
      } else if (row) {
        this.d.store.tasks.update(taskId, {
          costUsd: row.costUsd + outcome.costUsd, status: outcome.status, error: outcome.error, finishedAt: this.now().toISOString(),
        });
        this.changed(taskId);
      }
      if (run.status === 'waiting_for_plan' && run.overage) this.parkOthers(provider);
      if (outcome.error !== null && isSignInFailure(outcome.error)) this.d.onSignInFailed?.(outcome.error);
    } catch (err) {
      console.error('TaskScheduler: finishing a task failed:', err);
    } finally {
      try {
        this.pump();
      } catch (err) {
        console.error('TaskScheduler: pump failed:', err);
      }
    }
  }
}
