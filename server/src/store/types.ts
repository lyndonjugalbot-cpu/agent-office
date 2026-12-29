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

/** `scheduleJson` is a `Schedule`. `nextRunAt` is null while the automation is off. */
export interface AutomationRow {
  id: number; name: string; enabled: boolean; scheduleJson: string; nextRunAt: string | null; offReason: string | null;
  createdAt: string; updatedAt: string; deletedAt: string | null;
}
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
  id: number; automationId: number; trigger: 'schedule' | 'manual'; dueAt: string; createdAt: string;
  skipReason: SkipReason | null; skipCount: number; resumed: boolean; unattended: boolean; asksClosed: boolean;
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
    insert(a: Omit<AutomationRow, 'id'>): AutomationRow;
    update(id: number, patch: Partial<Omit<AutomationRow, 'id'>>): AutomationRow;
    /** Finds deleted ones too. */
    get(id: number): AutomationRow | undefined;
    /** Those not deleted, oldest first. */
    list(): AutomationRow[];
    steps(id: number): AutomationStepRow[];
    setSteps(id: number, steps: Array<Omit<AutomationStep, 'checkAfter'> & { checkAfter?: boolean }>): void;
  };
  automationRuns: {
    insert(r: Omit<AutomationRunRow, 'id'>): AutomationRunRow;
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
