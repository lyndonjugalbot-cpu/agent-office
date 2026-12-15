import { PROVIDER_LABELS, type ClaudeView, type ProviderStatus } from '@agent-office/shared';
import { useState } from 'react';
import { api } from '../api';
import { claudeStatusView, type Segment } from './claudeStatus';
import { providerActions, providerCard } from './providers';

const button = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 text-sm disabled:opacity-50';
const primary = 'rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 text-sm font-medium disabled:opacity-50';

function GateCard({ s, claude }: { s: ProviderStatus; claude: ClaudeView }) {
  const p = s.provider;
  const actions = providerActions(s);
  const claudeView = p === 'claude' ? claudeStatusView(claude) : null;
  const otherView = p !== 'claude' ? providerCard(s) : null;
  const [busy, setBusy] = useState<'login' | 'check' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (): Promise<void> => {
    setBusy('login');
    setError(null);
    try {
      await api.loginProvider(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not sign in to ${PROVIDER_LABELS[p]}`);
    } finally {
      setBusy(null);
    }
  };

  const check = async (): Promise<void> => {
    setBusy('check');
    setError(null);
    try {
      if (p === 'claude') await api.checkClaude();
      else await api.checkProvider(p);
    } catch {
      setError('Could not check the sign-in');
    } finally {
      setBusy(null);
    }
  };

  const command = claudeView ? claudeView.command : otherView?.command ?? null;

  return (
    <section data-testid={`gate-provider-${p}`} className="space-y-2 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">{PROVIDER_LABELS[p]}</h2>
        {!s.runnable && <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">Coming soon</span>}
      </div>
      <p className="text-sm text-ink">
        {claudeView
          ? claudeView.line.map((part: Segment, i) => (typeof part === 'string' ? part : <code key={i}>{part.code}</code>))
          : otherView?.line}
      </p>
      {actions.note && <p className="text-xs text-muted">{actions.note}</p>}
      {command && <p className="text-xs text-muted">Or run <code>{command}</code> in a terminal.</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        {actions.canLogin && (
          <button data-testid={`gate-login-${p}`} type="button" disabled={busy !== null} onClick={() => void signIn()} className={primary}>
            {busy === 'login' ? 'Signing in… (finish in browser)' : `Sign in with ${PROVIDER_LABELS[p]}`}
          </button>
        )}
        <button data-testid={`gate-check-${p}`} type="button" disabled={busy !== null} onClick={() => void check()} className={button}>
          {busy === 'check' ? 'Checking…' : 'Check again'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </section>
  );
}

/** Full-screen onboarding gate shown when zero runnable providers are signed in. */
export function OnboardingGate({ mode, providers, claude }: { mode: 'checking' | 'locked'; providers: ProviderStatus[]; claude: ClaudeView }) {
  if (mode === 'checking') {
    return (
      <div data-testid="onboarding-checking" className="flex h-full items-center justify-center bg-night p-6 text-muted">
        Checking your provider sign-ins…
      </div>
    );
  }
  return (
    <div data-testid="onboarding-gate" className="flex h-full overflow-y-auto bg-night p-6">
      <div className="m-auto w-full max-w-lg space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-semibold">Welcome to Agent Office</h1>
          <p className="text-sm text-muted">
            Sign in with at least one AI subscription to enter your office. Subscriptions only — no API keys.
          </p>
        </div>
        <div className="space-y-3">
          {providers.map((s) => (
            <GateCard key={s.provider} s={s} claude={claude} />
          ))}
        </div>
      </div>
    </div>
  );
}
