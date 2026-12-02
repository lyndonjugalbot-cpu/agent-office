import type { Project } from '@agent-office/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { FolderBrowser } from './FolderBrowser';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

function ProjectRow({ project }: { project: Project }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gitInit = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.gitInit(project.id);
    } catch (e) {
      setError(errText(e, 'Could not set up git'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li data-testid={`project-row-${project.id}`} className="space-y-1 rounded bg-slate-900 p-3">
      <p className="font-medium">{project.name}</p>
      <p className="break-all text-xs text-slate-400">{project.folderPath}</p>
      {project.brief && <p className="text-xs text-slate-300">{project.brief}</p>}
      {!project.folderExists && <p data-testid="folder-missing" className="text-xs text-red-400">Folder not found</p>}
      {project.folderExists && !project.hasGit && (
        <div className="flex items-center gap-2 text-xs text-amber-400">
          <span data-testid="git-warning">This folder doesn't use git, so there is no history to roll back to.</span>
          <button data-testid="git-init" disabled={busy} className="rounded bg-slate-700 px-2 py-1 disabled:opacity-50"
            onClick={() => void gitInit()}>Set up git</button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </li>
  );
}

export function ProjectsScreen() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [brief, setBrief] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!folder) return;
    setBusy(true);
    setError(null);
    try {
      await api.createProject({ name: name.trim(), folderPath: folder, brief });
      setAdding(false);
      setName('');
      setBrief('');
      setFolder(null);
    } catch (err) {
      setError(errText(err, 'Could not create the project'));
    } finally {
      setBusy(false);
    }
  };

  const field = 'mt-1 w-full rounded bg-slate-800 px-2 py-1';
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-xl space-y-4 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Projects</h1>
          <button className="ml-auto text-slate-400 hover:text-white" onClick={() => setScreen('office')}>Close</button>
        </div>
        {snapshot.projects.length === 0 && !adding && <p className="text-slate-400">No projects yet. A project is a folder your team works in.</p>}
        <ul className="space-y-2">{snapshot.projects.map((p) => <ProjectRow key={p.id} project={p} />)}</ul>
        {!adding ? (
          <button data-testid="project-new" className="rounded bg-sky-600 px-4 py-2 font-medium" onClick={() => setAdding(true)}>New project</button>
        ) : (
          <form onSubmit={save} className="space-y-3 rounded border border-slate-700 p-3">
            <label className="block">Name
              <input data-testid="project-name" required value={name} onChange={(e) => setName(e.target.value)} className={field} />
            </label>
            <label className="block">Brief (optional)
              <textarea data-testid="project-brief" rows={3} value={brief} onChange={(e) => setBrief(e.target.value)} className={field} />
            </label>
            <div>
              <p>Folder</p>
              {folder ? (
                <p data-testid="folder-chosen" className="break-all text-slate-300">
                  {folder} <button type="button" className="ml-2 text-xs text-sky-400" onClick={() => setFolder(null)}>Change</button>
                </p>
              ) : (
                <FolderBrowser onChoose={setFolder} />
              )}
            </div>
            {error && <p role="alert" className="text-red-400">{error}</p>}
            <div className="flex gap-2">
              <button data-testid="project-save" type="submit" disabled={busy || !folder || !name.trim()}
                className="rounded bg-sky-600 px-4 py-2 font-medium disabled:opacity-50">Save</button>
              <button type="button" className="rounded bg-slate-700 px-4 py-2" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
