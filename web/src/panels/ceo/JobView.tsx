import { JOB_STEPS_MAX, JOB_TEXT_MAX, type Job } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { usageText } from '../budget';
import { statusText as taskStatusText } from '../status';
import { StepsEditor } from './StepsEditor';
import { holdText, jobNeedsOwner, planDraft, statusText, stepsBody, type StepDraft } from './view';

const btn = 'rounded-full border border-line bg-surface px-3 py-1 text-sm outline-none hover:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50';
const primary = 'rounded-full border border-accent bg-accent-strong px-4 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50';
const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] px-2 py-1';
const ASK_AGAIN = 'Please answer again. End your final message with one json block: either a plan or a question, as described.';

/** One job (CEO spec §9.3): the owner's words, then the question, the plan with the step editor, or the steps. */
export function JobView({ jobId, onBack, onOpenTask }: { jobId: number; onBack(): void; onOpenTask(taskId: number): void }) {
  const live = useOffice((s) => s.snapshot!.jobs.find((j) => j.id === jobId));
  const [fetched, setFetched] = useState<Job | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // A finished job may have left the snapshot's window: fetch it once.
  useEffect(() => {
    if (live) return;
    let current = true;
    api.job(jobId).then((j) => current && setFetched(j), (e: unknown) => current && setLoadError(e instanceof Error ? e.message : 'Could not load this job'));
    return () => { current = false; };
  }, [jobId, live]);
  const job = live ?? fetched;

  return (
    <div className="space-y-3 text-sm">
      <button data-testid="job-back" className="text-muted hover:text-ink" onClick={onBack}>← Jobs</button>
      {!job ? (
        loadError ? <p role="alert" className="text-danger">{loadError}</p> : <p className="text-muted">Loading the job…</p>
      ) : (
        <Body key={job.id} job={job} onOpenTask={onOpenTask} />
      )}
    </div>
  );
}

function Body({ job, onOpenTask }: { job: Job; onOpenTask(taskId: number): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);

  const run = async (action: () => Promise<unknown>, fallback: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const open = !['done', 'ended'].includes(job.status);

  return (
    <div data-testid="job-view" data-status={job.status} className="space-y-3">
      <blockquote className="whitespace-pre-wrap rounded-xl border border-line bg-night-2 p-2 text-ink">{job.text ?? 'Scheduled pipeline'}</blockquote>
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="job-status" className={`rounded-full border px-2 py-0.5 font-medium ${jobNeedsOwner(job) ? 'border-warn text-warn' : 'border-line'}`}>{statusText(job)}</span>
        <span className="text-xs text-muted">{usageText(job.costUsd)}</span>
      </div>

      {job.phase === 'planning' && <Planning job={job} busy={busy} run={run} onOpenTask={onOpenTask} />}
      {job.phase === 'question' && (
        <div className="space-y-2">
          <p className="font-medium">The CEO asks:</p>
          <p data-testid="job-question" className="whitespace-pre-wrap rounded-xl border border-warn/60 p-2">{job.question}</p>
          <ReplyBox testId="job-answer" label="Your answer" button="Answer" busy={busy} onSend={(text) => run(() => api.replyToCeo(job.id, text), 'Could not send the answer')} />
        </div>
      )}
      {job.phase === 'proposed' && job.plan && <Proposed job={job} busy={busy} run={run} />}
      {(job.phase === 'approved' || job.phase === 'done' || job.phase === 'ended') && job.steps.length > 0 && (
        <Steps job={job} busy={busy} run={run} onOpenTask={onOpenTask} />
      )}
      {job.planningTaskId !== null && job.phase !== 'planning' && (
        <button data-testid="job-ceo-activity" className="text-xs text-muted underline hover:text-ink" onClick={() => onOpenTask(job.planningTaskId!)}>The CEO's notes</button>
      )}

      {error && <p role="alert" className="text-danger">{error}</p>}
      {open && (ending ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>End this job? Anything running in it stops.</span>
          <button data-testid="job-end-confirm" disabled={busy} className="rounded-full border border-danger px-3 py-1 text-danger" onClick={() => void run(() => api.endJob(job.id), 'Could not end the job').then(() => setEnding(false))}>End it</button>
          <button className={btn} onClick={() => setEnding(false)}>Keep going</button>
        </div>
      ) : (
        <button data-testid="job-end" disabled={busy} className="rounded-full border border-danger/60 px-3 py-1 text-sm text-danger outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => setEnding(true)}>End job</button>
      ))}
    </div>
  );
}

