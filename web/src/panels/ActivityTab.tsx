import { ACTIVITY_PAGE, type Approval, type TaskEvent } from '@agent-office/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { ApprovalCard } from './ApprovalCard';
import { taskControls } from './controls';
import { statusLabel } from './status';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);
const NO_EVENTS: TaskEvent[] = [];

/** The one-line text of a timeline entry; `finished` shows the outcome, cost and turns. */
export function eventLine(e: TaskEvent): string {
  if (e.kind !== 'finished') return e.summary;
  const d = (e.detail ?? {}) as { costUsd?: unknown; numTurns?: unknown; subtype?: unknown };
  const head = d.subtype === 'success' || d.subtype === undefined ? 'Done' : e.summary;
  const cost = typeof d.costUsd === 'number' ? ` · $${d.costUsd.toFixed(2)}` : '';
  const turns = typeof d.numTurns === 'number' ? ` · ${d.numTurns} ${d.numTurns === 1 ? 'turn' : 'turns'}` : '';
  return `${head}${cost}${turns}`;
}

/** A task's timeline (newest page, then live events), its approval cards and its controls. Remount per task. */
export function ActivityTab({ taskId }: { taskId: number | null }) {
  if (taskId === null) return <p className="text-sm text-slate-400">No task yet. Give this agent one in the Task tab.</p>;
  return <TaskActivity key={taskId} taskId={taskId} />;
}

function TaskActivity({ taskId }: { taskId: number }) {
  const task = useOffice((s) => s.snapshot!.tasks.find((t) => t.id === taskId));
  const pending = useOffice((s) => s.snapshot!.approvals);
  const defaultBudget = useOffice((s) => s.snapshot!.settings.defaultBudgetUsd);
  const events = useOffice((s) => s.events[taskId]) ?? NO_EVENTS;
  const addEvents = useOffice((s) => s.addEvents);
  const [fetched, setFetched] = useState<Approval[]>([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [extra, setExtra] = useState(String(defaultBudget));
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const firstLoad = useRef(true);

  // Reload the task when an approval event arrives, so decided approvals show their outcome.
  const approvalEvents = events.filter((e) => e.kind === 'approval').length;
  useEffect(() => {
    let current = true;
    api.task(taskId).then(
      (view) => {
        if (!current) return;
        addEvents(taskId, view.events);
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
  }, [taskId, approvalEvents, addEvents]);

  const showEarlier = async (): Promise<void> => {
    try {
      const view = await api.task(taskId, events[0]?.seq);
      addEvents(taskId, view.events);
      setHasEarlier(view.events.length >= ACTIVITY_PAGE);
    } catch (e) {
      setLoadError(errText(e, 'Could not load earlier activity'));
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

  if (!task) return <p className="text-sm text-slate-400">This task is no longer available.</p>;

  // Pending ones come from the live snapshot; decided ones from the task view (a pending row there that the
  // snapshot no longer lists was just decided, and shows once the view reloads).
  const live = new Map(pending.filter((a) => a.taskId === taskId).map((a) => [a.id, a]));
  const cards = [...fetched.filter((a) => a.status !== 'pending' || live.has(a.id)).map((a) => live.get(a.id) ?? a),
    ...[...live.values()].filter((a) => !fetched.some((f) => f.id === a.id))].sort((a, b) => a.id - b.id);

  const c = taskControls(task.status);
  const btn = 'rounded bg-slate-700 px-3 py-1 text-sm hover:bg-slate-600 disabled:opacity-50';
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="task-status" className="rounded bg-slate-800 px-2 py-0.5 font-medium">{statusLabel(task.status)}</span>
        <span className="text-xs text-slate-400">${task.costUsd.toFixed(2)} of ${task.budgetUsd.toFixed(2)}</span>
        <span className="flex-1" />
        {c.stop && <button data-testid="task-stop" disabled={busy} className={btn} onClick={() => void run(() => api.stop(taskId), 'Could not stop the task')}>Stop</button>}
        {c.resume && <button data-testid="task-resume" disabled={busy} className={btn} onClick={() => void run(() => api.resume(taskId), 'Could not resume the task')}>{c.resume}</button>}
      </div>
      <p className="text-slate-300">{task.instructions}</p>
      {task.error && <p data-testid="task-error" className="text-red-400">{task.error}</p>}
      {c.continueWithBudget && (
        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-400">Add (USD)
            <input data-testid="continue-budget" type="number" min="0.1" max="100" step="0.1" value={extra} onChange={(e) => setExtra(e.target.value)}
              className="ml-2 w-20 rounded bg-slate-800 px-2 py-1 text-sm text-white" />
          </label>
          <button data-testid="task-continue" disabled={busy} className={btn}
            onClick={() => void run(() => api.resume(taskId, Number(extra)), 'Could not continue the task')}>Continue with +$</button>
        </div>
      )}
      {actionError && <p role="alert" className="text-red-400">{actionError}</p>}
      {loadError && <p role="alert" className="text-red-400">{loadError}</p>}
      {hasEarlier && <button data-testid="activity-earlier" className={btn} onClick={() => void showEarlier()}>Show earlier</button>}
      <ul className="space-y-1">
        {events.map((e) => (
          <li key={e.seq} data-testid="activity-line" data-kind={e.kind}
            className={e.kind === 'said' ? 'whitespace-pre-wrap rounded bg-slate-900 p-2' : e.kind === 'action_failed' ? 'text-xs text-red-400' : 'text-xs text-slate-400'}>
            {eventLine(e)}
          </li>
        ))}
      </ul>
      {cards.map((a) => <ApprovalCard key={a.id} approval={a} />)}
      {c.reply && (
        <form className="flex gap-2" onSubmit={(e) => {
          e.preventDefault();
          void run(() => api.reply(taskId, reply.trim()), 'Could not send the reply').then((ok) => ok && setReply(''));
        }}>
          <input data-testid="reply-text" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to continue"
            className="min-w-0 flex-1 rounded bg-slate-800 px-2 py-1" />
          <button data-testid="reply-submit" type="submit" disabled={busy || !reply.trim()} className="rounded bg-sky-600 px-3 py-1 disabled:opacity-50">Send</button>
        </form>
      )}
    </div>
  );
}
