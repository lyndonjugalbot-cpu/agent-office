import { REVIEW_TEXT_MAX, type Automation, type PullReview } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useOffice } from '../../state/store';
import { useVisible } from '../../state/useVisible';
import { ActivityTab } from '../ActivityTab';
import { emptyBox, hasNewer, isChanged, pullLine, reviewAction, withAgentText } from './pulls-view';

const back = 'text-xs text-ink underline outline-none hover:text-muted focus-visible:ring-2 focus-visible:ring-accent';
const button = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 hover:border-accent disabled:opacity-50';
const primary = 'rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50';
const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

/** One pull request: its review, which the owner can change and post, and what the agent did (GitHub trigger spec §10). */
export function PullPage({ automation, pullId, onBack }: { automation: Automation; pullId: number; onBack: () => void }) {
  const connected = useOffice((s) => s.connected);
  const account = useOffice((s) => s.snapshot!.settings.github.login);
  const formUnsaved = useOffice((s) => s.formUnsaved);
  const guard = useOffice((s) => s.guard);
  const visible = useVisible();
  const [pull, setPull] = useState<PullReview | null>(null);
  const [box, setBox] = useState(emptyBox);
  const [busy, setBusy] = useState<'post' | 'review' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const place = (p: PullReview): void => {
    setPull(p);
    setBox((b) => withAgentText(b, p.text));
    setLoadError(null);
  };
  // Every change to a pull request or its review brings a new `automation`, and a new connection may have missed some.
  useEffect(() => {
    if (!connected) return;
    let current = true;
    api.pullReview(automation.id, pullId).then((p) => current && place(p), (e: unknown) => current && setLoadError(errText(e, 'Could not load the pull request')));
    return () => {
      current = false;
    };
  }, [automation, pullId, connected]);

  // A finished review counts as opened once the owner can see it.
  const unseen = pull?.status === 'ready' && !pull.seen;
  useEffect(() => {
    if (unseen && visible) void api.pullSeen(automation.id, pullId).catch(() => {}); // the next change tries again
  }, [unseen, visible, automation.id, pullId]);

  const changed = isChanged(box);
  useEffect(() => {
    if (!changed) return;
    formUnsaved(1);
    return () => formUnsaved(-1);
  }, [changed, formUnsaved]);

  const run = async (what: 'post' | 'review', action: () => Promise<void>, fallback: string): Promise<void> => {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errText(e, fallback));
    } finally {
      setBusy(null);
    }
  };
  const post = (p: PullReview): Promise<void> => run('post', async () => {
    const posted = await api.postReview(automation.id, pullId, { text: box.text, headSha: p.headSha });
    setPull(posted);
    setBox({ from: posted.text, text: posted.text ?? '' });
  }, 'Could not post the review');
  const review = (): Promise<void> => run('review', async () => {
    await api.reviewPull(automation.id, pullId);
  }, 'Could not start the review');

  const leave = <button data-testid="pull-back" className={back} onClick={() => guard(onBack)}>All pull requests</button>;
  if (!pull) return <div className="space-y-3">{leave}{loadError ? <p role="alert" className="text-danger">{loadError}</p> : <p className="text-muted">Loading the pull request…</p>}</div>;
  const line = pullLine(pull, automation.enabled);
  const action = reviewAction(pull);
  return (
    <div data-testid="pull-page" className="space-y-3">
      {leave}
      <div>
        <h3 className="break-words font-semibold">#{pull.number} {pull.title}</h3>
        <p className="text-xs text-muted">{pull.author} · {pull.repo} · <a data-testid="pull-link" href={pull.url} target="_blank" rel="noreferrer" className="underline hover:text-ink">See it on GitHub</a></p>
      </div>
      <p data-testid="pull-status" data-status={pull.status}>
        <span className="font-medium">{line.status}</span>
        {line.notes.length > 0 && <span className="text-warn"> · {line.notes.join(' · ')}</span>}
      </p>
      {pull.status === 'ready' && (pull.text === null ? <p className="text-muted">The agent finished without writing a review.</p> : (
        <div className="space-y-2">
          <label className="block">The review
            <textarea data-testid="pull-text" rows={14} maxLength={REVIEW_TEXT_MAX} value={box.text} disabled={busy === 'post'} onChange={(e) => setBox((b) => ({ ...b, text: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-accent" />
          </label>
          {hasNewer(box, pull.text) && (
            <p data-testid="pull-newer" className="flex flex-wrap items-center gap-2 text-xs text-warn">
              The agent wrote a new version.
              <button data-testid="pull-use-newer" className={back} onClick={() => setBox({ from: pull.text, text: pull.text! })}>Use it</button>
            </p>
          )}
          <p className="text-xs text-muted">This text is posted exactly as it is here, as a comment from {account ? <>your account <span className="text-ink">{account}</span></> : 'your GitHub account'}.</p>
        </div>
      ))}
      {pull.status === 'posted' && <p className="text-muted"><a data-testid="pull-posted" href={pull.postedUrl ?? pull.url} target="_blank" rel="noreferrer" className="text-ink underline hover:text-muted">See your comment on GitHub</a></p>}
      {(error ?? loadError) && <p role="alert" className="text-danger">{error ?? loadError}</p>}
      <div className="flex flex-wrap gap-2">
        {pull.status === 'ready' && pull.text !== null && (
          <button data-testid="pull-post" disabled={busy !== null || !box.text.trim()} className={primary} onClick={() => void post(pull)}>{busy === 'post' ? 'Posting…' : 'Post to GitHub'}</button>
        )}
        {action && <button data-testid="pull-review" disabled={busy !== null} className={button} onClick={() => void review()}>{action}</button>}
      </div>
      {pull.taskId !== null && (
        <section className="space-y-2 border-t border-line pt-3" aria-labelledby="pull-activity">
          <h3 id="pull-activity" className="text-xs text-muted">What the agent did. Reply to ask for changes.</h3>
          <ActivityTab taskId={pull.taskId} />
        </section>
      )}
    </div>
  );
}
