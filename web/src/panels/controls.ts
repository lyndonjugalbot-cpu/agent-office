import { REPLYABLE_STATUSES, type TaskStatus } from '@agent-office/shared';

export interface TaskControls {
  stop: boolean;
  /** "Retry" for failed tasks, "Resume" for stopped and interrupted ones (spec §2.2, §12); both call resume. */
  resume: 'Retry' | 'Resume' | null;
  /** "Continue with +$" when the task ran out of budget. */
  continueWithBudget: boolean;
  reply: boolean;
}

/** Which task controls the Activity tab shows for a task status. */
export function taskControls(status: TaskStatus): TaskControls {
  return {
    stop: status === 'queued' || status === 'working' || status === 'waiting_for_you' || status === 'waiting_for_plan',
    resume: status === 'failed' ? 'Retry' : status === 'stopped' || status === 'interrupted' ? 'Resume' : null,
    continueWithBudget: status === 'budget_reached',
    reply: REPLYABLE_STATUSES.includes(status),
  };
}
