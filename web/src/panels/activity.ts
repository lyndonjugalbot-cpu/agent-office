import type { Approval, TaskEvent } from '@agent-office/shared';

/** The one-line text of a timeline entry; `finished` shows the outcome, cost and turns. */
export function eventLine(e: TaskEvent): string {
  if (e.kind !== 'finished') return e.summary;
  const d = (e.detail ?? {}) as { costUsd?: unknown; numTurns?: unknown; subtype?: unknown };
  const head = d.subtype === 'success' || d.subtype === undefined ? 'Done' : e.summary;
  const cost = typeof d.costUsd === 'number' ? ` · $${d.costUsd.toFixed(2)}` : '';
  const turns = typeof d.numTurns === 'number' ? ` · ${d.numTurns} ${d.numTurns === 1 ? 'turn' : 'turns'}` : '';
  return `${head}${cost}${turns}`;
}

/**
 * The approval cards for a task. Pending ones come from the live snapshot (`live`); decided ones from the task view
 * (`fetched`). A pending row in the view that the snapshot no longer lists was just decided, so it is left out until
 * the view reloads with its outcome.
 */
export function mergeApprovals(fetched: Approval[], live: Approval[]): Approval[] {
  const liveById = new Map(live.map((a) => [a.id, a]));
  const fromView = fetched.filter((a) => a.status !== 'pending' || liveById.has(a.id)).map((a) => liveById.get(a.id) ?? a);
  const onlyLive = live.filter((a) => !fetched.some((f) => f.id === a.id));
  return [...fromView, ...onlyLive].sort((a, b) => a.id - b.id);
}
