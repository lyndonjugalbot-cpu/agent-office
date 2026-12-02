import type { Task, TaskStatus } from '@agent-office/shared';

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

/** The status of the agent's newest task that is not done or stopped (ties on createdAt: higher id is newer), else idle. */
export function agentStatus(agentId: number, tasks: Task[]): AgentStatus {
  let newest: Task | null = null;
  for (const t of tasks) {
    if (t.agentId !== agentId || t.status === 'done' || t.status === 'stopped') continue;
    if (!newest || t.createdAt > newest.createdAt || (t.createdAt === newest.createdAt && t.id > newest.id)) newest = t;
  }
  return newest ? newest.status : 'idle';
}
