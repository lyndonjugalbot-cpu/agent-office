import { ACTIVE_STATUSES, isCeo } from '@agent-office/shared';
import { Briefcase, Building2, CalendarClock, Flag, Folder, LayoutGrid, Layers, Settings, UserPlus, Users } from 'lucide-react';
import { useOffice } from '../state/store';
import { hasProblem, needsYou } from './automations/view';
import { jobNeedsOwner } from './ceo/view';
import { planPill } from './planPill';

/** Project selector, working count, pending approvals, the plan pill and the navigation buttons. */
export function TopBar() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const selectedProjectId = useOffice((s) => s.selectedProjectId);
  const selectProject = useOffice((s) => s.selectProject);
  const setScreen = useOffice((s) => s.setScreen);
  const inFloor = useOffice((s) => s.place.kind === 'floor');
  const resetCamera = useOffice((s) => s.resetCamera);
  const showAgent = useOffice((s) => s.showAgent);
  const working = snapshot.tasks.filter((t) => ACTIVE_STATUSES.includes(t.status)).length;
  const base = 'flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm backdrop-blur-md';
  const pill = `${base} border-line bg-surface`;
  const btn = `${pill} hover:border-accent`;
  const plan = planPill(snapshot.planUsage, snapshot.settings.claude, new Date());
  // In a narrow window the navigation shows only its icons, so Settings stays on screen; the names stay for hovering and screen readers.
  const label = 'max-[1200px]:sr-only';
  const automationProblem = hasProblem(snapshot.automations);
  const automationsNeedYou = needsYou(snapshot.automations);
  const ceo = snapshot.team.find((a) => isCeo(a) && a.firedAt === null);
  const ceoNeedsYou = snapshot.jobs.some((j) => j.automationRunId === null && jobNeedsOwner(j));
  const icon = { size: 16, 'aria-hidden': true } as const;

  return (
    <header className="flex items-center gap-2 px-4 py-2 text-sm">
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
      <span className={`${pill} relative min-w-0 shrink! focus-within:ring-2 focus-within:ring-accent`}>
      <Layers {...icon} className="shrink-0" />
      <select
        data-testid="topbar-project"
        aria-label="Project"
        value={selectedProjectId ?? ''}
        onChange={(e) => selectProject(e.target.value === '' ? null : Number(e.target.value))}
        className="min-w-0 max-w-44 truncate bg-transparent text-ink outline-none [color-scheme:dark] [&>option]:bg-night"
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
      {ceo && (
        <button data-testid="open-ceo" className={`${btn} relative`} onClick={() => showAgent(ceo.id)}
          title="CEO" aria-label={ceoNeedsYou ? 'CEO, a job needs you' : 'CEO'}>
          <Briefcase {...icon} /><span className={label}>CEO</span>
          {ceoNeedsYou && <span data-testid="ceo-dot" aria-hidden className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-warn" />}
        </button>
      )}
      <button data-testid="open-departments" title="Departments" className={btn} onClick={() => setScreen('departments')}><Building2 {...icon} /><span className={label}>Departments</span></button>
      <button data-testid="open-projects" title="Projects" className={btn} onClick={() => setScreen('projects')}><Folder {...icon} /><span className={label}>Projects</span></button>
      <button data-testid="open-automations" className={`${btn} relative`} onClick={() => setScreen('automations')}
        title="Automations" aria-label={automationProblem ? 'Automations, one needs attention' : automationsNeedYou ? 'Automations, a review is ready' : 'Automations'}>
        <CalendarClock {...icon} /><span className={label}>Automations</span>
        {automationsNeedYou && <span data-testid="automations-dot" aria-hidden className={`absolute -right-0.5 -top-0.5 size-2.5 rounded-full ${automationProblem ? 'bg-danger' : 'bg-warn'}`} />}
      </button>
      <button data-testid="open-hiring" title="Hire" className={btn} onClick={() => setScreen('hiring')}><UserPlus {...icon} /><span className={label}>Hire</span></button>
      <button data-testid="open-settings" title="Settings" className={btn} onClick={() => setScreen('settings')}><Settings {...icon} /><span className={label}>Settings</span></button>
    </header>
  );
}
