import {
  AUTOMATION_NAME_MAX, BUDGET_MAX_USD, BUDGET_MIN_USD, isCeo, JOB_STEPS_MAX, nextRun, Schedule, type Automation,
} from '@agent-office/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { useNow } from '../../state/useNow';
import { BUDGET_HINT, parseBudget } from '../budget';
import { StepsEditor } from '../ceo/StepsEditor';
import { draftBody, draftOf, editBody, whenText, planNote, withKind, type AutomationDraft } from './view';

const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';
const link = 'text-ink underline hover:text-muted';
const KINDS: Array<[Schedule['kind'], string]> = [['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekly', 'Every week'], ['hours', 'Every few hours']];
const EVERY = [1, 2, 3, 4, 6, 8, 12] as const;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Create an automation from `start`, or edit `automation`. */
export function AutomationForm({ automation, start, onDone }: { automation?: Automation; start: AutomationDraft; onDone: () => void }) {
  const team = useOffice((s) => s.snapshot!.team);
  const allProjects = useOffice((s) => s.snapshot!.projects);
  const defaultBudget = useOffice((s) => s.snapshot!.settings.defaultBudgetUsd);
  const setScreen = useOffice((s) => s.setScreen);
  const [draft, setDraft] = useState<AutomationDraft>(automation ? draftOf(automation) : start);
  // What the form opened with: leaving with anything else asks first (CEO spec §9.4).
  const [initial] = useState(() => JSON.stringify(automation ? draftOf(automation) : start));
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AutomationDraft>): void => setDraft((d) => ({ ...d, ...patch }));

  // The CEO only takes jobs.
  const agents = team.filter((a) => a.firedAt === null && !isCeo(a));
  // The project it already works in stays on offer while its folder is missing, so other details can still be changed.
  const keep = automation?.steps[0]?.projectId;
  const projects = allProjects.filter((p) => p.folderExists || p.id === keep);
  const agent = agents.find((a) => a.id === draft.agentId);
  const project = projects.find((p) => p.id === draft.projectId);
  // Only Claude reports a cost; another provider's run is held to its step cap, so its budget is never asked for.
  const priced = !agent || agent.provider === 'claude';
  // An agent who left counts as not chosen yet: the owner picks another one before saving.
  const ready: AutomationDraft = {
    ...draft,
    agentId: agent?.id ?? null,
    projectId: project?.id ?? null,
    budget: priced || parseBudget(draft.budget) !== null ? draft.budget : String(defaultBudget),
    // Cards whose agent left count as not chosen; an agent without a cost has no budget field, so it takes the default.
    more: (draft.more ?? []).map((m) => {
      const a = agents.find((x) => x.id === m.agentId);
      return { ...m, agentId: a?.id ?? null, budget: !a || a.provider === 'claude' || parseBudget(m.budget) !== null ? m.budget : String(defaultBudget) };
    }),
  };
  const dirty = JSON.stringify(draft) !== initial;
  // Leaving the screen, or opening another automation's runs, asks first too.
  const formUnsaved = useOffice((s) => s.formUnsaved);
  useEffect(() => {
    if (!dirty) return;
    formUnsaved(1);
    return () => formUnsaved(-1);
  }, [dirty, formUnsaved]);
  const complete = draftBody(ready) !== null;
  const { schedule } = draft;
  const note = planNote(schedule);
  const now = useNow();
  const next = Schedule.safeParse(schedule).success ? whenText(nextRun(schedule, now), now) : null;

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (automation) {
        const body = editBody(ready);
        if (body) await api.editAutomation(automation.id, body);
      } else {
        const body = draftBody(ready);
        if (body) await api.createAutomation(body);
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the automation');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form data-testid="automation-form" onSubmit={save} className="space-y-3 rounded-xl border border-line p-3 backdrop-blur-md">
      <label className="block">Name
        <input data-testid="automation-name" required maxLength={AUTOMATION_NAME_MAX} value={draft.name} onChange={(e) => set({ name: e.target.value })} className={field} />
      </label>
      <label className="block">Agent
        <select data-testid="automation-agent" required value={agent?.id ?? ''} onChange={(e) => set({ agentId: Number(e.target.value) })} className={field}>
          <option value="" disabled>Choose an agent</option>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.nickname}</option>)}
        </select>
      </label>
      {agents.length === 0 && <p className="text-xs text-warn">You have no agents yet. <button type="button" className={link} onClick={() => setScreen('hiring')}>Hire one</button></p>}
      {!priced && <p data-testid="automation-sandboxed" className="text-xs text-muted">This agent works only inside the project folder and can't go online.</p>}
      <label className="block">Project
        <select data-testid="automation-project" required value={project?.id ?? ''} onChange={(e) => set({ projectId: Number(e.target.value) })} className={field}>
          <option value="" disabled>Choose a project</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.folderExists ? '' : ' (folder not found)'}</option>)}
        </select>
      </label>
      {projects.length === 0 && <p className="text-xs text-warn">You have no projects yet. <button type="button" className={link} onClick={() => setScreen('projects')}>Create one</button></p>}
      <label className="block">What should happen each time?
        <textarea data-testid="automation-instructions" required rows={6} value={draft.instructions} onChange={(e) => set({ instructions: e.target.value })} className={field} />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="block flex-1">Schedule
          <select data-testid="automation-schedule-kind" value={schedule.kind} onChange={(e) => set({ schedule: withKind(schedule, e.target.value as Schedule['kind']) })} className={field}>
            {KINDS.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
        {schedule.kind === 'hours' && (
          <label className="block flex-1">How often
            <select data-testid="automation-every" value={schedule.every} className={field}
              onChange={(e) => set({ schedule: { kind: 'hours', every: Number(e.target.value) as (typeof EVERY)[number] } })}>
              {EVERY.map((n) => <option key={n} value={n}>{n === 1 ? 'Every hour' : `Every ${n} hours`}</option>)}
            </select>
          </label>
        )}
        {schedule.kind === 'weekly' && (
          <label className="block flex-1">Day
            <select data-testid="automation-day" value={schedule.day} onChange={(e) => set({ schedule: { ...schedule, day: Number(e.target.value) } })} className={field}>
              {DAYS.map((label, day) => <option key={label} value={day}>{label}</option>)}
            </select>
          </label>
        )}
        {schedule.kind !== 'hours' && (
          <label className="block flex-1">Time
            <input data-testid="automation-time" type="time" required value={schedule.time} onChange={(e) => set({ schedule: { ...schedule, time: e.target.value } })} className={field} />
          </label>
        )}
      </div>
      {note && <p className="text-xs text-warn">{note}</p>}
      {next && <p data-testid="automation-next" className="text-xs text-muted">{automation && !automation.enabled ? 'Once switched on, it runs next' : 'Next run'}: {next}</p>}
      {priced && (
        <label className="block">Budget for each run (USD)
          <input data-testid="automation-budget" type="number" required min={BUDGET_MIN_USD} max={BUDGET_MAX_USD} step="0.01" value={draft.budget} onChange={(e) => set({ budget: e.target.value })} className={field} />
          <span className="text-xs text-muted">{BUDGET_HINT}</span>
        </label>
      )}
      <div className="space-y-2">
        {(draft.more?.length ?? 0) > 0 && (
          <label className="flex items-center gap-2">
            <input data-testid="automation-check" type="checkbox" checked={draft.checkAfter ?? false} onChange={(e) => set({ checkAfter: e.target.checked })} />
            Check with me after step 1, before the next step
          </label>
        )}
        <StepsEditor steps={draft.more ?? []} onChange={(more) => set({ more })} first={2} min={0} max={JOB_STEPS_MAX - 1} total={false} testId="automation-steps" />
        {(draft.more?.length ?? 0) > 0 && <p className="text-xs text-muted">Each step starts when the one before it is done, in the same project, with its results.</p>}
      </div>
      <p className="text-xs text-muted">Risky steps wait 15 minutes for your answer, then they're declined and the agent carries on without them.</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <button data-testid="automation-save" type="submit" disabled={busy || !complete}
          className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50">Save</button>
        <button data-testid="automation-cancel" type="button" className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2"
          onClick={() => (dirty ? setLeaving(true) : onDone())}>Cancel</button>
      </div>
      {leaving && (
        <div data-testid="automation-leave" className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/60 p-2">
          <span>Leave without saving your changes?</span>
          <button data-testid="automation-discard" type="button" className="rounded-full border border-danger px-3 py-1 text-danger" onClick={onDone}>Discard them</button>
          <button type="button" className="rounded-full border border-line bg-surface px-3 py-1" onClick={() => setLeaving(false)}>Keep editing</button>
        </div>
      )}
    </form>
  );
}