type Run = (action: () => Promise<unknown>, fallback: string) => Promise<boolean>;

function Planning({ job, busy, run, onOpenTask }: { job: Job; busy: boolean; run: Run; onOpenTask(taskId: number): void }) {
  const notes = job.planningTaskId !== null && (
    <button data-testid="job-ceo-activity" className={btn} onClick={() => onOpenTask(job.planningTaskId!)}>
      {job.status === 'stopped' ? 'Open the CEO\'s activity to resume' : 'See what the CEO is doing'}
    </button>
  );
  if (job.status === 'plan_failed') {
    return (
      <div className="space-y-2">
        <p data-testid="job-plan-error" className="text-danger">{job.planError}</p>
        <div className="flex flex-wrap gap-2">
          <button data-testid="job-ask-again" disabled={busy} className={primary} onClick={() => void run(() => api.replyToCeo(job.id, ASK_AGAIN), 'Could not ask again')}>Ask again</button>
          {notes}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-muted">{job.status === 'stopped' ? 'The CEO stopped before the plan was ready.' : 'The CEO is reading the project and planning who does what.'}</p>
      {notes}
    </div>
  );
}

function Proposed({ job, busy, run }: { job: Job; busy: boolean; run: Run }) {
  const team = useOffice((s) => s.snapshot!.team);
  const defaultBudget = useOffice((s) => s.snapshot!.settings.defaultBudgetUsd);
  const plan = job.plan!;
  const [steps, setSteps] = useState<StepDraft[]>(() => planDraft(plan.steps));
  const body = stepsBody(steps, team, defaultBudget);
  return (
    <div className="space-y-2">
      <p className="font-medium">The CEO's plan</p>
      <p data-testid="job-plan-summary" className="whitespace-pre-wrap">{plan.summary}</p>
      {plan.missing.length > 0 && (
        <p data-testid="job-plan-missing" className="rounded-xl border border-warn/60 p-2 text-warn">The CEO suggests hiring: {plan.missing.join(', ')}.</p>
      )}
      <StepsEditor steps={steps} onChange={setSteps} testId="plan-steps" />
      <button data-testid="job-approve" disabled={busy || body === null} className={primary}
        onClick={() => body && void run(() => api.approveJob(job.id, body), 'Could not approve the plan')}>Approve and start</button>
      <details className="rounded-xl border border-line p-2">
        <summary className="cursor-pointer text-muted">Ask the CEO for changes</summary>
        <ReplyBox testId="job-change" label="What should change?" button="Send" busy={busy} onSend={(text) => run(() => api.replyToCeo(job.id, text), 'Could not send that')} />
      </details>
    </div>
  );
}

function Steps({ job, busy, run, onOpenTask }: { job: Job; busy: boolean; run: Run; onOpenTask(taskId: number): void }) {
  const team = useOffice((s) => s.snapshot!.team);
  const defaultBudget = useOffice((s) => s.snapshot!.settings.defaultBudgetUsd);
  const limitedUntil = useOffice((s) => s.snapshot!.planUsage.limitedUntil);
  const started = (job.currentStep ?? -1) + 1;
  const [editing, setEditing] = useState<StepDraft[] | null>(null);
  const hold = holdText(job);
  const lastBlocked = job.hold === 'blocked' && started >= job.steps.length;
  const edited = editing && stepsBody(editing, team, defaultBudget);
  // Steps can change while the job waits between steps, and while it is held before one.
  const canChange = job.status === 'held' && started < job.steps.length;

  return (
    <div className="space-y-2">
      <ol className="space-y-2">
        {job.steps.map((s, i) => {
          const agent = team.find((a) => a.id === s.agentId);
          return (
            <li key={i} data-testid={`job-step-${i}`} data-status={s.status ?? 'waiting'} className="rounded-xl border border-line bg-night-2 p-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted">{i + 1}</span>
                <span style={{ color: agent?.color }}>{agent?.emoji ?? '•'}</span>
                <span className="min-w-0 flex-1 truncate">{agent?.nickname ?? 'An agent who left'}</span>
                <span className="text-xs text-muted">{s.status ? taskStatusText(s.status, limitedUntil, new Date()) : 'Not started'}</span>
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-muted">{s.instructions}</p>
              {s.result && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs">Result</summary>
                  <p data-testid={`job-step-result-${i}`} className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap text-xs">{s.result}</p>
                </details>
              )}
              <div className="mt-1 flex items-center gap-2">
                {s.taskId !== null && <button data-testid={`job-step-open-${i}`} className="text-xs underline hover:text-muted" onClick={() => onOpenTask(s.taskId!)}>Open activity</button>}
                <span className="flex-1" />
                {s.taskId !== null && <span className="text-xs text-muted">{usageText(s.costUsd)}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      {job.status === 'stopped' && job.currentStep !== null && job.steps[job.currentStep]?.taskId != null && (
        <p className="text-warn">
          Step {job.currentStep + 1} stopped.{' '}
          <button data-testid="job-open-stopped" className="underline" onClick={() => onOpenTask(job.steps[job.currentStep!]!.taskId!)}>Open its activity</button> to retry or resume it.
        </p>
      )}
      {hold && (
        <div data-testid="job-hold" className="space-y-2 rounded-xl border border-warn/60 p-2">
          <p className="text-warn">{hold}</p>
          <div className="flex flex-wrap gap-2">
            {!editing && <button data-testid="job-continue" disabled={busy || lastBlocked} className={primary} onClick={() => void run(() => api.continueJob(job.id), 'Could not continue')}>Continue</button>}
            {canChange && !editing && (
              <button data-testid="job-change-steps" className={btn} onClick={() => setEditing(planDraft(job.steps.slice(started)))}>Change the next steps</button>
            )}
          </div>
          {lastBlocked && <p className="text-xs text-muted">This was the last step. Retry it from its activity, or end the job.</p>}
          {editing && (
            <div className="space-y-2">
              <StepsEditor steps={editing} onChange={setEditing} first={started + 1} max={JOB_STEPS_MAX - started} testId="next-steps" />
              <div className="flex flex-wrap gap-2">
                <button data-testid="job-steps-continue" disabled={busy || !edited} className={primary}
                  onClick={() => edited && void run(() => api.continueJob(job.id, edited), 'Could not continue').then((ok) => ok && setEditing(null))}>Save and continue</button>
                <button data-testid="job-steps-save" disabled={busy || !edited} className={btn}
                  onClick={() => edited && void run(() => api.editJobSteps(job.id, edited), 'Could not save the steps').then((ok) => ok && setEditing(null))}>Save</button>
                <button className={btn} onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ReplyBox({ testId, label, button, busy, onSend }: { testId: string; label: string; button: string; busy: boolean; onSend(text: string): Promise<boolean> }) {
  const [text, setText] = useState('');
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void onSend(text.trim()).then((ok) => ok && setText('')); }}>
      <label className="block">{label}
        <textarea data-testid={`${testId}-text`} rows={3} maxLength={JOB_TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} className={field} />
      </label>
      <button data-testid={`${testId}-send`} type="submit" disabled={busy || !text.trim()} className={primary}>{button}</button>
    </form>
  );
}
