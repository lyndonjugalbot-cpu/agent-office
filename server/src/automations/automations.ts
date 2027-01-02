import { join } from 'node:path';
import {
  AUTOMATION_RUNS_PAGE, FOLLOW_ONS_MAX, isCeo, isTimed, nextRun, REPLYABLE_STATUSES, REVIEW_NEEDS_CLAUDE, Start, type Automation, type AutomationRun, type AutomationStep,
  type CreateAutomationBody, type EditAutomationBody, type Job, type PullRequestStart, type ServerEvent, type SkipReason, type TaskStatus,
} from '@agent-office/shared';
import type { UnattendedRun } from '../approvals/approvals.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import type { Projects } from '../projects/projects.js';
import { isWaiting } from '../reviews/pulls.js';
import { runPull, type RunPull } from '../reviews/run-pull.js';
import type { AutomationPullRow, AutomationRow, AutomationRunRow, Store, TaskRow } from '../store/types.js';
import { FIRED_MESSAGE, LIVE, type TaskScheduler } from '../tasks/scheduler.js';
import { asProvider } from '../team/team.js';
import { compare, isFollowOn, readyFiles, runFiles, runNowOrder, take, type RunFiles } from './files.js';
import { canOpen, FolderGone, list, listNow, makeFolder, watchedPath, type FolderFile } from './watched-folder.js';

/** Runs kept per automation. Older ones are deleted with their tasks and activity. */
export const RUNS_KEPT = 200;
export const RESULT_MAX_CHARS = 2_000;

const AGENT_FIRED = 'agent_fired';
const FILE_LOOP = 'file_loop';
type OffReason = typeof AGENT_FIRED | typeof FILE_LOOP;
const offReason = (r: string | null): OffReason | null => (r === AGENT_FIRED || r === FILE_LOOP ? r : null);
const FIRED_PROBLEM = 'Turned off because its agent left the team. Choose another agent, then turn it on.';
const SKIP_PROBLEMS: Partial<Record<SkipReason, string>> = {
  folder_missing: "The last run was skipped because the project folder wasn't found.",
  could_not_start: "The last run couldn't start.",
};
/** When runs are skipped behind an earlier one: a run that is working is fine, one that waits needs the owner to know. */
const BEHIND_PROBLEMS: Partial<Record<TaskStatus, string>> = {
  queued: 'Runs are being skipped because an earlier one is still waiting to start.',
  waiting_for_you: 'Runs are being skipped because an earlier one is waiting for you.',
  waiting_for_plan: 'Runs are being skipped because an earlier one is waiting for your plan to reset.',
};
/** The same for files, which wait instead of being skipped (file triggers spec §9). */
const FILES_BEHIND_PROBLEMS: Partial<Record<TaskStatus, string>> = {
  queued: 'Files are waiting because an earlier run is still waiting to start.',
  waiting_for_you: 'Files are waiting because an earlier run is waiting for you.',
  waiting_for_plan: 'Files are waiting because an earlier run is waiting for your plan to reset.',
};
/** And for pull requests (GitHub trigger spec §10). */
const PULLS_BEHIND_PROBLEMS: Partial<Record<TaskStatus, string>> = {
  queued: 'Pull requests are waiting because an earlier review is still waiting to start.',
  waiting_for_plan: 'Pull requests are waiting because an earlier review is waiting for your plan to reset.',
};
const ENDED_PROBLEMS: Partial<Record<TaskStatus, string>> = {
  failed: 'The last run failed.',
  limit_reached: 'The last run reached its step limit.',
  interrupted: 'The last run was interrupted.',
};

const HELD_PROBLEM = 'The last run is waiting for you.';
const PROJECT_GONE_PROBLEM = "The project folder wasn't found. Files will be picked up when it's back.";
const folderGoneProblem = (folder: string): string =>
  `The folder ${folder} wasn't found in the project. Turn this off and on to create it again, or choose another.`;
const loopProblem = (folder: string): string =>
  'Turned off: five runs in a row started from files that appeared while a run was working. '
  + `Make sure results are saved outside ${folder}, then turn it on. Run now handles the files that are in the folder.`;


/** A step with exactly what an automation shows and runs of it: the stored row's unused budget stays behind (no-budgets spec §7). */
const plain = ({ agentId, projectId, instructions, checkAfter }: AutomationStep): AutomationStep => ({ agentId, projectId, instructions, checkAfter });

/** Only a schedule has a next time. */
const firstRun = (s: Start, after: Date): string | null => (isTimed(s) ? nextRun(s, after).toISOString() : null);

const ended = (t: TaskRow | undefined): boolean => t === undefined || REPLYABLE_STATUSES.includes(t.status);

/** What a multi-step run needs from the jobs (CEO spec §8). */
export interface Pipelines {
  startPipeline(run: AutomationRunRow, steps: AutomationStep[]): void;
  pipelineGoing(automationId: number): boolean;
  endUnstarted(runId: number): boolean;
  endStale(automationId: number, exceptRunId?: number): void;
  ofRun(runId: number): Job | null;
}

