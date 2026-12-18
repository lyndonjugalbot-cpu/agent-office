import { PROVIDER_TURN_CAP, REPLYABLE_STATUSES, type Provider, type TaskStatus } from '@agent-office/shared';
import { usageText } from './budget';

export interface TaskControls {
  stop: boolean;
  /**
   * "Retry" for failed tasks, "Resume" for stopped and interrupted ones (spec §2.2, §12); "Continue" for a task on a
   * provider without a cost (ChatGPT) at its step cap. All call resume.
   */
  resume: 'Retry' | 'Resume' | 'Continue' | null;
  /** "Continue with +$" when a Claude task ran out of budget. */
  continueWithBudget: boolean;
  reply: boolean;
}

/** Which task controls the Activity tab shows for a task status, on its agent's provider. */
export function taskControls(status: TaskStatus, provider: Provider = 'claude'): TaskControls {
  const capped = status === 'budget_reached';
  const priced = provider === 'claude';
  return {
    stop: status === 'queued' || status === 'working' || status === 'waiting_for_you' || status === 'waiting_for_plan',
    resume: status === 'failed' ? 'Retry' : status === 'stopped' || status === 'interrupted' ? 'Resume' : capped && !priced ? 'Continue' : null,
    continueWithBudget: capped && priced,
    reply: REPLYABLE_STATUSES.includes(status),
  };
}

/** A task's size line: Claude's dollar estimate against its cap, or the step cap of a provider that reports no cost. */
export function sizeText(costUsd: number, budgetUsd: number, provider: Provider): string {
  if (provider !== 'claude') return `Up to ${PROVIDER_TURN_CAP} steps per run`;
  return `${usageText(costUsd)} of $${budgetUsd.toFixed(2)} cap`;
}

/** A task's cost in its history row, or null when its provider reports none. */
export function costText(costUsd: number, provider: Provider): string | null {
  return provider === 'claude' ? usageText(costUsd) : null;
}

/** The provider a task runs on: its fallback while it has one (spec §6), else its agent's. */
export function runningOn(task: { runningOn?: string | null }, agentProvider: Provider): Provider {
  return (task.runningOn as Provider | null | undefined) ?? agentProvider;
}
