import { ACTIVE_STATUSES, formatResetTime, type Task, type TaskStatus } from '@agent-office/shared';

export type AgentStatus = TaskStatus | 'idle';

const LABELS: Record<AgentStatus, string> = {
  idle: 'Idle',
  queued: 'Queued',
  working: 'Working',
  waiting_for_you: 'Waiting for you',
  waiting_for_plan: 'Waiting for plan',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
  budget_reached: 'Reached its size cap',
  interrupted: 'Interrupted',
};

export const statusLabel = (s: AgentStatus): string => LABELS[s];

/** The status line shown beside an agent or task; while waiting for the plan it adds when the limit lifts. */
export function statusText(status: AgentStatus, limitedUntil: string | null, now: Date, timeZone?: string): string {
  if (status !== 'waiting_for_plan' || !limitedUntil) return statusLabel(status);
  return `${statusLabel(status)} · ${formatResetTime(new Date(limitedUntil), now, timeZone)}`;
}

/** Statuses that show a red marker in the office until the owner opens the task. */
export const ALERT_STATUSES: TaskStatus[] = ['failed', 'budget_reached', 'interrupted'];

const newer = (a: Task, b: Task): boolean => a.createdAt > b.createdAt || (a.createdAt === b.createdAt && a.id > b.id);

/**
 * The task that sets the agent's status: its active one (working or waiting for the owner; the server runs at most
 * one per agent) if any, then one waiting for the plan, otherwise its newest task that is not done or stopped (ties on createdAt: higher id is newer).
 * So a task queued (or failed at once) behind an active one never hides it.
 */
export function statusTask(agentId: number, tasks: Task[]): Task | null {
  let active: Task | null = null;
  let waiting: Task | null = null;
  let newest: Task | null = null;
  for (const t of tasks) {
    if (t.agentId !== agentId || t.status === 'done' || t.status === 'stopped') continue;
    if (ACTIVE_STATUSES.includes(t.status) && (!active || newer(t, active))) active = t;
    if (t.status === 'waiting_for_plan' && (!waiting || newer(t, waiting))) waiting = t;
    if (!newest || newer(t, newest)) newest = t;
  }
  return active ?? waiting ?? newest;
}

export function agentStatus(agentId: number, tasks: Task[]): AgentStatus {
  return statusTask(agentId, tasks)?.status ?? 'idle';
}

/** The agent's current action, shown only while its status task is working or waiting for the owner. */
export function currentAction(agentId: number, tasks: Task[]): string | null {
  const t = statusTask(agentId, tasks);
  return t && ACTIVE_STATUSES.includes(t.status) ? t.currentAction : null;
}
