import type { Task } from '@agent-office/shared';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { costText } from './controls';
import { ownTasks } from './history';
import { statusLabel } from './status';

/**
 * The agent's tasks, newest first; picking one opens it in the Activity tab. The list is fetched (the snapshot only
 * keeps recent tasks), and the snapshot's rows overlay it so statuses stay live. Automation runs have their own history
 * on the Automations screen.
 */
export function HistoryTab({ agentId, onPick }: { agentId: number; onPick: (taskId: number) => void }) {
  const live = useOffice((s) => s.snapshot!.tasks);
  const provider = useOffice((s) => s.snapshot!.team.find((a) => a.id === agentId)?.provider ?? 'claude');
  const setScreen = useOffice((s) => s.setScreen);
  const [fetched, setFetched] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);
  const liveCount = ownTasks([], live, agentId).length;

  useEffect(() => {
    let current = true;
    api.tasks({ agentId, automated: false }).then(
      (list) => {
        if (!current) return;
        setFetched(list);
        setError(null);
      },
      (e: unknown) => current && setError(e instanceof Error ? e.message : 'Could not load the history'),
    );
    return () => {
      current = false;
    };
  }, [agentId, liveCount]);

  const mine = useMemo(() => ownTasks(fetched, live, agentId), [fetched, live, agentId]);

  return (
    <div className="space-y-3 text-sm">
      {mine.length === 0 && (error ? <p role="alert" className="text-danger">{error}</p> : <p className="text-muted">No tasks yet.</p>)}
      <ul className="space-y-1">
        {mine.map((t) => (
          <li key={t.id}>
            <button data-testid={`history-task-${t.id}`} className="flex w-full items-center gap-2 rounded-lg bg-night-2 px-2 py-1 text-left hover:bg-surface"
              onClick={() => onPick(t.id)}>
              <span className="min-w-0 flex-1 truncate">{t.instructions}</span>
              <span className="text-xs text-muted">{[statusLabel(t.status), costText(t.costUsd, provider)].filter(Boolean).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
      <button data-testid="history-automations" className="text-xs text-ink underline hover:text-muted" onClick={() => setScreen('automations')}>See automation runs</button>
    </div>
  );
}
