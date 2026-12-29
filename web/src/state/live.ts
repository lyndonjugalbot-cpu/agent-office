import type { ServerEvent, StateSnapshot, TaskStatus } from '@agent-office/shared';

/** A task reaching one of these has its final cost, so the day's spend is refetched (spec §11.4). */
export const FINISHED: TaskStatus[] = ['done', 'failed', 'stopped', 'budget_reached', 'interrupted'];

export interface LiveSyncDeps {
  fetchState(): Promise<StateSnapshot>;
  setSnapshot(s: StateSnapshot): void;
  applyEvent(e: ServerEvent): void;
  /** The task's status in the current snapshot, if known (used to refetch only when a task newly finishes). */
  taskStatus(id: number): TaskStatus | undefined;
  onError(err: unknown): void;
}

/**
 * Keeps the snapshot and the live events consistent. Each refetch gets a sequence number, and only the newest
 * response is used. Events that arrive while a refetch is in flight are applied at once and also buffered, then
 * replayed on top of the fetched snapshot (every reducer case is an idempotent upsert, replace or remove), so a
 * response that was already stale when it landed cannot erase them.
 */
export function createLiveSync(d: LiveSyncDeps): { refetch(): void; onEvent(e: ServerEvent): void } {
  let seq = 0;
  let buffer: ServerEvent[] | null = null;

  const refetch = (): void => {
    const mine = ++seq;
    buffer ??= [];
    d.fetchState().then(
      (snapshot) => {
        if (mine !== seq) return; // a newer refetch is in flight and owns the buffer
        d.setSnapshot(snapshot);
        const pending = buffer ?? [];
        buffer = null;
        for (const e of pending) d.applyEvent(e);
      },
      (err: unknown) => {
        if (mine !== seq) return;
        buffer = null;
        d.onError(err);
      },
    );
  };

  const onEvent = (e: ServerEvent): void => {
    const prev = e.type === 'task.updated' ? d.taskStatus(e.task.id) : undefined;
    buffer?.push(e);
    d.applyEvent(e);
    if (e.type === 'task.updated' && FINISHED.includes(e.task.status) && prev !== e.task.status) refetch();
    // roster.updated carries only the status; the divisions (and a changed order) arrive through the snapshot.
    if (e.type === 'roster.updated') refetch();
  };

  return { refetch, onEvent };
}