/** What the reviews know about an automation that reviews pull requests. */
export interface ReviewInfo {
  /** What the last check found wrong. */
  problem(automationId: number): string | null;
  /** Finished reviews the owner hasn't opened. */
  newReviews(automationId: number): number;
}

/** Work that starts by itself: what to run and when, and the record of every run (automations spec §4–§6). */
export class Automations {
  private readonly now: () => Date;
  private readonly unsubscribe: () => void;
  /** Each run task's status as last announced: a task also changes while it works, which clients don't need here. */
  private readonly announced = new Map<number, TaskStatus>();
  /** Each pipeline job's status and hold as last announced. */
  private readonly announcedJobs = new Map<number, string>();
  /** The folder checks going on now. `stale` once the owner changed something the check's listing doesn't know of. */
  private readonly checks = new Map<number, { stale: boolean }>();
  /** When each folder was last listed in full, in this session: what came since may be from a run that worked since. */
  private readonly lookedAt = new Map<number, string>();
  /** What the last check found wrong with an automation's folder. */
  private readonly folderProblems = new Map<number, string>();
  private disposed = false;

  constructor(
    private readonly d: {
      store: Store;
      scheduler: Pick<TaskScheduler, 'create' | 'stop' | 'isPreparing'>;
      projects: Pick<Projects, 'get'>;
      events: EventBus;
      now?: () => Date;
      /** The jobs, which run a multi-step automation's runs. Asked for when needed: they are made after this. */
      pipelines?: () => Pipelines;
      /** The reviews. Asked for when needed, like the jobs. */
      reviews?: () => ReviewInfo;
    },
  ) {
    this.now = d.now ?? (() => new Date());
    this.unsubscribe = d.events.subscribe((e) => this.onEvent(e));
  }

  list(): Automation[] {
    return this.d.store.automations.list().map((a) => this.view(a));
  }

  create(b: CreateAutomationBody): Automation {
    const { store } = this.d;
    const steps = this.checkSteps(b.steps);
    if (b.start.kind === 'pull_request') this.checkReview(steps);
    const now = this.now();
    const watched = b.start.kind === 'files' ? this.openFolder(steps[0]!.projectId, b.start.folder, b.enabled) : null;
    const row = store.transaction(() => {
      const a = store.automations.insert({
        name: b.name, enabled: b.enabled, startJson: JSON.stringify(b.start), nextRunAt: b.enabled ? firstRun(b.start, now) : null,
        offReason: null, createdAt: now.toISOString(), updatedAt: now.toISOString(), deletedAt: null, filesPath: watched?.path ?? null,
        pullsSince: b.start.kind === 'pull_request' && b.enabled ? now.toISOString() : null,
      });
      store.automations.setSteps(a.id, steps);
      if (watched?.found) this.leaveAlone(a.id, watched.path, watched.found);
      return a;
    });
    this.announce();
    return this.view(row);
  }

  edit(id: number, b: EditAutomationBody): Automation {
    const { store } = this.d;
    const before = this.live(id);
    const steps = b.steps && this.checkSteps(b.steps);
    const enabled = b.enabled ?? before.enabled;
    const turnedOn = enabled && !before.enabled;
    if (turnedOn && !steps) this.checkSteps(store.automations.steps(id));
    const was = this.start(before);
    const start = b.start ?? was;
    const rescheduled = JSON.stringify(start) !== JSON.stringify(was);
    const now = this.now();
    const projectWas = this.steps(id)[0]!.projectId;
    const projectId = steps?.[0]!.projectId ?? projectWas;
    if (start.kind === 'pull_request' && (turnedOn || rescheduled || (steps && JSON.stringify(steps) !== JSON.stringify(this.steps(id))))) {
      this.checkReview(steps ?? this.steps(id));
    }
    const moved = start.kind === 'files' && (was.kind !== 'files' || was.folder !== start.folder || projectId !== projectWas);
    // Everything else leaves the folder and its records alone, so it also works while the folder can't be reached.
    const watched = start.kind === 'files' && (moved || turnedOn) ? this.openFolder(projectId, start.folder, enabled) : null;
    const row = store.transaction(() => {
      if (steps) store.automations.setSteps(id, steps);
      if (moved || (start.kind !== 'files' && was.kind === 'files')) {
        store.automationFiles.remove(id);
        store.automations.update(id, { filesPath: watched?.path ?? null, followOns: 0 });
      }
      if (turnedOn) store.automations.update(id, { followOns: 0 });
      if (start.kind === 'pull_request') {
        if (turnedOn || rescheduled || projectId !== projectWas) this.lookFromNow(id, enabled, projectId !== projectWas || was.kind !== 'pull_request');
      } else if (was.kind === 'pull_request') {
        store.automationPulls.remove(id);
        store.automations.update(id, { pullsSince: null, pullsRepo: null, pullsSyncedAt: null });
      }
      if (watched?.found) this.leaveAlone(id, watched.path, watched.found);
      return store.automations.update(id, {
        ...(b.name === undefined ? {} : { name: b.name }),
        enabled, startJson: JSON.stringify(start), updatedAt: now.toISOString(),
        // Neither turning it on nor a new schedule causes a late run: both count from now.
        ...(enabled ? (turnedOn || rescheduled ? { nextRunAt: firstRun(start, now) } : {}) : { nextRunAt: null }),
        ...(turnedOn || (start.kind !== 'files' && before.offReason === FILE_LOOP) ? { offReason: null } : {}),
      });
    });
    this.changed(id);
    if (before.enabled && !enabled) this.stopWaitingRun(id);
    this.announce();
    return this.view(row);
  }

