import type { PullView } from '@agent-office/shared';
import { statusLabel } from '../status';

const TASK: Partial<Record<NonNullable<PullView['taskStatus']>, string>> = {
  queued: 'Waiting to start', working: 'Reviewing', waiting_for_plan: 'Waiting for your Claude plan',
};

function statusOf(p: PullView, enabled: boolean): string {
  switch (p.status) {
    case 'waiting': return enabled ? 'Waiting for its turn' : 'Not reviewed';
    case 'draft': return enabled ? "Draft: waits until it's ready" : 'Draft, not reviewed';
    case 'outsider': return 'From outside the team';
    case 'skipped': return p.state === 'merged' ? 'Skipped: it was merged first' : 'Skipped: it was closed first';
    case 'reviewing': return p.taskStatus ? TASK[p.taskStatus] ?? statusLabel(p.taskStatus) : 'Reviewing';
    case 'ready': return 'Review ready';
    case 'posted': return 'Posted';
    case 'ended': return p.taskStatus ? statusLabel(p.taskStatus) : "Couldn't start";
  }
}

/** What a pull request's row says (GitHub trigger spec §10). `enabled`: its automation is on, so what waits gets its turn. */
export function pullLine(p: PullView, enabled: boolean): { status: string; notes: string[] } {
  const ended = p.status === 'skipped' || p.state === 'open' ? [] : [p.state === 'merged' ? 'Merged' : 'Closed'];
  return { status: statusOf(p, enabled), notes: [...ended, ...(p.changed ? ['Changed since its review'] : [])] };
}

/** What the button that starts a review says; null while one is going. */
export function reviewAction(p: PullView): 'Review' | 'Review anyway' | 'Review again' | null {
  if (p.status === 'reviewing') return null;
  if (p.status === 'skipped') return 'Review anyway';
  return p.status === 'ready' || p.status === 'posted' || p.status === 'ended' ? 'Review again' : 'Review';
}

/** The text box with a review. `from`: the agent's text that it started with. */
export interface ReviewBox { from: string | null; text: string }
export const emptyBox: ReviewBox = { from: null, text: '' };

/** The owner changed the text. */
export const isChanged = (b: ReviewBox): boolean => b.text !== (b.from ?? '');

/** The agent's text as it is now goes into the box, unless the owner changed what is in it. Null: it has none now. */
export const withAgentText = (b: ReviewBox, text: string | null): ReviewBox => (text === null || text === b.from || isChanged(b) ? b : { from: text, text });

/** The agent wrote another version than the one the owner is changing. */
export const hasNewer = (b: ReviewBox, text: string | null): boolean => text !== null && b.from !== null && text !== b.from;
