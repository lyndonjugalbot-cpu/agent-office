import { AWAY_MESSAGE, type Approval } from '@agent-office/shared';
import { AbortError } from '../errors.js';
import type { EventBus } from '../events/bus.js';
import type { Classification, ToolCall } from '../gate/types.js';
import { redactSecrets } from '../redact.js';
import type { Store } from '../store/types.js';

/** How long an unattended run waits for the owner's answer. */
export const APPROVAL_WAIT_MS = 15 * 60_000;

/** An automation's run that the owner hasn't taken over. */
export interface UnattendedRun {
  /** One of its approvals went unanswered, so later ones are declined at once. */
  asksClosed: boolean;
  closeAsks(): void;
}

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
      /** The unattended run a task belongs to; null when the owner is there to answer, however long it takes. */
      unattended?: (taskId: number) => UnattendedRun | null;
      waitMs?: number;
      now?: () => Date;
    },
  ) {
    this.now = d.now ?? (() => new Date());
  }

  request(taskId: number, call: ToolCall, c: Classification, signal: AbortSignal): Promise<ApprovalResult> {
    const { store, events } = this.d;
    const run = this.d.unattended?.(taskId) ?? null;
    const at = this.now().toISOString();
    const asked = { taskId, toolName: call.toolName, input: call.input, summary: c.summary, rule: c.rule, createdAt: at };
    if (run?.asksClosed && !signal.aborted) {
      const declined = store.approvals.insert({ ...asked, status: 'denied', note: AWAY_MESSAGE, resolvedAt: at });
      this.taskEvent(declined, `Declined while you were away: ${declined.summary}`);
      return Promise.resolve({ approved: false, note: AWAY_MESSAGE });
    }
    const row = store.approvals.insert({ ...asked, status: 'pending', note: null, resolvedAt: null });
    let timer: NodeJS.Timeout | undefined;
    const onAbort = () => {
      // Never let an exception escape the listener, and always fail the waiter.
      try {
        // The row may already be resolved by the owner a moment earlier; then there is nothing to cancel.
        this.cancelRows(store.approvals.get(row.id)?.status === 'pending' ? [row.id] : []);
      } catch (e) {
        console.error('Approvals: cancelling on abort failed:', e);
      } finally {
        const w = this.waiters.get(row.id);
        this.waiters.delete(row.id);
        w?.fail(new AbortError('Approval cancelled'));
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    };
    // The waiter is registered before anyone hears of the approval, so a listener that answers it at once is heard.
    const answer = new Promise<ApprovalResult>((resolve, reject) => {
      this.waiters.set(row.id, {
        settle: (r) => { cleanup(); resolve(r); },
        fail: (e) => { cleanup(); reject(e); },
      });
    });
    this.taskEvent(row, `Asked to ${row.summary.charAt(0).toLowerCase()}${row.summary.slice(1)}`);
    events.emit({ type: 'approval.created', approval: row });
    this.notify(taskId);
    // Still waiting (nobody answered while being told): follow the signal.
    if (this.waiters.has(row.id)) {
      if (signal.aborted) onAbort();
      else {
        signal.addEventListener('abort', onAbort, { once: true });
        if (run) {
          timer = setTimeout(() => this.giveUp(row.id, run), this.d.waitMs ?? APPROVAL_WAIT_MS);
          timer.unref(); // the wait alone never keeps the process alive
        }
      }
    }
    return answer;
  }

  /** Nobody answered in time. Runs in a timer, so it must never throw: that would end the whole app. */
  private giveUp(id: number, run: UnattendedRun): void {
    try {
      run.closeAsks();
      this.resolve(id, 'deny', AWAY_MESSAGE);
    } catch (e) {
      console.error('Approvals: declining an unanswered approval failed:', e);
      const w = this.waiters.get(id);
      this.waiters.delete(id);
      w?.settle({ approved: false, note: AWAY_MESSAGE });
    }
  }

  resolve(id: number, decision: 'approve' | 'deny', note?: string): Approval {
    const { store, events } = this.d;
    // The store throws NotFoundError for an unknown id and only changes a still-pending row (else ConflictError), so two concurrent resolves cannot both win.
    const row = store.approvals.resolve(id, decision === 'approve' ? 'approved' : 'denied', note ?? null, this.now().toISOString());
    const w = this.waiters.get(id);
    this.waiters.delete(id);
    w?.settle({ approved: decision === 'approve', note: row.note });
    this.taskEvent(row, row.status === 'approved' ? 'Approved' : row.note?.trim() ? `Denied: ${row.note.trim()}` : 'Denied');
    events.emit({ type: 'approval.resolved', approval: row });
    this.notify(row.taskId);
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
      tasks.add(a.taskId);
      const w = this.waiters.get(a.id);
      this.waiters.delete(a.id);
      w?.fail(new AbortError('Approval cancelled'));
    }
    for (const a of cancelled) {
      this.taskEvent(a, 'Cancelled');
      events.emit({ type: 'approval.resolved', approval: a });
    }
    for (const t of tasks) this.notify(t);
  }

  /** The task's activity log entry for an approval (spec §7): stored, then sent as task.event. Never throws. */
  private taskEvent(a: Approval, summary: string): void {
    try {
      const text = redactSecrets(summary);
      const event = this.d.store.events.append(a.taskId, 'approval', text, { approvalId: a.id, status: a.status }, this.now().toISOString());
      this.d.events.emit({ type: 'task.event', event });
    } catch (e) {
      console.error('Approvals: recording the approval event failed:', e);
    }
  }

  private notify(taskId: number): void {
    try {
      this.d.onPendingChanged(taskId, this.d.store.approvals.list({ status: 'pending', taskId }).length);
    } catch (e) {
      console.error('Approvals: onPendingChanged failed:', e);
    }
  }
}
