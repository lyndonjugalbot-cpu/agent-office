import type {
  Approval, AutomationStep, HiredAgent, JobHold, JobPhase, Project, SkipReason, Task, TaskEvent, TaskEventKind, TaskStatus,
} from '@agent-office/shared';

/** `provider` is stored as text: a value the app doesn't know reads as Claude (`asProvider`). */
export type AgentRow = Omit<HiredAgent, 'personaUpdateAvailable' | 'provider'> & { personaSnapshot: string; provider: string };
export type ProjectRow = Omit<Project, 'folderExists' | 'hasGit'>;
export interface DepartmentRow {
  slug: string;
  label: string;
  color: string;
  template: string;
  sortOrder: number;
  createdAt: string;
}
/**
 * `sessionCostUsd`: the last cumulative cost the SDK reported for the task's session (Ruling R42). `sessionProvider`:
 * whose session `sessionId` is (null: Claude's, from before providers).
 */
export type TaskRow = Omit<Task, 'currentAction' | 'runningOn' | 'automationRunId' | 'jobId' | 'jobStep'> & {
  /** Unused since migration 009 and always 0: the column is NOT NULL (no-budgets spec §7). */
  budgetUsd: number;
  /**
   * Steps used of RUN_STEP_LIMIT since the owner last started or continued the task. The runner counts them; restarts the
   * app makes by itself (a plan's reset, another provider) carry on from here (no-budgets spec §3).
   */
  stepsUsed: number;
  nextPrompt: string | null; sessionCostUsd: number; sessionProvider: string | null;
  /** The provider the task runs on after a fallback (spec §6); null: its agent's own. */
  runProvider: string | null;
  /** The automation run that created the task; null for the owner's own. */
  automationRunId: number | null;
  /** The job the task is for, and its step's index (null for the CEO's planning task). */
  jobId: number | null;
  jobStep: number | null;
  /** What a job's step hears about the job and the earlier steps (CEO spec §7.1); null outside jobs. */
  handover: string | null;
};
type TaskExtras = 'stepsUsed' | 'sessionCostUsd' | 'sessionProvider' | 'runProvider' | 'automationRunId' | 'jobId' | 'jobStep' | 'handover';
export type TaskInsert = Omit<TaskRow, 'id' | TaskExtras> & Partial<Pick<TaskRow, TaskExtras>>;

/** `planJson` is the CEO's latest readable answer; `stepsJson` the approved `JobStep[]`. */
export interface JobRow {
  id: number; projectId: number; text: string | null; automationRunId: number | null; phase: JobPhase;
  planJson: string | null; planError: string | null; stepsJson: string | null; hold: JobHold | null;
  /** The app has asked the CEO once by itself to fix an unreadable answer. */
  autoReplied: boolean;
  createdAt: string; approvedAt: string | null; endedAt: string | null;
}

/** `startJson` is a `Start`. `nextRunAt` is null while the automation is off, and always when it doesn't start at set times. */
export interface AutomationRow {
  id: number; name: string; enabled: boolean; startJson: string; nextRunAt: string | null; offReason: string | null;
  createdAt: string; updatedAt: string; deletedAt: string | null;
  /** The full path its file records belong to; null for a schedule. */
  filesPath: string | null;
  /** Runs in a row started only by files that appeared while a run was working (file triggers spec §8.3). */
  followOns: number;
  /** Only pull requests created after this are new (GitHub trigger spec §5); null for other starts and until it is first on. */
  pullsSince: string | null;
  /** The repo its pull requests are looked up in; null until the first check. */
  pullsRepo: string | null;
  /** The newest change seen on GitHub. */
  pullsSyncedAt: string | null;
}
type AutomationExtras = 'filesPath' | 'followOns' | 'pullsSince' | 'pullsRepo' | 'pullsSyncedAt';
export type AutomationInsert = Omit<AutomationRow, 'id' | AutomationExtras> & Partial<Pick<AutomationRow, AutomationExtras>>;
export type AutomationStepRow = AutomationStep & {
  id: number; automationId: number; position: number;
  /** Unused since migration 009 and always 0: the column is NOT NULL (no-budgets spec §7). */
  budgetUsd: number;
};
/**
 * `skipCount`: how many skips in a row the row stands for. `resumed`: already resumed once by itself. `unattended`: the
 * owner hasn't taken the run over. `asksClosed`: an approval timed out, so later ones are declined at once.
 */
