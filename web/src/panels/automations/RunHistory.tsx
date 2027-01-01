import { AUTOMATION_RUNS_PAGE, type Automation, type AutomationRun, type Job } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { useNow } from '../../state/useNow';
import { ActivityTab } from '../ActivityTab';
import { holdText, statusText as jobText } from '../ceo/view';
import { statusText } from '../status';
import { mergeRuns, runLine, whenText } from './view';

const errText = (e: unknown): string => (e instanceof Error ? e.message : 'Could not load the runs');
const back = 'text-xs text-ink underline outline-none hover:text-muted focus-visible:ring-2 focus-visible:ring-accent';

function RunRow({ run, now, onOpen }: { run: AutomationRun; now: Date; onOpen: () => void }) {
  const line = runLine(run);
  const text = (
    <>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">{line.status}</span>
        <span className="text-xs text-muted">{[whenText(new Date(run.createdAt), now), ...(run.trigger === 'manual' ? ['Started by you'] : []), ...line.notes].join(' · ')}</span>
        {line.late && <span className="text-xs text-warn">Started late</span>}
      </span>
      {line.result && <span data-testid={`run-result-${run.id}`} className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-ink">{line.result}</span>}
    </>
  );
  const box = 'block w-full rounded-lg bg-night-2 px-3 py-2 text-left';
  // A run that never started has no activity to open, but it can have files to show.
  return (
    <li>
      {run.taskId === null && run.jobId === null && run.files.length === 0 ? (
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
  const [hasMore, setHasMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const now = useNow();

  /** Puts a freshly loaded page in place. A short page is the last one. */
  const place = (page: AutomationRun[], beforeId?: number): void => {
    setRuns((loaded) => mergeRuns(page, loaded ?? [], beforeId));
    if (page.length < AUTOMATION_RUNS_PAGE) setHasMore(false);
    setError(null);
  };

  // Every change to any of its runs brings a new `automation`, whose `lastRun` is only the newest, so the newest page
  // is loaded again. So it is after a new connection: what happened while it was down was missed.
  useEffect(() => {
    if (!connected) return;
    let current = true;
    api.automationRuns(automation.id).then(
      (page) => {
        if (current) place(page);
      },
      (e: unknown) => current && setError(errText(e)),
    );
    return () => {
      current = false;
    };
  }, [automation, connected]);

  const loadBefore = async (beforeId: number): Promise<void> => {
    setBusy(true);
    try {
      place(await api.automationRuns(automation.id, beforeId), beforeId);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  /** A reply can change a run on an older page, which the newest page doesn't cover. */
  const closeRun = (run: AutomationRun): void => {
    setOpenId(null);
    void loadBefore(run.id + 1);
  };

  const oldest = runs?.at(-1);
  const open = runs?.find((r) => r.id === openId);
  if (open) {
    return (
      <div data-testid="run-details" className="space-y-3">
        <button className={back} onClick={() => closeRun(open)}>All runs</button>
        {open.files.length > 0 && (
          <div className="space-y-1">
            <h3 className="text-xs text-muted">Files</h3>
            <ul data-testid="run-files" className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg bg-night-2 px-3 py-2 text-xs">
              {open.files.map((name) => <li key={name} className="break-words">{name}</li>)}
            </ul>
          </div>
        )}
        {open.jobId !== null ? <PipelineRun run={open} />
          : open.taskId !== null ? <ActivityTab taskId={open.taskId} />
          : <p className="text-muted">{runLine(open).status}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-danger">{error}</p>}
      {runs === null ? !error && <p className="text-muted">Loading the runs…</p> : runs.length === 0 && <p className="text-muted">No runs yet.</p>}
      <ul className="space-y-1">{runs?.map((r) => <RunRow key={r.id} run={r} now={now} onOpen={() => setOpenId(r.id)} />)}</ul>
      {hasMore && oldest && (
        <button data-testid="runs-more" disabled={busy} className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 hover:border-accent disabled:opacity-50"
          onClick={() => void loadBefore(oldest.id)}>Show more</button>
      )}
    </div>
  );
}

const small = 'rounded-full border border-line bg-surface px-3 py-1 text-sm outline-none hover:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50';

/** A multi-step run (CEO spec §9.4): each step with its agent and status, Continue and End while held, and each step's activity. */
function PipelineRun({ run }: { run: AutomationRun }) {
  const live = useOffice((s) => s.snapshot!.jobs.find((j) => j.id === run.jobId));
  // A finished run's job may be outside the snapshot: fetch it once.
  const [fetched, setFetched] = useState<Job | null>(null);
  useEffect(() => {
    if (live || run.jobId === null) return;
    let current = true;
    api.job(run.jobId).then((j) => current && setFetched(j), () => {});
    return () => { current = false; };
  }, [live, run.jobId]);
  const job = live ?? fetched ?? undefined;
  const team = useOffice((s) => s.snapshot!.team);
  const limitedUntil = useOffice((s) => s.snapshot!.planUsage.limitedUntil);
  const [taskId, setTaskId] = useState<number | null>(null);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const steps = job?.steps ?? run.steps;
  const act = async (action: () => Promise<unknown>, fallback: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  if (taskId !== null) {
    return (
      <div className="space-y-2">
        <button className={back} onClick={() => setTaskId(null)}>All steps</button>
        <ActivityTab taskId={taskId} />
      </div>
    );
  }
  const hold = job ? holdText(job) : null;
  const lastBlocked = !!job && job.hold === 'blocked' && (job.currentStep ?? -1) + 1 >= job.steps.length;
  return (
    <div data-testid="run-steps" className="space-y-2">
      {job && <p data-testid="run-job-status" className="font-medium">{jobText(job)}</p>}
      <ol className="space-y-1">
        {steps.map((s, i) => {
          const agent = team.find((a) => a.id === s.agentId);
          return (
            <li key={i} data-testid={`run-step-${i}`} data-status={s.status ?? 'waiting'} className="flex items-center gap-2 rounded-lg bg-night-2 px-3 py-2">
              <span className="text-xs text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{agent?.nickname ?? 'An agent who left'}</span>
              <span className="text-xs text-muted">{s.status ? statusText(s.status, limitedUntil, new Date()) : 'Not started'}</span>
              {s.taskId !== null && <button data-testid={`run-step-open-${i}`} className={back} onClick={() => setTaskId(s.taskId)}>Activity</button>}
            </li>
          );
        })}
      </ol>
      {hold && <p data-testid="run-hold" className="text-warn">{hold}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {job && (
        <div className="flex flex-wrap gap-2">
          {job.status === 'held' && (
            <button data-testid="run-continue" disabled={busy || lastBlocked} className={small} onClick={() => void act(() => api.continueJob(job.id), 'Could not continue')}>Continue</button>
          )}
          {job.status !== 'done' && job.status !== 'ended' && (ending ? (
            <>
              <span className="self-center text-xs text-danger">End this run? Its current step stops, and the rest won't run.</span>
              <button data-testid="run-end-confirm" disabled={busy} className={small}
                onClick={() => void act(() => api.endJob(job.id), 'Could not end the run').then(() => setEnding(false))}>End it</button>
              <button className={small} onClick={() => setEnding(false)}>Keep it going</button>
            </>
          ) : (
            <button data-testid="run-end" disabled={busy} className={small} onClick={() => setEnding(true)}>End</button>
          ))}
        </div>
      )}
    </div>
  );
}
