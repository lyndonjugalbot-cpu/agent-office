import { ACTIVE_STATUSES } from '@agent-office/shared';
import { useOffice } from '../state/store';

/** Project selector, working count, pending approvals, today's spend and the navigation buttons. */
export function TopBar() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const selectedProjectId = useOffice((s) => s.selectedProjectId);
  const selectProject = useOffice((s) => s.selectProject);
  const setScreen = useOffice((s) => s.setScreen);
  const focusDivision = useOffice((s) => s.focusDivision);
  const working = snapshot.tasks.filter((t) => ACTIVE_STATUSES.includes(t.status)).length;
  const btn = 'rounded bg-slate-700 px-3 py-1 text-sm hover:bg-slate-600';

  return (
    <header className="flex items-center gap-4 bg-slate-900 px-4 py-2 text-sm">
      <button
        data-testid="overview-button"
        className={btn}
        onClick={() => {
          setScreen('office');
          focusDivision(null);
        }}
      >
        Overview
      </button>
      <select
        data-testid="topbar-project"
        aria-label="Project"
        value={selectedProjectId ?? ''}
        onChange={(e) => selectProject(e.target.value === '' ? null : Number(e.target.value))}
        className="rounded bg-slate-800 px-2 py-1"
      >
        <option value="">No project</option>
        {snapshot.projects.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
      <span data-testid="topbar-working">{working} working</span>
      <button data-testid="topbar-approvals" title="Pending approvals" className={btn} onClick={() => setScreen('approvals')}>
        ⚑ {snapshot.approvals.length}
      </button>
      <span data-testid="topbar-spend">${snapshot.todaySpendUsd.toFixed(2)}</span>
      <span className="flex-1" />
      <button data-testid="open-projects" className={btn} onClick={() => setScreen('projects')}>Projects</button>
      <button data-testid="open-hiring" className={btn} onClick={() => setScreen('hiring')}>Hire</button>
      <button data-testid="open-settings" className={btn} onClick={() => setScreen('settings')}>Settings</button>
    </header>
  );
}
