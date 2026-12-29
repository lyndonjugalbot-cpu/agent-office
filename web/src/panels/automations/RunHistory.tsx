import { AUTOMATION_RUNS_PAGE, type Automation, type AutomationRun } from '@agent-office/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { ActivityTab } from '../ActivityTab';
import { mergeRuns, runLine, whenText } from './view';

const errText = (e: unknown): string => (e instanceof Error ? e.message : 'Could not load the runs');
const back = 'text-xs text-ink underline outline-none hover:text-muted focus-visible:ring-2 focus-visible:ring-accent';

function RunRow({ run, onOpen }: { run: AutomationRun; onOpen: () => void }) {
  const line = runLine(run);
  const text = (
    <>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">{line.status}</span>
        <span className="text-xs text-muted">{[whenText(new Date(run.createdAt), new Date()), ...(run.trigger === 'manual' ? ['Started by you'] : []), ...line.notes].join(' · ')}</span>
        {line.late && <span className="text-xs text-warn">Started late</span>}
      </span>
      {line.result && <span data-testid={`run-result-${run.id}`} className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-ink">{line.result}</span>}
    </>
  );
  const box = 'block w-full rounded-lg bg-night-2 px-3 py-2 text-left';
  // A run that never started has no activity to open.
  return (
    <li>
      {run.taskId === null ? (
        <div data-testid={`run-row-${run.id}`} className={box}>{text}</div>
      ) : (
        <button data-testid={`run-row-${run.id}`} className={`${box} outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent`} onClick={onOpen}>{text}</button>
      )}
    </li>
  );
}

/** An automation's runs, newest first; picking one shows its activity here, even after its agent has left. */
export function RunHistory({ automation }: { automation: Automation }) {
  const connected = useOffice((s) => s.connected);
  const [runs, setRuns] = useState<AutomationRun[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const firstLoad = useRef(true);

  // The live events carry only the latest run, so its every change reloads the newest page. So does a new connection:
  // what happened while it was down was missed.
  const latest = JSON.stringify(automation.lastRun);
  useEffect(() => {
    if (!connected) return;
    let current = true;
    api.automationRuns(automation.id).then(
      (page) => {
        if (!current) return;
        setRuns((loaded) => mergeRuns(page, loaded ?? []));
        if (firstLoad.current) setHasMore(page.length >= AUTOMATION_RUNS_PAGE);
        firstLoad.current = false;
        setError(null);
      },
      (e: unknown) => current && setError(errText(e)),
    );
    return () => {
      current = false;
    };
  }, [automation.id, latest, connected]);

  const showMore = async (): Promise<void> => {
    const oldest = runs?.at(-1);
    if (!oldest) return;
    setBusy(true);
    try {
      const page = await api.automationRuns(automation.id, oldest.id);
      setRuns((loaded) => [...(loaded ?? []), ...page.filter((r) => !loaded?.some((l) => l.id === r.id))]);
      setHasMore(page.length >= AUTOMATION_RUNS_PAGE);
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const open = runs?.find((r) => r.id === openId);
  if (open) {
    return (
      <div data-testid="run-details" className="space-y-3">
        <button className={back} onClick={() => setOpenId(null)}>All runs</button>
        <ActivityTab taskId={open.taskId} />
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-danger">{error}</p>}
      {runs === null ? !error && <p className="text-muted">Loading the runs…</p> : runs.length === 0 && <p className="text-muted">No runs yet.</p>}
      <ul className="space-y-1">{runs?.map((r) => <RunRow key={r.id} run={r} onOpen={() => setOpenId(r.id)} />)}</ul>
      {hasMore && (
        <button data-testid="runs-more" disabled={busy} className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 hover:border-accent disabled:opacity-50"
          onClick={() => void showMore()}>Show more</button>
      )}
    </div>
  );
}