  /** Its runs and their activity stay in the database. */
  remove(id: number): void {
    const { store } = this.d;
    this.live(id);
    // Not only its newest run: the owner may have replied to an older one.
    const going = store.tasks.list({ statuses: LIVE, automated: true }).some((t) => this.runOf(t.id)?.automationId === id)
      || !!this.d.pipelines?.().pipelineGoing(id);
    if (going) throw new ConflictError('Stop the current run before deleting this automation.');
    // A stopped or held run's job would stay open with nothing left to show it.
    this.d.pipelines?.().endStale(id);
    const at = this.now().toISOString();
    store.transaction(() => {
      store.automationFiles.remove(id);
      store.automationPulls.remove(id);
      store.automations.update(id, { enabled: false, nextRunAt: null, deletedAt: at, updatedAt: at });
    });
    this.changed(id);
    this.announce();
  }

  runNow(id: number): AutomationRun {
    const { store } = this.d;
    const a = this.live(id);
    const steps = this.steps(id);
    const start = this.start(a);
    if (start.kind === 'pull_request') throw new Error('A review is started for a pull request');
    const blocked = this.whyBlocked(id, steps);
    if (blocked !== null) throw new ConflictError(blocked);
    const run = start.kind === 'files'
      ? this.recordFolder(a, start, steps[0]!.projectId)
      : store.transaction(() => this.record(id, 'manual', this.now().toISOString()));
    try {
      this.createTask(run);
    } catch (e) {
      this.couldNotStart(run);
      throw e;
    }
    return this.runView(run);
  }

  /** A review automation as it is now, or null for any other or a deleted one. */
  reviewing(id: number): { row: AutomationRow; authors: PullRequestStart['authors']; projectId: number } | null {
    const row = this.d.store.automations.get(id);
    if (!row || row.deletedAt !== null) return null;
    const start = this.start(row);
    return start.kind === 'pull_request' ? { row, authors: start.authors, projectId: this.steps(id)[0]!.projectId } : null;
  }

  /** Why no review can start now, in words for the owner; null when one can. */
  reviewBlocked(id: number): string | null {
    const steps = this.steps(id);
    return this.whyBlocked(id, steps) ?? (this.onClaude(steps[0]!) ? null : REVIEW_NEEDS_CLAUDE);
  }

  /** Records a review and gives the pull request to it, so a crash can't start it twice. Call it in a transaction. */
  recordReview(id: number, trigger: 'pull_request' | 'manual', pull: AutomationPullRow): AutomationRunRow {
    const { repo, number, title } = pull;
    const about: RunPull = { repo, number, title, sha: null };
    const run = this.record(id, trigger, this.now().toISOString(), { pullJson: JSON.stringify(about), internet: false });
    this.d.store.automationPulls.update(pull.id, { runId: run.id, seen: false, postedAt: null, postedUrl: null });
    return run;
  }

  /** Newest first, a page at a time. */
  runs(id: number, beforeId?: number): AutomationRun[] {
    this.live(id);
    return this.d.store.automationRuns
      .list(id, { limit: AUTOMATION_RUNS_PAGE, ...(beforeId === undefined ? {} : { beforeId }) })
      .map((r) => this.runView(r));
  }

  /** For the approvals: the run a task belongs to while the owner is away; null for the owner's own tasks. */
  unattended(taskId: number): UnattendedRun | null {
    const { store } = this.d;
    const run = this.runOf(taskId);
    if (!run?.unattended) return null;
    return {
      asksClosed: run.asksClosed,
      closeAsks: () => {
        store.automationRuns.update(run.id, { asksClosed: true });
      },
    };
  }

  /** The owner replied to the run or resumed it: from now on it is theirs, and its approvals wait for them. */
  takeOver(taskId: number): void {
    const run = this.runOf(taskId);
    if (run?.unattended) this.d.store.automationRuns.update(run.id, { unattended: false });
  }

