import { JOB_TEXT_MAX } from '@agent-office/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';

const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';

/** Gives the CEO a job in a project (CEO spec §9.3). */
export function NewJob({ onCreated }: { onCreated(jobId: number): void }) {
  const projects = useOffice((s) => s.snapshot!.projects).filter((p) => p.folderExists);
  const selectedProjectId = useOffice((s) => s.selectedProjectId);
  const setScreen = useOffice((s) => s.setScreen);
  const [projectId, setProjectId] = useState<number | null>(selectedProjectId);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = projects.find((p) => p.id === projectId) ?? projects[0];

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const job = await api.createJob({ projectId: chosen.id, text: text.trim() });
      setText('');
      onCreated(job.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not give the job');
    } finally {
      setBusy(false);
    }
  };

  if (projects.length === 0) {
    return (
      <p className="text-sm text-muted">
        Create a project first, so the CEO knows which folder the job is in.{' '}
        <button className="text-ink underline hover:text-muted" onClick={() => setScreen('projects')}>Open projects</button>
      </p>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3 text-sm">
      <p className="text-muted">The CEO reads the project, picks agents from your team and shows you a plan before anyone starts.</p>
      <label className="block">Project
        <select data-testid="job-project" value={chosen?.id ?? ''} onChange={(e) => setProjectId(Number(e.target.value))} className={field}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="block">What's the job?
        <textarea data-testid="job-text" required rows={6} maxLength={JOB_TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} className={field} />
      </label>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button data-testid="job-submit" type="submit" disabled={busy || !text.trim()}
        className="rounded-full border border-accent bg-accent-strong px-4 py-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50">Give to the CEO</button>
    </form>
  );
}
