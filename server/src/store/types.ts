import type { Approval, HiredAgent, Project, Task, TaskEvent, TaskEventKind, TaskStatus } from '@agent-office/shared';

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
export type TaskRow = Omit<Task, 'currentAction' | 'runningOn'> & {
  nextPrompt: string | null; sessionCostUsd: number; sessionProvider: string | null;
  /** The provider the task runs on after a fallback (spec §6); null: its agent's own. */
  runProvider: string | null;
};
export type TaskInsert = Omit<TaskRow, 'id' | 'sessionCostUsd' | 'sessionProvider' | 'runProvider'> & {
  sessionCostUsd?: number; sessionProvider?: string | null; runProvider?: string | null;
};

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
    list(o?: { projectId?: number; agentId?: number; statuses?: TaskStatus[]; limit?: number }): TaskRow[];
  };
  events: {
    append(taskId: number, kind: TaskEventKind, summary: string, detail?: unknown, at?: string): TaskEvent;
    list(taskId: number, o?: { beforeSeq?: number; limit?: number }): TaskEvent[];
    sumFinishedCostSince(iso: string): number;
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
  close(): void;
}
