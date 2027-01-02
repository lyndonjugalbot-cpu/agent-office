import type { Automation, PullView } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { useNow } from '../../state/useNow';
import { PullPage } from './PullPage';
import { pullLine, reviewAction } from './pulls-view';
import { RunHistory } from './RunHistory';
import { whenText } from './view';

const back = 'text-xs text-ink underline outline-none hover:text-muted focus-visible:ring-2 focus-visible:ring-accent';

/** The pull requests of an automation that reviews them, newest first, instead of its runs (GitHub trigger spec §10). */
export function PullList({ automation }: { automation: Automation }) {
  const connected = useOffice((s) => s.connected);
  const [pulls, setPulls] = useState<PullView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [runs, setRuns] = useState(false);
  const [busy, setBusy] = useState(false);
  const now = useNow();

  useEffect(() => {
    if (!connected) return;
    let current = true;
    api.pulls(automation.id).then(
      (list) => {
        if (!current) return;
        setPulls(list);
        setError(null);
      },
      (e: unknown) => current && setError(e instanceof Error ? e.message : 'Could not load the pull requests'),
    );
    return () => {
      current = false;
    };
  }, [automation, connected]);

  const review = async (id: number): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.reviewPull(automation.id, id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the review');
    } finally {
      setBusy(false);
    }
  };

  if (openId !== null) return <PullPage key={openId} automation={automation} pullId={openId} onBack={() => setOpenId(null)} />;
  if (runs) {
    return (
      <div className="space-y-3">
        <button className={back} onClick={() => setRuns(false)}>All pull requests</button>
        <RunHistory automation={automation} />
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-danger">{error}</p>}
      {pulls === null ? !error && <p className="text-muted">Loading the pull requests…</p>
        : pulls.length === 0 && <p className="text-muted">No pull requests yet. New ones show up here within about two minutes. Run now reviews the newest one that's open.</p>}
      <ul className="space-y-1">
        {pulls?.map((p) => {
          const line = pullLine(p, automation.enabled);
          const isNew = p.status === 'ready' && !p.seen;
          return (
            <li key={p.id} className="flex items-center gap-2 rounded-lg bg-night-2 pr-3">
              <button data-testid={`pull-row-${p.number}`} data-status={p.status} onClick={() => setOpenId(p.id)}
                className="min-w-0 flex-1 rounded-lg px-3 py-2 text-left outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent">
                <span className="block truncate font-medium">#{p.number} {p.title}</span>
                <span className="block text-xs text-muted">
                  <span className={isNew ? 'font-medium text-ink' : undefined}>{line.status}</span>{isNew && <span className="text-ink"> · New</span>} · {[...line.notes, p.author, whenText(new Date(p.createdAt), now)].join(' · ')}
                </span>
              </button>
              {p.taskId === null && p.status !== 'ended' && (
                <button data-testid={`pull-start-${p.number}`} disabled={busy} onClick={() => void review(p.id)}
                  className="shrink-0 rounded-full border border-line bg-surface px-2 py-1 text-xs outline-none hover:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50">{reviewAction(p)}</button>
              )}
            </li>
          );
        })}
      </ul>
      <button data-testid="pulls-all-runs" className={back} onClick={() => setRuns(true)}>All runs</button>
    </div>
  );
}
