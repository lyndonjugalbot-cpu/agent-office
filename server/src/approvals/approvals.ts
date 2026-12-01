import type { Approval } from '@agent-office/shared';
import { AbortError, NotFoundError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import type { Classification, ToolCall } from '../gate/types.js';
import type { Store } from '../store/types.js';

export interface ApprovalResult {
  approved: boolean;
  note: string | null;
}

interface Waiter {
  settle(r: ApprovalResult): void;
  fail(e: Error): void;
}

/** Holds risky agent actions until the owner approves or denies them (spec §8.2). */
export class Approvals {
  private waiters = new Map<number, Waiter>();
  private readonly now: () => Date;

  constructor(
    private d: {
      store: Store;
      events: EventBus;
      onPendingChanged: (taskId: number, pending: number) => void;
      now?: () => Date;
    },
  ) {
    this.now = d.now ?? (() => new Date());
  }

  request(taskId: number, call: ToolCall, c: Classification, signal: AbortSignal): Promise<ApprovalResult> {
    const { store, events } = this.d;
    const row = store.approvals.insert({
      taskId,
      toolName: call.toolName,
      input: call.input,
      summary: c.summary,
      rule: c.rule,
      status: 'pending',
      note: null,
      createdAt: this.now().toISOString(),
      resolvedAt: null,
    });
    events.emit({ type: 'approval.created', approval: row });
    this.notify(taskId);

    return new Promise<ApprovalResult>((resolve, reject) => {
      const onAbort = () => {
        // The row may already be resolved by the owner a moment earlier; then there is nothing to cancel.
        this.cancelRows(store.approvals.get(row.id)?.status === 'pending' ? [row.id] : []);
        this.waiters.get(row.id)?.fail(new AbortError('Approval cancelled'));
        this.waiters.delete(row.id);
      };
      const cleanup = () => signal.removeEventListener('abort', onAbort);
      this.waiters.set(row.id, {
        settle: (r) => { cleanup(); resolve(r); },
        fail: (e) => { cleanup(); reject(e); },
      });
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  resolve(id: number, decision: 'approve' | 'deny', note?: string): Approval {
    const { store, events } = this.d;
    if (!store.approvals.get(id)) throw new NotFoundError(`approval ${id} not found`);
    // The store only changes a still-pending row, so two concurrent resolves cannot both win.
    const row = store.approvals.resolve(id, decision === 'approve' ? 'approved' : 'denied', note ?? null, this.now().toISOString());
    events.emit({ type: 'approval.resolved', approval: row });
    this.notify(row.taskId);
    const w = this.waiters.get(id);
    this.waiters.delete(id);
    w?.settle({ approved: decision === 'approve', note: row.note });
    return row;
  }

  cancelForTask(taskId: number): void {
    this.cancelRows(undefined, taskId);
  }

  cancelAllPending(): void {
    this.cancelRows();
  }

  pending(): Approval[] {
    return this.d.store.approvals.list({ status: 'pending' });
  }

  /** Cancels pending rows (all, one task, or the given ids) and rejects any live waiters. */
  private cancelRows(ids?: number[], taskId?: number): void {
    if (ids && ids.length === 0) return;
    const { store, events } = this.d;
    const at = this.now().toISOString();
    let cancelled: Approval[];
    if (ids) {
      cancelled = ids.map((id) => store.approvals.resolve(id, 'cancelled', null, at));
    } else {
      cancelled = store.approvals.cancelPending(at, taskId);
    }
    const tasks = new Set<number>();
    for (const a of cancelled) {
      events.emit({ type: 'approval.resolved', approval: a });
      tasks.add(a.taskId);
      const w = this.waiters.get(a.id);
      this.waiters.delete(a.id);
      w?.fail(new AbortError('Approval cancelled'));
    }
    for (const t of tasks) this.notify(t);
  }

  private notify(taskId: number): void {
    this.d.onPendingChanged(taskId, this.d.store.approvals.list({ status: 'pending', taskId }).length);
  }
}