export interface AutomationRunRow {
  id: number; automationId: number; trigger: 'schedule' | 'manual' | 'files' | 'pull_request'; dueAt: string; createdAt: string;
  skipReason: SkipReason | null; skipCount: number; resumed: boolean; unattended: boolean; asksClosed: boolean;
  /** The folder and names of the files the run was given, as JSON; null for other runs. */
  filesJson: string | null;
  /** False: none of its tasks may go online, however they are continued (file triggers spec §8.1). */
  internet: boolean;
  /** The pull request the run reviews, as JSON (`RunPull`); null for other runs. */
  pullJson: string | null;
}
type RunExtras = 'filesJson' | 'internet' | 'pullJson';
export type AutomationRunInsert = Omit<AutomationRunRow, 'id' | RunExtras> & Partial<Pick<AutomationRunRow, RunExtras>>;

/** What an automation knows about a file in its folder: one record for each name (file triggers spec §4). */
export interface AutomationFileRow {
  id: number; automationId: number; name: string; size: number; modifiedMs: number; firstSeenAt: string;
  /** Left alone, or given to a run. Otherwise it waits for one. */
  handled: boolean;
  /** The last run it was given to. That run may have been deleted since. */
  runId: number | null;
  /** It appeared while a run of an automation in the project was going. */
  duringRun: boolean;
}

/** What an automation knows about a pull request (GitHub trigger spec §4). */
export interface AutomationPullRow {
  id: number; automationId: number; repo: string; number: number; title: string; author: string; draft: boolean;
  state: 'open' | 'merged' | 'closed'; createdAt: string; headSha: string;
  /** By the owner or the repo's team. Otherwise it waits for the owner. */
  trusted: boolean;
  /** Its newest review; null while it has none. That run may have been deleted since. */
  runId: number | null;
  /** The owner has opened that review. */
  seen: boolean;
  postedAt: string | null;
  postedUrl: string | null;
}

