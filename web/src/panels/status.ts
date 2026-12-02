import { ACTIVE_STATUSES, type Task, type TaskStatus } from '@agent-office/shared';

export type AgentStatus = TaskStatus | 'idle';

const LABELS: Record<AgentStatus, string> = {
  idle: 'Idle',
  queued: 'Queued',
  working: 'Working',
  waiting_for_you: 'Waiting for you',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
  budget_reached: 'Budget reached',
  interrupted: 'Interrupted',
};

export const statusLabel = (s: AgentStatus): string => LABELS[s];

/** Statuses that show a red marker in the office until the owner opens the task. */
export const ALERT_STATUSES: TaskStatus[] = ['failed', 'budget_reached', 'interrupted'];

/** The agent's newest task that is not done or stopped (ties on createdAt: higher id is newer), if any. */
export function statusTask(agentId: number, tasks: Task[]): Task | null {
  let newest: Task | null = null;
  for (const t of tasks) {
    if (t.agentId !== agentId || t.status === 'done' || t.status === 'stopped') continue;
    if (!newest || t.createdAt > newest.createdAt || (t.createdAt === newest.createdAt && t.id > newest.id)) newest = t;
  }
  return newest;
}

export function agentStatus(agentId: number, tasks: Task[]): AgentStatus {
  return statusTask(agentId, tasks)?.status ?? 'idle';
}

/** The agent's current action, shown only while its status task is working or waiting for the owner. */
export function currentAction(agentId: number, tasks: Task[]): string | null {
  const t = statusTask(agentId, tasks);
  return t && ACTIVE_STATUSES.includes(t.status) ? t.currentAction : null;
}