  /** For the clock. Moves the next due time on and starts, skips or turns off; never throws. */
  fireDue(id: number): void {
    try {
      const run = this.d.store.transaction(() => this.decide(id));
      if (run) this.startTask(run);
      else this.announce();
    } catch (e) {
      console.error('Automations: starting a due automation failed:', e);
    }
  }

  /**
   * For the clock. Looks in the automation's folder, and starts a run when files that arrived are ready (file triggers
   * spec §6). Never rejects, and does nothing while an earlier look is still going.
   */
  async checkFiles(id: number): Promise<void> {
    if (this.disposed || this.checks.has(id)) return;
    const check = { stale: false };
    this.checks.set(id, check);
    try {
      await this.check(id, check);
    } catch (e) {
      console.error("Automations: checking an automation's folder failed:", e);
    } finally {
      this.checks.delete(id);
    }
  }

  /** Creates the task of a run that has none; never throws. */
  startTask(run: AutomationRunRow): void {
    try {
      this.createTask(run);
    } catch (e) {
      console.error('Automations: creating a run\'s task failed:', e);
      this.couldNotStart(run);
    }
  }

  /** Tells every client the automations as they are now. */
  announce(): void {
    this.d.events.emit({ type: 'automation.updated', automations: this.list() });
  }

  /** Stops listening for changes, and has a folder check still going touch nothing more. */
  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
  }

  /**
   * What a due automation does (spec §5.3). In one transaction with the next due time, so a crash can't start a run
   * twice. Returns the run to start, or null when it was skipped or turned off.
   */
  private decide(id: number): AutomationRunRow | null {
    const { store } = this.d;
    const a = store.automations.get(id);
    const now = this.now();
    if (!a || a.deletedAt !== null || !a.enabled || a.nextRunAt === null || a.nextRunAt > now.toISOString()) return null;
    const steps = this.steps(id);
    if (this.anyGone(steps)) {
      this.turnOff(id);
      return null;
    }
    store.automations.update(id, { nextRunAt: firstRun(this.start(a), now) });
    const blocked = this.blocked(id, steps);
    if (blocked === null) return this.record(id, 'schedule', a.nextRunAt);
    if (!this.addToLastSkip(id, blocked)) this.record(id, 'schedule', a.nextRunAt, { skipReason: blocked });
    return null;
  }

  /** An automation that watches a folder now, with what a check needs of it. */
  private watching(id: number): { a: AutomationRow; start: Extract<Start, { kind: 'files' }>; projectId: number; root: string; there: boolean } | null {
    const a = this.d.store.automations.get(id);
    if (!a || a.deletedAt !== null || !a.enabled || a.filesPath === null) return null;
    const start = this.start(a);
    if (start.kind !== 'files') return null;
    const { projectId } = this.steps(id)[0]!;
    const project = this.d.projects.get(projectId);
    return { a, start, projectId, root: project.folderPath, there: project.folderExists };
  }

  private async check(id: number, check: { stale: boolean }): Promise<void> {
    const { store } = this.d;
    const w = this.watching(id);
    if (!w) return;
    const shown = this.shown(id);
    const at = this.now().toISOString();
    const look = await this.look(w);
    // What happened while the folder was being listed comes first. A listing from before it is dropped: the next check is soon.
    if (this.disposed || check.stale) return;
    const now = this.watching(id);
    if (!now || now.a.startJson !== w.a.startJson || now.a.filesPath !== w.a.filesPath || now.root !== w.root) return;
    if (typeof look === 'string') this.folderProblems.set(id, look);
    else {
      const run = store.transaction(() => this.decideFiles(now, look));
      this.folderProblems.delete(id);
      this.lookedAt.set(id, at);
      if (run) this.startTask(run);
    }
    if (this.shown(id) !== shown) this.announce();
  }

  /** What is in the folder, with the waiting files that haven't changed and can be opened; or what is wrong with it. */
  private async look(w: NonNullable<ReturnType<Automations['watching']>>): Promise<{ found: FolderFile[]; ready: Set<string> } | string> {
    if (!w.there) return PROJECT_GONE_PROBLEM;
    let found: FolderFile[];
    try {
      found = await list(w.root, w.start.folder);
    } catch (e) {
      if (e instanceof FolderGone) return folderGoneProblem(w.start.folder);
      throw e;
    }
    const ready = new Set<string>();
    if (this.disposed) return { found, ready };
    // One at a time: a big drop would otherwise hold thousands of files open.
    for (const { name } of compare(this.d.store.automationFiles.list(w.a.id), found).still) {
      if (await canOpen(join(w.a.filesPath!, name))) ready.add(name);
    }
    return { found, ready };
  }

  /**
   * What a look in the folder leads to, in one transaction, so a crash can't start a run for the same files twice. The
   * records are read here, not before the folder was listed. Returns the run to start, or null.
   */
  private decideFiles(w: NonNullable<ReturnType<Automations['watching']>>, look: { found: FolderFile[]; ready: Set<string> }): AutomationRunRow | null {
    const { automations, automationFiles, automationRuns } = this.d.store;
    const { a: { id, filesPath, followOns }, start, projectId, root } = w;
    // The project was given another folder: old files there must not look new.
    const path = watchedPath(root, start.folder);
    if (path !== filesPath) {
      this.leaveAlone(id, path, look.found);
      return null;
    }
    const now = this.now();
    const at = now.toISOString();
    const seen = automationFiles.list(id);
    const c = compare(seen, look.found);
    automationFiles.remove(id, c.gone);
    if (c.added.length > 0) {
      const since = this.lookedAt.get(id);
      const duringRun = since !== undefined && automationRuns.workedSince(projectId, since);
      for (const f of c.added) automationFiles.put(id, { ...f, firstSeenAt: at, handled: false, runId: null, duringRun });
    }
    const rows = new Map(seen.map((r) => [r.name, r]));
    for (const f of c.changed) automationFiles.put(id, { ...rows.get(f.name)!, ...f });

    const steps = this.steps(id);
    if (this.anyGone(steps)) {
      this.turnOff(id);
      return null;
    }
    if (this.blocked(id, steps) !== null) return null; // the files wait, and no skip is recorded
    const waiting = automationFiles.list(id).filter((r) => !r.handled);
    const settled = new Set(c.still.map((r) => r.name).filter((n) => look.ready.has(n)));
    const files = take(start.folder, readyFiles(waiting, settled, now));
    if (files.length === 0) return null;
    const followOn = isFollowOn(files);
    if (followOn && followOns >= FOLLOW_ONS_MAX) {
      this.turnOff(id, FILE_LOOP);
      return null;
    }
    automations.update(id, { followOns: followOn ? followOns + 1 : 0 });
    return this.recordFiles(id, 'files', start, files);
  }

  /** **Run now** on a folder: takes what is in it at this moment, whether or not a run has had it (file triggers spec §6). */
  private recordFolder(a: AutomationRow, start: Extract<Start, { kind: 'files' }>, projectId: number): AutomationRunRow {
    const { store, projects } = this.d;
    const root = projects.get(projectId).folderPath;
    let found: FolderFile[];
    try {
      found = listNow(root, start.folder);
    } catch (e) {
      if (e instanceof FolderGone) throw new ConflictError(`The folder ${start.folder} wasn't found in the project.`);
      throw e;
    }
    if (found.length === 0) throw new ConflictError(`There are no files in ${start.folder}.`);
    const seen = store.automationFiles.list(a.id);
    const files = take(start.folder, runNowOrder(seen, found, a.enabled && a.filesPath === watchedPath(root, start.folder)));
    if (files.length === 0) throw new ConflictError(`The files in ${start.folder} are still being copied. Try again in a moment.`);
    const rows = new Map(seen.map((r) => [r.name, r]));
    const at = this.now().toISOString();
    const run = store.transaction(() => {
      store.automations.update(a.id, { followOns: 0 });
      return this.recordFiles(a.id, 'manual', start, files.map((f) => {
        const row = rows.get(f.name);
        return { ...f, firstSeenAt: row?.firstSeenAt ?? at, duringRun: row?.duringRun ?? false };
      }));
    });
    this.changed(a.id);
    return run;
  }

  /** Records a run for these files and marks them as handled by it. Call it in a transaction. */
  private recordFiles(
    id: number, trigger: 'files' | 'manual', start: Extract<Start, { kind: 'files' }>, files: (FolderFile & { firstSeenAt: string; duringRun: boolean })[],
  ): AutomationRunRow {
    const given: RunFiles = { folder: start.folder, names: files.map((f) => f.name) };
    const run = this.record(id, trigger, this.now().toISOString(), { filesJson: JSON.stringify(given), internet: start.internet });
    for (const { name, size, modifiedMs, firstSeenAt, duringRun } of files) {
      this.d.store.automationFiles.put(id, { name, size, modifiedMs, firstSeenAt, duringRun, handled: true, runId: run.id });
    }
    return run;
  }

  /** The owner changed something: a check going on now knows too little, and what the last one found may be solved. */
  private changed(id: number): void {
    const check = this.checks.get(id);
    if (check) check.stale = true;
    this.folderProblems.delete(id);
  }

  /** What clients see that a check can change. */
  private shown(id: number): string {
    const a = this.view(this.d.store.automations.get(id)!);
    return JSON.stringify([a.enabled, a.waitingFiles, a.problem]);
  }

  /**
   * Makes the folder an automation watches if it isn't there and, when `look`, lists it: what is in it now is then left
   * alone. A folder that can't be listed is refused, because later every old file in it would look new.
   */
  private openFolder(projectId: number, folder: string, look: boolean): { path: string; found: FolderFile[] | null } {
    const project = this.d.projects.get(projectId);
    if (!project.folderExists) throw new ConflictError('Project folder not found');
    makeFolder(project.folderPath, folder);
    try {
      return { path: watchedPath(project.folderPath, folder), found: look ? listNow(project.folderPath, folder) : null };
    } catch (e) {
      if (e instanceof FolderGone) throw new ConflictError(`The folder ${folder} can't be read.`);
      throw e;
    }
  }

  /** Nothing in the folder starts a run from now on: the owner knows what was there. Which run had a file is kept. */
  private leaveAlone(id: number, path: string, found: FolderFile[]): void {
    const { store } = this.d;
    const seen = new Map(store.automationFiles.list(id).map((r) => [r.name, r]));
    const at = this.now().toISOString();
    store.automationFiles.remove(id);
    for (const f of found) {
      const row = seen.get(f.name);
      store.automationFiles.put(id, { ...f, firstSeenAt: row?.firstSeenAt ?? at, handled: true, runId: row?.runId ?? null, duringRun: false });
    }
    store.automations.update(id, { filesPath: path });
    this.lookedAt.set(id, at);
  }

  /**
   * From now on only pull requests opened after this moment are new (GitHub trigger spec §5). Those without a review are
   * forgotten; reviews stay. `elsewhere`: it may be another repo's now.
   */
  private lookFromNow(id: number, on: boolean, elsewhere: boolean): void {
    const { automations, automationPulls } = this.d.store;
    const waiting = automationPulls.list(id).filter((p) => p.runId === null).map((p) => p.id);
    if (waiting.length > 0) automationPulls.remove(id, waiting);
    automations.update(id, { pullsSince: on ? this.now().toISOString() : null, pullsSyncedAt: null, ...(elsewhere ? { pullsRepo: null } : {}) });
  }

  private whyBlocked(id: number, steps: AutomationStep[]): string | null {
    if (this.anyGone(steps)) return FIRED_MESSAGE;
    const blocked = this.blocked(id, steps);
    return blocked === 'still_running' ? 'This automation is still running' : blocked === 'folder_missing' ? 'Project folder not found' : null;
  }

  /** Why a run can't start now, or null. A multi-step run is still running while its job is going (CEO spec §8). */
  private blocked(id: number, steps: AutomationStep[]): SkipReason | null {
    if (!ended(this.d.store.automationRuns.latestTask(id))) return 'still_running';
    if (this.d.pipelines?.().pipelineGoing(id)) return 'still_running';
    return this.d.projects.get(steps[0]!.projectId).folderExists ? null : 'folder_missing';
  }

  private record(
    automationId: number, trigger: AutomationRunRow['trigger'], dueAt: string,
    o: { skipReason?: SkipReason } & Partial<Pick<AutomationRunRow, 'filesJson' | 'pullJson' | 'internet'>> = {},
  ): AutomationRunRow {
    const { skipReason = null, ...about } = o;
    const { automationRuns } = this.d.store;
    const run = automationRuns.insert({
      automationId, trigger, dueAt, createdAt: this.now().toISOString(), skipReason, skipCount: skipReason === null ? 0 : 1,
      resumed: false, unattended: true, asksClosed: false, ...about,
    });
    automationRuns.prune(automationId, RUNS_KEPT);
    return run;
  }

  /** Skips in a row for the same reason share one row. False when the last run was anything else. */
  private addToLastSkip(automationId: number, reason: SkipReason, beforeId?: number): boolean {
    const { automationRuns } = this.d.store;
    const last = automationRuns.list(automationId, { limit: 1, ...(beforeId === undefined ? {} : { beforeId }) })[0];
    if (last?.skipReason !== reason) return false;
    automationRuns.update(last.id, { skipCount: last.skipCount + 1 });
    return true;
  }

  /** A one-step run is a task; a multi-step run is a job that starts its steps (CEO spec §8). */
  private createTask(run: AutomationRunRow): void {
    const { store } = this.d;
    // Started already: its job may wait for its turn with no task yet, and the steps may have changed since.
    if (store.jobs.list({ automationRunId: run.id }).length > 0 || store.tasks.list({ automationRunId: run.id }).length > 0) return;
    // A newer run replaces an older one that stopped or was held: its job ends, so it doesn't stay open.
    this.d.pipelines?.().endStale(run.automationId, run.id);
    const steps = this.steps(run.automationId);
    if (steps.length > 1) {
      const pipelines = this.d.pipelines?.();
      if (!pipelines) throw new Error('A multi-step automation needs the jobs');
      pipelines.startPipeline(run, steps);
      return;
    }
    const { agentId, projectId, instructions } = steps[0]!;
    this.d.scheduler.create({ agentId, projectId, instructions }, { automationRunId: run.id });
  }

  /**
   * Off means nothing more starts by itself: a run the owner didn't start, still waiting for its turn or the plan, never
   * starts, and neither does a review that is still getting its pull request.
   * A multi-step run ends while its first step hasn't started; one that started goes on (CEO spec §8).
   */
  private stopWaitingRun(id: number): void {
    const started = this.d.store.automationRuns.list(id, { limit: 20 }).find((r) => r.skipReason === null);
    if (started && started.trigger !== 'manual' && started.unattended && this.d.pipelines?.().endUnstarted(started.id)) return;
    const task = this.d.store.automationRuns.latestTask(id);
    if (!task || !LIVE.includes(task.status)) return;
    if (task.startedAt !== null && !this.d.scheduler.isPreparing(task.id)) return;
    const run = this.runOf(task.id);
    if (run && run.trigger !== 'manual' && run.unattended) this.d.scheduler.stop(task.id);
  }

  /** The run's task couldn't be created: the run becomes a skip. Never throws. */
  private couldNotStart(run: AutomationRunRow): void {
    const { store } = this.d;
    try {
      store.transaction(() => {
        // The task or job may exist after all, when the error came after it was stored. Then the run did start.
        if (store.tasks.list({ automationRunId: run.id }).length > 0 || store.jobs.list({ automationRunId: run.id }).length > 0) return;
        // A run for files or a pull request keeps its own line: it is the only thing that says what wasn't handled.
        if (run.filesJson === null && run.pullJson === null && this.addToLastSkip(run.automationId, 'could_not_start', run.id)) store.automationRuns.remove(run.id);
        else store.automationRuns.update(run.id, { skipReason: 'could_not_start', skipCount: 1 });
      });
      this.announce();
    } catch (e) {
      console.error('Automations: recording a run that could not start failed:', e);
    }
  }

  private turnOff(id: number, reason: OffReason = AGENT_FIRED): void {
    this.d.store.automations.update(id, { enabled: false, nextRunAt: null, offReason: reason, updatedAt: this.now().toISOString() });
  }

  private onEvent(e: ServerEvent): void {
    if (e.type === 'team.updated') {
      const orphaned = this.d.store.automations.list().filter((a) => a.enabled && this.anyGone(this.steps(a.id)));
      for (const a of orphaned) this.turnOff(a.id);
      // An agent may have been switched to or from Claude, which a review's problem tells.
      if (orphaned.length > 0 || this.d.store.automations.list().some((a) => a.pullsSince !== null)) this.announce();
    } else if (e.type === 'task.updated' && e.task.automationRunId != null && this.announced.get(e.task.id) !== e.task.status) {
      this.announced.set(e.task.id, e.task.status);
      this.announce();
    } else if (e.type === 'job.updated' && e.job.automationRunId != null) {
      // A pipeline's hold or end changes no task, but changes the run and the automation's problem.
      const seen = `${e.job.status}:${e.job.hold}`;
      if (this.announcedJobs.get(e.job.id) === seen) return;
      this.announcedJobs.set(e.job.id, seen);
      this.announce();
    }
  }

  private live(id: number): AutomationRow {
    const a = this.d.store.automations.get(id);
    if (!a || a.deletedAt !== null) throw new NotFoundError('Automation not found');
    return a;
  }

  private steps(id: number): AutomationStep[] {
    const steps = this.d.store.automations.steps(id);
    if (steps.length === 0) throw new Error(`Automation ${id} has no step`);
    return steps.map(plain);
  }

  private start(a: AutomationRow): Start {
    return Start.parse(JSON.parse(a.startJson));
  }

  private agentGone(step: AutomationStep): boolean {
    const agent = this.d.store.agents.get(step.agentId);
    return !agent || agent.firedAt !== null;
  }

  /** An agent named in any step has left: the automation turns off (CEO spec §8). */
  private anyGone(steps: AutomationStep[]): boolean {
    return steps.some((s) => this.agentGone(s));
  }

  /**
   * Every step's agent is on the team and its project exists, one project for all. The last step is never checked.
   */
  private checkSteps(steps: CreateAutomationBody['steps']): AutomationStep[] {
    if (steps.some((s) => s.projectId !== steps[0]!.projectId)) throw new ValidationError('Every step works in one project.');
    return steps.map((s, i) => {
      if (!this.d.store.agents.get(s.agentId)) throw new NotFoundError('Agent not found');
      this.d.projects.get(s.projectId);
      const step = {
        agentId: s.agentId, projectId: s.projectId, instructions: s.instructions,
        checkAfter: i < steps.length - 1 && (s.checkAfter ?? false),
      };
      if (this.agentGone(step)) throw new ConflictError(FIRED_MESSAGE);
      if (isCeo(this.d.store.agents.get(s.agentId)!)) throw new ConflictError('The CEO only takes jobs.');
      return step;
    });
  }

  /** What a review needs (GitHub trigger spec §9): one step, by an agent on Claude. */
  private checkReview(steps: AutomationStep[]): void {
    if (steps.length !== 1) throw new ValidationError('A review has one step.');
    if (!this.onClaude(steps[0]!)) throw new ConflictError('Reviews need a Claude agent.');
  }

  private onClaude(step: AutomationStep): boolean {
    const agent = this.d.store.agents.get(step.agentId);
    return agent !== undefined && asProvider(agent.provider) === 'claude';
  }

  private runOf(taskId: number): AutomationRunRow | undefined {
    const runId = this.d.store.tasks.get(taskId)?.automationRunId ?? null;
    return runId === null ? undefined : this.d.store.automationRuns.get(runId);
  }

  private view(a: AutomationRow): Automation {
    const { automations, automationRuns } = this.d.store;
    const last = automationRuns.latest(a.id);
    const lastTask = automationRuns.latestTask(a.id);
    return {
      id: a.id, name: a.name, enabled: a.enabled, start: this.start(a), nextRunAt: a.nextRunAt,
      steps: automations.steps(a.id).map(plain),
      offReason: offReason(a.offReason),
      lastRun: last ? this.runView(last) : null, lastTaskId: lastTask?.id ?? null, waitingFiles: this.waitingFiles(a),
      repo: a.pullsRepo, waitingPulls: this.waitingPulls(a), newReviews: this.start(a).kind === 'pull_request' ? this.d.reviews?.().newReviews(a.id) ?? 0 : 0, problem: this.problem(a, last, lastTask),
    };
  }

  /** Files no run has had yet. Off, it watches nothing, so nothing waits. */
  private waitingFiles(a: AutomationRow): number {
    return a.enabled && a.filesPath !== null ? this.d.store.automationFiles.list(a.id).filter((f) => !f.handled).length : 0;
  }

  /** Pull requests that get a review when their turn comes. */
  private waitingPulls(a: AutomationRow): number {
    return a.enabled && a.pullsSince !== null ? this.d.store.automationPulls.list(a.id).filter(isWaiting).length : 0;
  }

  private problem(a: AutomationRow, last: AutomationRunRow | undefined, lastTask: TaskRow | undefined): string | null {
    if (a.offReason === AGENT_FIRED) return FIRED_PROBLEM;
    const start = this.start(a);
    if (a.offReason === FILE_LOOP) return loopProblem(start.kind === 'files' ? start.folder : 'the folder');
    const folder = a.enabled ? this.folderProblems.get(a.id) : undefined;
    if (folder) return folder;
    if (a.enabled && start.kind === 'pull_request') {
      const wrong = this.onClaude(this.steps(a.id)[0]!) ? this.d.reviews?.().problem(a.id) : REVIEW_NEEDS_CLAUDE;
      if (wrong) return wrong;
    }
    const skipped = last?.skipReason ? SKIP_PROBLEMS[last.skipReason] : undefined;
    if (skipped) return skipped;
    const job = last && last.skipReason === null ? this.d.pipelines?.().ofRun(last.id) : null;
    if (job?.status === 'held' || (last?.skipReason === 'still_running' && this.heldBehind(a.id))) return HELD_PROBLEM;
    if (!lastTask) return null;
    if (this.waitingFiles(a) > 0 && FILES_BEHIND_PROBLEMS[lastTask.status]) return FILES_BEHIND_PROBLEMS[lastTask.status]!;
    if (this.waitingPulls(a) > 0 && PULLS_BEHIND_PROBLEMS[lastTask.status]) return PULLS_BEHIND_PROBLEMS[lastTask.status]!;
    return ENDED_PROBLEMS[lastTask.status] ?? (last?.skipReason === 'still_running' ? BEHIND_PROBLEMS[lastTask.status] : undefined) ?? null;
  }

  private runView(r: AutomationRunRow): AutomationRun {
    const { store } = this.d;
    const tasks = store.tasks.list({ automationRunId: r.id });
    const task = tasks.at(-1);
    const job = r.skipReason === null ? this.d.pipelines?.().ofRun(r.id) ?? null : null;
    const said = task ? store.events.lastSaid(task.id)?.trim() : undefined;
    const pull = runPull(r);
    return {
      id: r.id, automationId: r.automationId, trigger: r.trigger, dueAt: r.dueAt, createdAt: r.createdAt,
      skipReason: r.skipReason, skipCount: r.skipCount, taskId: task?.id ?? null, status: task?.status ?? null,
      costUsd: tasks.reduce((sum, t) => sum + t.costUsd, 0),
      declined: tasks.reduce((n, t) => n + store.approvals.list({ status: 'denied', taskId: t.id }).length, 0),
      result: said ? said.slice(0, RESULT_MAX_CHARS) : null,
      files: runFiles(r)?.names ?? [],
      pull: pull && { number: pull.number, title: pull.title },
      jobId: job?.id ?? null,
      jobStatus: job?.status ?? null,
      steps: job?.steps ?? [],
    };
  }

  /** Whether the newest run that started is a job held for the owner. */
  private heldBehind(automationId: number): boolean {
    const started = this.d.store.automationRuns.list(automationId, { limit: 20 }).find((r) => r.skipReason === null);
    return !!started && this.d.pipelines?.().ofRun(started.id)?.status === 'held';
  }
}
