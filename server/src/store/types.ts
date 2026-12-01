import type { Approval, HiredAgent, Project, Task, TaskEvent, TaskEventKind, TaskStatus } from '@agent-office/shared';

export type AgentRow = Omit<HiredAgent, 'personaUpdateAvailable'> & { personaSnapshot: string };
export type ProjectRow = Omit<Project, 'folderExists' | 'hasGit'>;
export type TaskRow = Omit<Task, 'currentAction'> & { nextPrompt: string | null };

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
    insert(t: Omit<TaskRow, 'id'>): TaskRow;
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
  close(): void;
}
