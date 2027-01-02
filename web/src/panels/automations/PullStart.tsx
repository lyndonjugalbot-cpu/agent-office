import type { PullRequestStart } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { GitHubSignIn } from '../GitHubSection';

const AUTHORS: Array<[PullRequestStart['authors'], string]> = [['mine', 'Only mine'], ['everyone', "Everyone's"]];

/** The part of the form about pull requests: whose, in which repo, and what the agent can do (GitHub trigger spec §10). */
export function PullStart({ start, projectId, className, onChange }: { start: PullRequestStart; projectId: number | null; className: string; onChange: (s: PullRequestStart) => void }) {
  const signedIn = useOffice((s) => s.snapshot!.settings.github.state === 'signed_in');
  const [found, setFound] = useState<{ projectId: number; repo: string | null; problem: string | null } | null>(null);
  useEffect(() => {
    if (projectId === null) return;
    let current = true;
    api.projectRepo(projectId).then(
      (r) => current && setFound({ projectId, ...r }),
      (e: unknown) => current && setFound({ projectId, repo: null, problem: e instanceof Error ? e.message : 'Could not look up the repo' }),
    );
    return () => {
      current = false;
    };
  }, [projectId]);
  const here = found?.projectId === projectId ? found : null; // never the one of the project before
  return (
    <div className="space-y-2">
      <label className="block">Whose pull requests
        <select data-testid="automation-authors" value={start.authors} onChange={(e) => onChange({ ...start, authors: e.target.value as PullRequestStart['authors'] })} className={className}>
          {AUTHORS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {start.authors === 'everyone' && <p className="text-xs text-muted">Pull requests from people outside the repo's team wait for you to press Review.</p>}
      {here?.repo && <p data-testid="automation-repo" className="text-xs text-muted">Pull requests in {here.repo}</p>}
      {here?.problem && <p data-testid="automation-repo-problem" className="text-xs text-warn">{here.problem}</p>}
      {!signedIn && <div className="rounded-lg border border-line p-2"><GitHubSignIn /></div>}
      <p className="text-xs text-muted">The agent can only read. It can't change files, run code or go online. You decide what gets posted.</p>
    </div>
  );
}
