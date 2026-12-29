import { JOBS_PAGE, type Job } from '@agent-office/shared';
import { useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { firstWords, jobNeedsOwner, olderCursor, statusText } from './view';

/** The CEO's jobs, newest first, with what each is doing (CEO spec §9.3). Older ones load on request. */
export function JobsList({ onPick }: { onPick(jobId: number): void }) {
  const live = useOffice((s) => s.snapshot!.jobs);
  const projects = useOffice((s) => s.snapshot!.projects);
  const [older, setOlder] = useState<Job[]>([]);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ceoJobs = live.filter((j) => j.automationRunId === null);
  const shown = new Map<number, Job>();
  for (const j of [...older, ...ceoJobs]) shown.set(j.id, j);
  const jobs = [...shown.values()].sort((a, b) => b.id - a.id);
  const cursor = olderCursor(older, ceoJobs);

  const loadOlder = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      if (cursor === null) return;
      const page = await api.jobs(cursor);
      setOlder((o) => [...o, ...page]);
      setMore(page.length >= JOBS_PAGE);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load older jobs');
    } finally {
      setBusy(false);
    }
  };

  if (jobs.length === 0) return <p className="text-sm text-muted">No jobs yet. Give the CEO one in the New job tab.</p>;
  return (
    <div className="space-y-2 text-sm">
      <ul className="space-y-2">
        {jobs.map((j) => (
          <li key={j.id}>
            <button data-testid={`job-row-${j.id}`} data-status={j.status} onClick={() => onPick(j.id)}
              className="relative w-full rounded-xl border border-line bg-night-2 px-3 py-2 text-left hover:border-accent">
              <span className="block truncate">{firstWords(j.text ?? 'Scheduled pipeline', 80)}</span>
              <span className="mt-0.5 flex gap-2 text-xs text-muted">
                <span className="truncate">{projects.find((p) => p.id === j.projectId)?.name ?? 'A removed project'}</span>
                <span className="flex-1" />
                <span className={jobNeedsOwner(j) ? 'text-warn' : ''}>{statusText(j)}</span>
              </span>
              {jobNeedsOwner(j) && <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-warn" />}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {more && cursor !== null && (
        <button data-testid="jobs-more" disabled={busy} onClick={() => void loadOlder()}
          className="rounded-full border border-line bg-surface px-3 py-1 outline-none hover:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50">Show older jobs</button>
      )}
    </div>
  );
}
