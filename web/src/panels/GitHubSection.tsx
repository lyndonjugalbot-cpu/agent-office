import { useEffect, useState } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { canSignIn, githubText } from './github';

const button = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 disabled:opacity-50';
const primary = 'rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50';
const link = 'text-ink underline outline-none hover:text-muted focus-visible:ring-2 focus-visible:ring-accent';

/** The GitHub sign-in: how it is, and GitHub's one-time code while it is going on. The app never sees a password. */
export function GitHubSignIn() {
  const github = useOffice((s) => s.snapshot!.settings.github);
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
  // The app asks GitHub only when something needs it, so here it may not have asked yet.
  const unknown = github.state === 'unknown';
  useEffect(() => {
    if (unknown) void run(api.githubStatus, 'Could not check the sign-in');
  }, [unknown]);

  const signing = github.state === 'signing_in';
  return (
    <div data-testid="github-sign-in" className="space-y-2">
      <p data-testid="github-status" data-state={github.state} aria-live="polite">{githubText(github)}</p>
      {signing && github.code && (
        <p className="flex flex-wrap items-center gap-3">
          <code data-testid="github-code" className="select-all rounded-lg border border-line bg-night-2 px-3 py-1 text-base font-semibold tracking-widest">{github.code}</code>
          <a data-testid="github-open" href={github.url ?? undefined} target="_blank" rel="noreferrer" className={link}>Open GitHub</a>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {canSignIn(github) && <button data-testid="github-login" type="button" disabled={busy} className={primary} onClick={() => void run(api.githubSignIn, 'Could not start the sign-in')}>Sign in to GitHub</button>}
        {signing
          ? <button data-testid="github-cancel" type="button" className={button} onClick={() => void run(api.githubCancel, 'Could not cancel the sign-in')}>Cancel</button>
          : <button data-testid="github-check" type="button" disabled={busy} className={button} onClick={() => void run(api.githubStatus, 'Could not check the sign-in')}>Check again</button>}
      </div>
      {(error ?? github.error) && <p role="alert" className="text-danger">{error ?? github.error}</p>}
    </div>
  );
}

/** Settings: which GitHub account automations read pull requests with (GitHub trigger spec §10). */
export function GitHubSection() {
  const signedIn = useOffice((s) => s.snapshot!.settings.github.state === 'signed_in');
  return (
    <section data-testid="github-section" className="space-y-2 border-t border-line pt-4" aria-labelledby="github-heading">
      <h2 id="github-heading" className="text-base font-semibold">GitHub</h2>
      <p className="text-muted">For automations that review pull requests. Only the app uses this sign-in, to read pull requests and to post the reviews you approve. Your agents never get it.</p>
      <GitHubSignIn />
      {signedIn && (
        <p className="text-muted">
          To sign out, remove GitHub CLI from <a href="https://github.com/settings/applications" target="_blank" rel="noreferrer" className={link}>your apps on GitHub</a>. That signs out everything on this computer that uses GitHub's tool.
        </p>
      )}
    </section>
  );
}
