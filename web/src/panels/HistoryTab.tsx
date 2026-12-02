import { useOffice } from '../state/store';
import { statusLabel } from './status';

/** The agent's tasks, newest first; picking one opens it in the Activity tab. */
export function HistoryTab({ agentId, onPick }: { agentId: number; onPick: (taskId: number) => void }) {
  const tasks = useOffice((s) => s.snapshot!.tasks);
  const mine = tasks.filter((t) => t.agentId === agentId).sort((a, b) => b.id - a.id);
  if (mine.length === 0) return <p className="text-sm text-slate-400">No tasks yet.</p>;
  return (
    <ul className="space-y-1 text-sm">
      {mine.map((t) => (
        <li key={t.id}>
          <button data-testid={`history-task-${t.id}`} className="flex w-full items-center gap-2 rounded bg-slate-900 px-2 py-1 text-left hover:bg-slate-800"
            onClick={() => onPick(t.id)}>
            <span className="min-w-0 flex-1 truncate">{t.instructions}</span>
            <span className="text-xs text-slate-400">{statusLabel(t.status)} · ${t.costUsd.toFixed(2)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
