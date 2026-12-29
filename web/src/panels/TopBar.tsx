import { ACTIVE_STATUSES } from '@agent-office/shared';
import { Building2, CalendarClock, Flag, Folder, LayoutGrid, Layers, Settings, UserPlus, Users } from 'lucide-react';
import { useOffice } from '../state/store';
import { hasProblem } from './automations/view';
import { planPill } from './planPill';

/** Project selector, working count, pending approvals, the plan pill and the navigation buttons. */
export function TopBar() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const selectedProjectId = useOffice((s) => s.selectedProjectId);
  const selectProject = useOffice((s) => s.selectProject);
  const setScreen = useOffice((s) => s.setScreen);
  const inFloor = useOffice((s) => s.place.kind === 'floor');
  const resetCamera = useOffice((s) => s.resetCamera);
  const working = snapshot.tasks.filter((t) => ACTIVE_STATUSES.includes(t.status)).length;
  const base = 'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm backdrop-blur-md';
  const pill = `${base} border-line bg-surface`;
  const btn = `${pill} hover:border-accent`;
  const plan = planPill(snapshot.planUsage, snapshot.settings.claude, new Date());
  const automationProblem = hasProblem(snapshot.automations);
  const icon = { size: 16, 'aria-hidden': true } as const;

  return (
    <header className="flex items-center gap-3 px-4 py-2 text-sm">
      {!inFloor && (
        <button
          data-testid="overview-button"
          className={`${base} border-accent bg-accent-strong shadow-[0_0_16px_rgba(139,92,246,0.55)]`}
          onClick={() => {
            setScreen('office');
            resetCamera();
          }}
        >
          <LayoutGrid {...icon} />
          Overview
        </button>
      )}
      <span className={`${pill} relative focus-within:ring-2 focus-within:ring-accent`}>
      <Layers {...icon} />
      <select
        data-testid="topbar-project"
        aria-label="Project"
        value={selectedProjectId ?? ''}
        onChange={(e) => selectProject(e.target.value === '' ? null : Number(e.target.value))}
        className="bg-transparent text-ink outline-none [color-scheme:dark] [&>option]:bg-night"
      >
        <option value="">No project</option>
        {snapshot.projects.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
      </span>
      <span data-testid="topbar-working" className={pill}><Users {...icon} />{working} working</span>
      <button data-testid="topbar-approvals" title="Pending approvals" aria-label={`⚑ ${snapshot.approvals.length}`} className={btn} onClick={() => setScreen('approvals')}>
        <Flag {...icon} /> {snapshot.approvals.length}
      </button>
      <button
        data-testid="topbar-plan"
        data-tone={plan.tone}
        aria-label={plan.name}
        title={plan.title}
        className={plan.tone === 'accent' ? `${base} border-accent bg-accent-strong text-white` : btn}
        onClick={() => setScreen('settings')}
      >
        {plan.text}
      </button>
      <span className="flex-1" />
      <button data-testid="open-departments" className={btn} onClick={() => setScreen('departments')}><Building2 {...icon} />Departments</button>
      <button data-testid="open-projects" className={btn} onClick={() => setScreen('projects')}><Folder {...icon} />Projects</button>
      <button data-testid="open-automations" className={`${btn} relative`} onClick={() => setScreen('automations')}
        aria-label={automationProblem ? 'Automations, one needs attention' : 'Automations'}>
        <CalendarClock {...icon} />Automations
        {automationProblem && <span data-testid="automations-dot" aria-hidden className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-danger" />}
      </button>
      <button data-testid="open-hiring" className={btn} onClick={() => setScreen('hiring')}><UserPlus {...icon} />Hire</button>
      <button data-testid="open-settings" className={btn} onClick={() => setScreen('settings')}><Settings {...icon} />Settings</button>
    </header>
  );
}
