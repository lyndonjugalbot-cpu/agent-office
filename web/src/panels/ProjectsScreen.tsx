import type { Project } from '@agent-office/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { officeSync } from '../state/sync';
import { FolderBrowser } from './FolderBrowser';
import { editProjectBody } from './projectBody';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);
const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';

/** Create (no `project`) or edit a project: name, brief and folder (chosen with the folder browser). */
function ProjectForm({ project, onDone }: { project?: Project; onDone: () => void }) {
  const [name, setName] = useState(project?.name ?? '');
  const [brief, setBrief] = useState(project?.brief ?? '');
  const [folder, setFolder] = useState<string | null>(project?.folderPath ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!folder) return;
    setBusy(true);
    setError(null);
    try {
      if (project) await api.editProject(project.id, editProjectBody(project, { name: name.trim(), folderPath: folder, brief }));
      else await api.createProject({ name: name.trim(), folderPath: folder, brief });
      onDone();
    } catch (err) {
      setError(errText(err, project ? 'Could not save the project' : 'Could not create the project'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form data-testid={project ? `project-edit-form-${project.id}` : 'project-form'} onSubmit={save} className="space-y-3 rounded-xl border border-line p-3 backdrop-blur-md">
      <label className="block">Name
        <input data-testid="project-name" required value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </label>
      <label className="block">Brief (optional)
        <textarea data-testid="project-brief" rows={3} value={brief} onChange={(e) => setBrief(e.target.value)} className={field} />
      </label>
      <div>
        <p>Folder</p>
        {folder ? (
          <p data-testid="folder-chosen" className="break-all text-ink">
            {folder} <button type="button" data-testid="folder-change" className="ml-2 text-xs text-ink underline hover:text-muted" onClick={() => setFolder(null)}>Change</button>
          </p>
        ) : (
          <FolderBrowser onChoose={setFolder} />
        )}
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <button data-testid="project-save" type="submit" disabled={busy || !folder || !name.trim()}
          className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50">Save</button>
        <button type="button" className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function ProjectRow({ project }: { project: Project }) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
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
  if (editing) return <li><ProjectForm project={project} onDone={() => setEditing(false)} /></li>;
  return (
    <li data-testid={`project-row-${project.id}`} className="space-y-1 rounded-xl border border-line bg-night-2 p-3 backdrop-blur-md">
      <div className="flex items-center">
        <p className="flex-1 font-medium">{project.name}</p>
        <button data-testid={`project-edit-${project.id}`} className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-2 py-1 text-xs hover:border-accent"
          onClick={() => setEditing(true)}>{project.folderExists ? 'Edit' : 'Relink folder'}</button>
      </div>
      <p className="break-all text-xs text-muted">{project.folderPath}</p>
      {project.brief && <p className="text-xs text-ink">{project.brief}</p>}
      {!project.folderExists && <p data-testid="folder-missing" className="text-xs text-danger">Folder not found. Relink it to keep working here.</p>}
      {project.folderExists && !project.hasGit && (
        <div className="flex items-center gap-2 text-xs text-warn">
          <span data-testid="git-warning">Agents' changes can't be undone.</span>
          <button data-testid="git-init" disabled={busy} className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-2 py-1 disabled:opacity-50"
            onClick={() => void gitInit()}>Set up git</button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </li>
  );
}

export function ProjectsScreen() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const [adding, setAdding] = useState(false);
  // Folder and git flags change outside the app (a folder moved, git set up by hand) with no event: load them fresh.
  useEffect(() => officeSync.refetch(), []);

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-xl space-y-4 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Projects</h1>
          <button className="ml-auto text-muted hover:text-ink" onClick={() => setScreen('office')}>Close</button>
        </div>
        {snapshot.projects.length === 0 && !adding && <p className="text-muted">No projects yet. A project is a folder your team works in.</p>}
        <ul className="space-y-2">{snapshot.projects.map((p) => <ProjectRow key={p.id} project={p} />)}</ul>
        {adding ? (
          <ProjectForm onDone={() => setAdding(false)} />
        ) : (
          <button data-testid="project-new" className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium" onClick={() => setAdding(true)}>New project</button>
        )}
      </div>
    </div>
  );
}
