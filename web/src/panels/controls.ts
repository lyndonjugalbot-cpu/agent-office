import { REPLYABLE_STATUSES, RUN_STEP_LIMIT, type Provider, type TaskStatus } from '@agent-office/shared';

export interface TaskControls {
  stop: boolean;
  /**
   * "Retry" for failed tasks, "Resume" for stopped and interrupted ones (spec §2.2, §12), "Continue" for a task whose
   * run reached its step limit (no-budgets spec §3). All call resume.
   */
  resume: 'Retry' | 'Resume' | 'Continue' | null;
  reply: boolean;
}

/** Which task controls the Activity tab shows for a task status. */
export function taskControls(status: TaskStatus): TaskControls {
  return {
    stop: status === 'queued' || status === 'working' || status === 'waiting_for_you' || status === 'waiting_for_plan',
    resume: status === 'failed' ? 'Retry' : status === 'stopped' || status === 'interrupted' ? 'Resume' : status === 'limit_reached' ? 'Continue' : null,
    reply: REPLYABLE_STATUSES.includes(status),
  };
}

/** A task's size line: every run of every agent stops at the same step limit, and nothing is priced (no-budgets spec §3). */
export const STEP_LIMIT_TEXT = `Up to ${RUN_STEP_LIMIT} steps per run`;

/** The provider a task runs on: its fallback while it has one (spec §6), else its agent's. */
export function runningOn(task: { runningOn?: string | null }, agentProvider: Provider): Provider {
  return (task.runningOn as Provider | null | undefined) ?? agentProvider;
}
