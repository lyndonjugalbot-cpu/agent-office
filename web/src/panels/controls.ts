import { REPLYABLE_STATUSES, type TaskStatus } from '@agent-office/shared';

export interface TaskControls {
  stop: boolean;
  /** "Retry" for failed and interrupted tasks, "Resume" for stopped ones; both call resume. */
  resume: 'Retry' | 'Resume' | null;
  /** "Continue with +$" when the task ran out of budget. */
  continueWithBudget: boolean;
  reply: boolean;
}

/** Which task controls the Activity tab shows for a task status. */
export function taskControls(status: TaskStatus): TaskControls {
  return {
    stop: status === 'queued' || status === 'working' || status === 'waiting_for_you',
    resume: status === 'failed' || status === 'interrupted' ? 'Retry' : status === 'stopped' ? 'Resume' : null,
    continueWithBudget: status === 'budget_reached',
    reply: REPLYABLE_STATUSES.includes(status),
  };
}