export interface Store {
  settings: { get(key: string): string | null; set(key: string, value: string): void };
  agents: {
    insert(a: Omit<AgentRow, 'id'>): AgentRow;
    update(id: number, patch: Partial<Omit<AgentRow, 'id'>>): AgentRow;
    get(id: number): AgentRow | undefined;
    list(o?: { includeFired?: boolean }): AgentRow[];
  };
  projects: {
    insert(p: Omit<ProjectRow, 'id'>): ProjectRow;
    update(id: number, patch: Partial<Omit<ProjectRow, 'id'>>): ProjectRow;
    get(id: number): ProjectRow | undefined;
    list(): ProjectRow[];
  };
  tasks: {
    insert(t: TaskInsert): TaskRow;
    update(id: number, patch: Partial<Omit<TaskRow, 'id'>>): TaskRow;
    get(id: number): TaskRow | undefined;
    /** `automated`: only tasks an automation run created, or only the owner's own. */
    list(o?: {
      projectId?: number; agentId?: number; statuses?: TaskStatus[]; automated?: boolean; automationRunId?: number; jobId?: number;
      limit?: number;
    }): TaskRow[];
  };
  jobs: {
    insert(j: Omit<JobRow, 'id'>): JobRow;
    update(id: number, patch: Partial<Omit<JobRow, 'id'>>): JobRow;
    get(id: number): JobRow | undefined;
    /** Newest first. `ceo`: only jobs the owner gave the CEO (not a scheduled pipeline's). */
    list(o?: { projectId?: number; phases?: JobPhase[]; ceo?: boolean; automationRunId?: number; beforeId?: number; limit?: number }): JobRow[];
  };
  events: {
    append(taskId: number, kind: TaskEventKind, summary: string, detail?: unknown, at?: string): TaskEvent;
    list(taskId: number, o?: { beforeSeq?: number; limit?: number }): TaskEvent[];
    sumFinishedCostSince(iso: string): number;
    /** The agent's last message in the task, or null. */
    lastSaid(taskId: number): string | null;
  };
  automations: {
    insert(a: AutomationInsert): AutomationRow;
    update(id: number, patch: Partial<Omit<AutomationRow, 'id'>>): AutomationRow;
    /** Finds deleted ones too. */
    get(id: number): AutomationRow | undefined;
    /** Those not deleted, oldest first. */
    list(): AutomationRow[];
    steps(id: number): AutomationStepRow[];
    setSteps(id: number, steps: Array<Omit<AutomationStep, 'checkAfter'> & { checkAfter?: boolean }>): void;
  };
  automationRuns: {
    insert(r: AutomationRunInsert): AutomationRunRow;
    update(id: number, patch: Partial<Omit<AutomationRunRow, 'id'>>): AutomationRunRow;
    get(id: number): AutomationRunRow | undefined;
    /** Deletes a run that never got a task. */
    remove(id: number): void;
    latest(automationId: number): AutomationRunRow | undefined;
    /** Newest first. */
    list(automationId: number, o: { beforeId?: number; limit: number }): AutomationRunRow[];
    /** The newest task any of the automation's runs created. */
    latestTask(automationId: number): TaskRow | undefined;
    /** Permanently deletes all but the newest `keep` runs with their tasks and activity, never one whose task is unfinished. */
    prune(automationId: number, keep: number): number;
    /** Whether a run of any automation worked in the project's folder at some point since `since`. Reviews work elsewhere. */
    workedSince(projectId: number, since: string): boolean;
  };
  automationFiles: {
    /** Those first seen longest ago come first, then by name. */
    list(automationId: number): AutomationFileRow[];
    /** Adds a file's record, or replaces the one with its name. */
    put(automationId: number, f: Omit<AutomationFileRow, 'id' | 'automationId'>): void;
    /** Forgets these files, or all of the automation's. */
    remove(automationId: number, names?: string[]): void;
  };
  automationPulls: {
    /** Newest first. */
    list(automationId: number): AutomationPullRow[];
    get(id: number): AutomationPullRow | undefined;
    /** The pull request whose newest review is this run. */
    ofRun(runId: number): AutomationPullRow | undefined;
    insert(p: Omit<AutomationPullRow, 'id'>): AutomationPullRow;
    update(id: number, patch: Partial<Omit<AutomationPullRow, 'id'>>): AutomationPullRow;
    /** Forgets these, or all of the automation's. */
    remove(automationId: number, ids?: number[]): void;
  };
  approvals: {
    insert(a: Omit<Approval, 'id'>): Approval;
    get(id: number): Approval | undefined;
    resolve(id: number, status: 'approved' | 'denied' | 'cancelled', note: string | null, at: string): Approval;
    list(o?: { status?: Approval['status']; taskId?: number }): Approval[];
    cancelPending(at: string, taskId?: number): Approval[];
  };
  departments: {
    insert(d: DepartmentRow): DepartmentRow;
    get(slug: string): DepartmentRow | undefined;
    update(slug: string, patch: Partial<Omit<DepartmentRow, 'slug' | 'createdAt'>>): DepartmentRow;
    list(): DepartmentRow[];
    remove(slug: string): void;
  };
  /** Runs `fn` as one unit: if it throws, nothing it wrote stays. */
  transaction<T>(fn: () => T): T;
  close(): void;
}
