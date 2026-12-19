import { ACTIVE_STATUSES, ACTIVITY_PAGE, BUDGET_MAX_USD, BUDGET_MIN_USD, PROVIDER_LABELS, type Approval, type Task, type TaskEvent } from '@agent-office/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { ApprovalCard } from './ApprovalCard';
import { eventLine, isSandboxed, mergeApprovals } from './activity';
import { BUDGET_HINT, parseBudget } from './budget';
import { runningOn, sizeText, taskControls } from './controls';
import { ALERT_STATUSES, statusText } from './status';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);
const NO_EVENTS: TaskEvent[] = [];

/** A task's timeline (newest page, then live events), its approval cards and its controls. Remount per task. */
export function ActivityTab({ taskId }: { taskId: number | null }) {
  if (taskId === null) return <p className="text-sm text-muted">No task yet. Give this agent one in the Task tab.</p>;
  return <TaskActivity key={taskId} taskId={taskId} />;
}

function TaskActivity({ taskId }: { taskId: number }) {
  // The snapshot only keeps recent tasks, so an older task comes from the task view (or the last live row seen); the
  // snapshot row wins when present (live).
  const snapshotTask = useOffice((s) => s.snapshot!.tasks.find((t) => t.id === taskId));
  const connected = useOffice((s) => s.connected);
  const limitedUntil = useOffice((s) => s.snapshot!.planUsage.limitedUntil);
  const pending = useOffice((s) => s.snapshot!.approvals);
  const defaultBudget = useOffice((s) => s.snapshot!.settings.defaultBudgetUsd);
  const team = useOffice((s) => s.snapshot!.team);
  const events = useOffice((s) => s.events[taskId]) ?? NO_EVENTS;
  const addEvents = useOffice((s) => s.addEvents);
  const markAlertSeen = useOffice((s) => s.markAlertSeen);
  const [fetchedTask, setFetchedTask] = useState<Task | null>(null);
  const [fetched, setFetched] = useState<Approval[]>([]);
  const [retry, setRetry] = useState(0);
  const [earlierBusy, setEarlierBusy] = useState(false);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [extra, setExtra] = useState(String(defaultBudget));
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const firstLoad = useRef(true);

  // Reload the task when an approval event arrives (decided approvals show their outcome) and whenever the live
  // connection (re)opens: events sent while it was down are missed, and the merge by seq makes the refetch safe.
  const approvalEvents = events.filter((e) => e.kind === 'approval').length;
  useEffect(() => {
    // While disconnected a refetch would only fail; the reopen of the connection refetches.
    if (!connected) return;
    let current = true;
    api.task(taskId).then(
      (view) => {
        if (!current) return;
        addEvents(taskId, view.events);
        setFetchedTask(view.task);
        setFetched(view.approvals);
        if (firstLoad.current) setHasEarlier(view.events.length >= ACTIVITY_PAGE);
        firstLoad.current = false;
        setLoadError(null);
      },
      (e: unknown) => current && setLoadError(errText(e, 'Could not load this task')),
    );
    return () => {
      current = false;
    };
  }, [taskId, approvalEvents, connected, retry, addEvents]);

  const showEarlier = async (): Promise<void> => {
    if (earlierBusy) return;
    setEarlierBusy(true);
    try {
      const view = await api.task(taskId, events[0]?.seq);
      addEvents(taskId, view.events);
      setHasEarlier(view.events.length >= ACTIVITY_PAGE);
    } catch (e) {
      setLoadError(errText(e, 'Could not load earlier activity'));
    } finally {
      setEarlierBusy(false);
    }
  };

  const run = async (action: () => Promise<unknown>, fallback: string): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setActionError(errText(e, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // A task outside the snapshot window comes back into it while it runs (a reply, a resume) and leaves again when it
  // ends; keep the last live row seen, so the tab does not fall back to the view it loaded first.
  useEffect(() => {
    if (snapshotTask) setFetchedTask(snapshotTask);
  }, [snapshotTask]);
  const task = snapshotTask ?? fetchedTask;
  // Opening a failed, over-budget or interrupted task clears its red marker in the office.
  const alert = !!task && ALERT_STATUSES.includes(task.status);
  const finishedAt = task?.finishedAt ?? null;
  useEffect(() => {
    if (alert) markAlertSeen(taskId, finishedAt);
  }, [taskId, alert, finishedAt, markAlertSeen]);

  if (!task) {
    return loadError ? (
      <div className="space-y-2 text-sm">
        <p role="alert" className="text-danger">{loadError}</p>
        <button data-testid="activity-retry" className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1" onClick={() => setRetry((n) => n + 1)}>Retry</button>
      </div>
    ) : (
      <p className="text-sm text-muted">Loading the task…</p>
    );
  }

  const cards = mergeApprovals(fetched, pending.filter((a) => a.taskId === taskId));

  const own = team.find((a) => a.id === task.agentId)?.provider ?? 'claude';
  const provider = runningOn(task, own);
  const c = taskControls(task.status, provider);
  const extraUsd = parseBudget(extra);
  const btn = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 text-sm hover:border-accent disabled:opacity-50';
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="task-status" className="rounded-full border border-line bg-surface px-2 py-0.5 font-medium">{statusText(task.status, limitedUntil, new Date())}</span>
        <span data-testid="task-size" className="text-xs text-muted">{sizeText(task.costUsd, task.budgetUsd, provider)}</span>
        {provider !== own && ACTIVE_STATUSES.includes(task.status) && (
          <span data-testid="task-running-on" className="rounded-full border border-warn px-2 py-0.5 text-xs text-warn">Running on {PROVIDER_LABELS[provider]}</span>
        )}
        <span className="flex-1" />
        {c.stop && <button data-testid="task-stop" disabled={busy} className={btn} onClick={() => void run(() => api.stop(taskId), 'Could not stop the task')}>Stop</button>}
        {c.resume && <button data-testid="task-resume" disabled={busy} className={btn} onClick={() => void run(() => api.resume(taskId), 'Could not resume the task')}>{c.resume}</button>}
      </div>
      <p className="text-ink">{task.instructions}</p>
      {task.error && <p data-testid="task-error" className="text-danger">{task.error}</p>}
      {c.continueWithBudget && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-muted">Add (USD)
            <input data-testid="continue-budget" type="number" min={BUDGET_MIN_USD} max={BUDGET_MAX_USD} step="0.01" value={extra}
              onChange={(e) => setExtra(e.target.value)} className="ml-2 w-20 rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1 text-sm text-ink" />
          </label>
          <button data-testid="task-continue" disabled={busy || extraUsd === null} className={btn}
            onClick={() => extraUsd !== null && void run(() => api.resume(taskId, extraUsd), 'Could not continue the task')}>Continue with +$</button>
          <span data-testid="continue-hint" className={`text-xs ${extraUsd === null ? 'text-warn' : 'text-muted'}`}>{BUDGET_HINT}</span>
        </div>
      )}
      {actionError && <p role="alert" className="text-danger">{actionError}</p>}
      {loadError && <p role="alert" className="text-danger">{loadError}</p>}
      {hasEarlier && <button data-testid="activity-earlier" disabled={earlierBusy} className={btn} onClick={() => void showEarlier()}>Show earlier</button>}
      <ul className="space-y-1">
        {events.map((e) => (
          <li key={e.seq} data-testid="activity-line" data-kind={e.kind}
            className={e.kind === 'said' || e.kind === 'replied' ? 'whitespace-pre-wrap rounded-lg bg-night-2 p-2' : e.kind === 'provider' ? 'text-xs font-medium text-warn' : e.kind === 'action_failed' ? 'text-xs text-danger' : 'text-xs text-muted'}>
            {eventLine(e)}
            {isSandboxed(e) && (
              <span data-testid="activity-sandboxed" title="Ran inside its sandbox: the project folder only, no internet"
                className="ml-2 rounded-full border border-line px-1.5 text-[10px] uppercase tracking-wide">sandboxed</span>
            )}
          </li>
        ))}
      </ul>
      {cards.map(({ approval: a, decided }) => <ApprovalCard key={a.id} approval={a} decided={decided} />)}
      {c.reply && (
        <form className="flex gap-2" onSubmit={(e) => {
          e.preventDefault();
          void run(() => api.reply(taskId, reply.trim()), 'Could not send the reply').then((ok) => ok && setReply(''));
        }}>
          <input data-testid="reply-text" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to continue"
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1" />
          <button data-testid="reply-submit" type="submit" disabled={busy || !reply.trim()} className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 disabled:opacity-50">Send</button>
        </form>
      )}
    </div>
  );
}
