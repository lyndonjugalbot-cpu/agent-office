import {
  AUTOMATION_NAME_MAX, FilesStart, FOLDER_MESSAGE, isCeo, isTimed, JOB_STEPS_MAX, nextRun, Schedule, WATCHED_FOLDER_MAX, type Automation, type Start,
} from '@agent-office/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { useNow } from '../../state/useNow';
import { StepsEditor } from '../ceo/StepsEditor';
import { PullStart } from './PullStart';
import { draftBody, draftOf, editBody, whenText, planNote, withKind, type AutomationDraft } from './view';

const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';
const link = 'text-ink underline hover:text-muted';
const KINDS: Array<[Start['kind'], string]> = [['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekly', 'Every week'], ['hours', 'Every few hours'], ['files', 'When files arrive'], ['pull_request', 'When a pull request is opened']];
const EVERY = [1, 2, 3, 4, 6, 8, 12] as const;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Create an automation from `start`, or edit `automation`. */
export function AutomationForm({ automation, start, onDone }: { automation?: Automation; start: AutomationDraft; onDone: () => void }) {
  const team = useOffice((s) => s.snapshot!.team);
  const allProjects = useOffice((s) => s.snapshot!.projects);
  const offlineCommands = useOffice((s) => s.snapshot!.offlineCommands);
  const setScreen = useOffice((s) => s.setScreen);
  const [draft, setDraft] = useState<AutomationDraft>(automation ? draftOf(automation) : start);
  // What the form opened with: leaving with anything else asks first (CEO spec §9.4).
  const [initial] = useState(() => JSON.stringify(automation ? draftOf(automation) : start));
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AutomationDraft>): void => setDraft((d) => ({ ...d, ...patch }));

  const starts = draft.start;
  // Only Claude agents can be kept from running commands, so only they review (GitHub trigger spec §9).
  const review = starts.kind === 'pull_request';
  // The CEO only takes jobs.
  const agents = team.filter((a) => a.firedAt === null && !isCeo(a) && (!review || a.provider === 'claude'));
  // The project it already works in stays on offer while its folder is missing, so other details can still be changed.
  const keep = automation?.steps[0]?.projectId;
  const projects = allProjects.filter((p) => p.folderExists || p.id === keep);
  const agent = agents.find((a) => a.id === draft.agentId);
  const project = projects.find((p) => p.id === draft.projectId);
  // Another provider's agent works in its own sandbox, and the form says so.
  const sandboxed = !!agent && agent.provider !== 'claude';
  // An agent who left counts as not chosen yet: the owner picks another one before saving.
  const ready: AutomationDraft = {
    ...draft,
    agentId: agent?.id ?? null,
    projectId: project?.id ?? null,
    // Cards whose agent left count as not chosen.
    more: (draft.more ?? []).map((m) => ({ ...m, agentId: agents.find((x) => x.id === m.agentId)?.id ?? null })),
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
  const note = planNote(starts);
  const now = useNow();
  const schedule = Schedule.safeParse(starts);
  const next = schedule.success ? whenText(nextRun(schedule.data, now), now) : null;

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
      {agents.length === 0 && <p data-testid="automation-no-agents" className="text-xs text-warn">{review ? 'Reviews need a Claude agent.' : 'You have no agents yet.'} <button type="button" className={link} onClick={() => setScreen('hiring')}>Hire one</button></p>}
      {sandboxed && <p data-testid="automation-sandboxed" className="text-xs text-muted">This agent works only inside the project folder and can't go online.</p>}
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
        <label className="block flex-1">Starts
          <select data-testid="automation-schedule-kind" value={starts.kind} onChange={(e) => set({ start: withKind(starts, e.target.value as Start['kind']) })} className={field}>
            {KINDS.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
        {starts.kind === 'hours' && (
          <label className="block flex-1">How often
            <select data-testid="automation-every" value={starts.every} className={field}
              onChange={(e) => set({ start: { kind: 'hours', every: Number(e.target.value) as (typeof EVERY)[number] } })}>
              {EVERY.map((n) => <option key={n} value={n}>{n === 1 ? 'Every hour' : `Every ${n} hours`}</option>)}
            </select>
          </label>
        )}
        {starts.kind === 'weekly' && (
          <label className="block flex-1">Day
            <select data-testid="automation-day" value={starts.day} onChange={(e) => set({ start: { ...starts, day: Number(e.target.value) } })} className={field}>
              {DAYS.map((label, day) => <option key={label} value={day}>{label}</option>)}
            </select>
          </label>
        )}
        {starts.kind === 'files' && (
          <label className="block flex-1">Folder in the project
            <input data-testid="automation-folder" required maxLength={WATCHED_FOLDER_MAX} value={starts.folder} onChange={(e) => set({ start: { ...starts, folder: e.target.value } })} className={field} />
          </label>
        )}
        {isTimed(starts) && starts.kind !== 'hours' && (
          <label className="block flex-1">Time
            <input data-testid="automation-time" type="time" required value={starts.time} onChange={(e) => set({ start: { ...starts, time: e.target.value } })} className={field} />
          </label>
        )}
      </div>
      {starts.kind === 'files' && (
        <div className="space-y-2">
          {FilesStart.safeParse(starts).success
            ? <p className="text-xs text-muted">New files in this folder start a run. Files already there are left alone.</p>
            : <p data-testid="automation-folder-problem" className="text-xs text-warn">{FOLDER_MESSAGE}</p>}
          <label className="flex items-center gap-2">
            <input data-testid="automation-internet" type="checkbox" role="switch" className="size-4 accent-accent" checked={starts.internet}
              onChange={(e) => set({ start: { ...starts, internet: e.target.checked } })} />
            Let it use the internet
          </label>
          {starts.internet && <p data-testid="automation-internet-warning" className="text-xs text-warn">A file can contain hidden instructions. With internet access, they could make the agent send your project's files to someone.</p>}
          {!starts.internet && !offlineCommands && <p data-testid="automation-no-commands" className="text-xs text-muted">Without internet, Claude agents in these runs can't use commands.</p>}
        </div>
      )}
      {review && <PullStart start={starts} projectId={project?.id ?? null} className={field} onChange={(start) => set({ start })} />}
      {note && <p className="text-xs text-warn">{note}</p>}
      {next && <p data-testid="automation-next" className="text-xs text-muted">{automation && !automation.enabled ? 'Once switched on, it runs next' : 'Next run'}: {next}</p>}
      {!review && <div className="space-y-2">
        {(draft.more?.length ?? 0) > 0 && (
          <label className="flex items-center gap-2">
            <input data-testid="automation-check" type="checkbox" checked={draft.checkAfter ?? false} onChange={(e) => set({ checkAfter: e.target.checked })} />
            Check with me after step 1, before the next step
          </label>
        )}
        <StepsEditor steps={draft.more ?? []} onChange={(more) => set({ more })} first={2} min={0} max={JOB_STEPS_MAX - 1} testId="automation-steps" />
        {(draft.more?.length ?? 0) > 0 && <p className="text-xs text-muted">Each step starts when the one before it is done, in the same project, with its results.</p>}
      </div>}
      {!review && <p className="text-xs text-muted">Risky steps wait 15 minutes for your answer, then they're declined and the agent carries on without them.</p>}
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
