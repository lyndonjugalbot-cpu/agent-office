import type { Approval, TaskEvent } from '@agent-office/shared';
import { usageText } from './budget';

/** The one-line text of a timeline entry; `finished` shows the outcome, cost and turns. */
export function eventLine(e: TaskEvent): string {
  if (e.kind === 'replied') return `You: ${e.summary}`;
  if (e.kind !== 'finished') return e.summary;
  const d = (e.detail ?? {}) as { costUsd?: unknown; numTurns?: unknown; subtype?: unknown; provider?: unknown };
  const head = d.subtype === 'success' || d.subtype === undefined ? 'Done' : e.summary;
  // Only Claude reports a cost; another provider's run (its detail names the provider) has none to show.
  const cost = typeof d.costUsd === 'number' && d.provider === undefined ? ` · ${usageText(d.costUsd)}` : '';
  const turns = typeof d.numTurns === 'number' ? ` · ${d.numTurns} ${d.numTurns === 1 ? 'turn' : 'turns'}` : '';
  return `${head}${cost}${turns}`;
}

/** An action another provider took inside its sandbox, with nothing asked (spec §7). */
export function isSandboxed(e: TaskEvent): boolean {
  return e.kind === 'action' && (e.detail as { sandboxed?: unknown } | null)?.sandboxed === true;
}

/** One approval card: `decided` means it just left the pending list and its outcome has not loaded yet. */
export interface ApprovalCardModel {
  approval: Approval;
  decided: boolean;
}

/**
 * The approval cards for a task. Pending ones come from the live snapshot (`live`); decided ones from the task view
 * (`fetched`). A pending row in the view that the snapshot no longer lists was just decided: it keeps its place,
 * marked decided, until the view reloads with its outcome, so the cards around it do not jump.
 */
export function mergeApprovals(fetched: Approval[], live: Approval[]): ApprovalCardModel[] {
  const liveById = new Map(live.map((a) => [a.id, a]));
  const fromView = fetched.map((a) => {
    const now = liveById.get(a.id);
    return now ? { approval: now, decided: false } : { approval: a, decided: a.status === 'pending' };
  });
  const onlyLive = live.filter((a) => !fetched.some((f) => f.id === a.id)).map((a) => ({ approval: a, decided: false }));
  return [...fromView, ...onlyLive].sort((a, b) => a.approval.id - b.approval.id);
}
