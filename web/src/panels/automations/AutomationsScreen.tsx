import { startText, type Automation } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { officeSync } from '../../state/sync';
import { useNow } from '../../state/useNow';
import { AutomationForm } from './AutomationForm';
import { PullList } from './PullList';
import { RunHistory } from './RunHistory';
import { agentsText, dailyReportDraft, draftOf, emptyDraft, reviewPullsDraft, runLine, startsText, summarizeFilesDraft, whenText, type AutomationDraft } from './view';

const btn = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-2 py-1 text-xs hover:border-accent disabled:opacity-50';
const danger = 'rounded-full border border-danger bg-surface text-danger outline-none focus-visible:ring-2 focus-visible:ring-accent px-2 py-1 text-xs disabled:opacity-50';

function AutomationRow({ automation: a, now, onOpen }: { automation: Automation; now: Date; onOpen: () => void }) {
  const team = useOffice((s) => s.snapshot!.team);
  const projects = useOffice((s) => s.snapshot!.projects);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, fallback: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  if (editing) return <li><AutomationForm automation={a} start={draftOf(a)} onDone={() => setEditing(false)} /></li>;
  const step = a.steps[0];
  const review = a.start.kind === 'pull_request';
  const project = projects.find((p) => p.id === step?.projectId);
  return (
    <li data-testid={`automation-row-${a.id}`} className="space-y-1 rounded-xl border border-line bg-night-2 p-3 backdrop-blur-md">
      <div className="flex items-center gap-2">
        <button data-testid={`automation-open-${a.id}`} title={review ? 'See its pull requests' : 'See its runs'} onClick={onOpen}
          className="min-w-0 flex-1 truncate rounded text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent">{a.name}</button>
        <button data-testid={`automation-toggle-${a.id}`} role="switch" aria-checked={a.enabled} aria-label={`${a.name} is ${a.enabled ? 'on' : 'off'}`} disabled={busy}
          className={`relative h-5 w-9 shrink-0 rounded-full border outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${a.enabled ? 'border-accent bg-accent-strong' : 'border-line bg-surface'}`}
          onClick={() => void run(() => api.editAutomation(a.id, { enabled: !a.enabled }), 'Could not change the automation')}>
          <span aria-hidden className={`absolute top-0.5 size-3.5 rounded-full bg-ink transition-[left] motion-reduce:transition-none ${a.enabled ? 'left-4.5' : 'left-0.5'}`} />
        </button>
      </div>
      <p data-testid={`automation-agents-${a.id}`} className="text-xs text-muted">{agentsText(a, team)} · {project?.name ?? 'A removed project'}</p>
      <p className="text-xs text-ink">
        {startText(a.start)}
        <span className="text-muted"> · {startsText(a, now)}</span>
      </p>
      {a.lastRun && (
        <p data-testid={`automation-last-${a.id}`} className="text-xs text-muted">Last run: {runLine(a.lastRun).status} · {whenText(new Date(a.lastRun.createdAt), now)}</p>
      )}
      {a.problem && <p data-testid={`automation-problem-${a.id}`} className="text-xs text-danger">{a.problem}</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button data-testid={`automation-run-${a.id}`} disabled={busy} className={btn} onClick={() => void run(() => api.runAutomation(a.id), 'Could not start the automation')}>Run now</button>
        <button data-testid={`automation-edit-${a.id}`} disabled={busy} className={btn} onClick={() => setEditing(true)}>Edit</button>
        <button className={btn} onClick={onOpen}>{review ? 'See pull requests' : 'See runs'}</button>
        {confirming ? (
          <>
            <span className="text-xs text-danger">Delete it for good?</span>
            <button data-testid={`automation-delete-confirm-${a.id}`} disabled={busy} className={danger}
              onClick={() => void run(() => api.deleteAutomation(a.id), 'Could not delete the automation').then(() => setConfirming(false))}>Delete</button>
            <button className={btn} onClick={() => setConfirming(false)}>Keep</button>
          </>
        ) : (
          <button data-testid={`automation-delete-${a.id}`} disabled={busy} className={btn} onClick={() => setConfirming(true)}>Delete</button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </li>
  );
}

export function AutomationsScreen() {
  const automations = useOffice((s) => s.snapshot!.automations);
  const schedulesRun = useOffice((s) => s.snapshot!.schedulesRun);
  const setScreen = useOffice((s) => s.setScreen);
  const guard = useOffice((s) => s.guard);
  const pendingLeave = useOffice((s) => s.pendingLeave);
  const keepEditing = useOffice((s) => s.keepEditing);
  const discardAndLeave = useOffice((s) => s.discardAndLeave);
  const [adding, setAdding] = useState<AutomationDraft | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const now = useNow();
  // Whether a project's folder is there changes outside the app, with no event: load it fresh for the form.
  useEffect(() => officeSync.refetch(), []);

  const primary = 'rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium';
  const plain = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 hover:border-accent';
  const empty = automations.length === 0;
  const open = automations.find((a) => a.id === openId);
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-xl space-y-4 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Automations</h1>
          <button className="ml-auto text-muted hover:text-ink" onClick={() => setScreen('office')}>Close</button>
        </div>
        {pendingLeave && (
          <div data-testid="screen-leave" role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/60 p-2">
            <span className="text-warn">You have changes you haven't saved.</span>
            <button data-testid="screen-leave-discard" className="rounded-full border border-danger px-3 py-1 text-danger" onClick={discardAndLeave}>Discard them</button>
            <button data-testid="screen-leave-keep" className="rounded-full border border-line px-3 py-1" onClick={keepEditing}>Keep editing</button>
          </div>
        )}
        {open ? (
          <>
            <button className="text-xs text-ink underline outline-none hover:text-muted focus-visible:ring-2 focus-visible:ring-accent" onClick={() => guard(() => setOpenId(null))}>All automations</button>
            <h2 className="font-semibold">{open.name}</h2>
            {open.problem && <p className="text-xs text-danger">{open.problem}</p>}
            {open.start.kind === 'pull_request' ? <PullList key={open.id} automation={open} /> : <RunHistory key={open.id} automation={open} />}
          </>
        ) : (
          <>
            {empty && !adding && <p className="text-muted">An automation gives an agent the same task on a schedule, or when files or pull requests arrive, so the work gets done without you starting it.</p>}
            {!schedulesRun && <p data-testid="automations-by-hand" className="text-xs text-warn">Automations start by themselves only in the desktop app. Run now works here.</p>}
            <ul className="space-y-2">{automations.map((a) => <AutomationRow key={a.id} automation={a} now={now} onOpen={() => guard(() => setOpenId(a.id))} />)}</ul>
            {adding ? (
              <AutomationForm start={adding} onDone={() => setAdding(null)} />
            ) : (
              <div className="flex flex-wrap gap-2">
                {empty && <button data-testid="automation-report" className={primary} onClick={() => setAdding(dailyReportDraft())}>Create a daily project report</button>}
                {empty && <button data-testid="automation-files" className={plain} onClick={() => setAdding(summarizeFilesDraft())}>Summarize files I drop in</button>}
                {empty && <button data-testid="automation-pulls" className={plain} onClick={() => setAdding(reviewPullsDraft())}>Review my pull requests</button>}
                <button data-testid="automation-new" className={empty ? plain : primary} onClick={() => setAdding(emptyDraft())}>New automation</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
