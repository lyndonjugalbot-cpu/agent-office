import { PROVIDER_LABELS, type Provider, type ProviderStatus } from '@agent-office/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { move, providerActions, providerCard, reorder } from './providers';

const button = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 disabled:opacity-50';
const primaryButton = 'rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50';
const small = 'rounded border border-line bg-surface px-2 outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-30';

/** A ChatGPT or Gemini card: its sign-in line, Sign in / Sign out buttons, the command to sign in, and Check again. */
function ProviderCard({ s }: { s: ProviderStatus }) {
  const p = s.provider;
  const card = providerCard(s);
  const actions = providerActions(s);
  const [busy, setBusy] = useState<'check' | 'login' | 'logout' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const check = async (): Promise<void> => {
    setBusy('check');
    setError(null);
    try {
      await api.checkProvider(p);
    } catch {
      setError('Could not check the sign-in');
    } finally {
      setBusy(null);
    }
  };
  const runAuth = async (action: 'login' | 'logout'): Promise<void> => {
    setBusy(action);
    setError(null);
    try {
      await (action === 'login' ? api.loginProvider(p) : api.logoutProvider(p));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not ${action === 'login' ? 'sign in' : 'sign out'}`);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section data-testid={`provider-card-${p}`} className="space-y-2" aria-labelledby={`${p}-heading`}>
      <h3 id={`${p}-heading`} className="font-semibold">
        {PROVIDER_LABELS[p]}
        {!s.runnable && <span className="ml-2 rounded-full border border-line px-2 text-xs font-normal text-muted">Coming soon</span>}
      </h3>
      <p data-testid={`provider-status-${p}`} data-state={s.state}>{card.line}</p>
      {actions.note && <p className="text-muted">{actions.note}</p>}
      {card.command && <p>Run <code data-testid={`provider-command-${p}`}>{card.command}</code></p>}
      <div className="flex flex-wrap gap-2">
        {actions.canLogin && (
          <button data-testid={`provider-login-${p}`} type="button" disabled={busy !== null} onClick={() => void runAuth('login')} className={primaryButton}>
            {busy === 'login' ? 'Signing in… (finish in browser)' : 'Sign in'}
          </button>
        )}
        {actions.canLogout && (
          <button data-testid={`provider-logout-${p}`} type="button" disabled={busy !== null} onClick={() => void runAuth('logout')} className={button}>
            {busy === 'logout' ? 'Signing out…' : 'Sign out'}
          </button>
        )}
        <button data-testid={`provider-check-${p}`} type="button" disabled={busy !== null} onClick={() => void check()} className={button}>Check again</button>
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </section>
  );
}

/**
 * The fallback order: where a task goes when its provider reaches its limit. Drag to reorder, or use the up and down
 * buttons; each change is saved at once.
 */
function FallbackOrder({ order }: { order: Provider[] }) {
  const [shown, setShown] = useState(order);
  const [error, setError] = useState<string | null>(null);
  const dragFrom = useRef<number | null>(null);
  useEffect(() => setShown(order), [order]);
  const save = async (next: Provider[]): Promise<void> => {
    const before = shown;
    setShown(next);
    setError(null);
    try {
      await api.putSettings({ providerOrder: next });
    } catch {
      setShown(before);
      setError('Could not save the order');
    }
  };
  return (
    <section className="space-y-2" aria-labelledby="fallback-heading">
      <h3 id="fallback-heading" className="font-semibold">Fallback order</h3>
      <p className="text-muted">When an agent's provider reaches its limit, its task continues on the next one in this list.</p>
      <ol data-testid="provider-order" className="space-y-1">
        {shown.map((p, i) => (
          <li key={p} data-testid={`provider-order-${p}`} draggable
            onDragStart={() => { dragFrom.current = i; }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const from = dragFrom.current;
              dragFrom.current = null;
              if (from !== null && from !== i) void save(reorder(shown, from, i));
            }}
            className="flex cursor-grab items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1">
            <span className="w-4 text-muted">{i + 1}</span>
            <span className="flex-1">{PROVIDER_LABELS[p]}</span>
            <button type="button" data-testid={`provider-up-${p}`} aria-label={`Move ${PROVIDER_LABELS[p]} up`} disabled={i === 0}
              onClick={() => void save(move(shown, p, -1))} className={small}>↑</button>
            <button type="button" data-testid={`provider-down-${p}`} aria-label={`Move ${PROVIDER_LABELS[p]} down`} disabled={i === shown.length - 1}
              onClick={() => void save(move(shown, p, 1))} className={small}>↓</button>
          </li>
        ))}
      </ol>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </section>
  );
}

/** The ChatGPT and Gemini cards (Claude's stays in the Settings panel, first) and the fallback order. */
export function ProvidersSection({ providers, order }: { providers: ProviderStatus[]; order: Provider[] }) {
  return (
    <>
      {providers.filter((s) => s.provider !== 'claude').map((s) => <ProviderCard key={s.provider} s={s} />)}
      <FallbackOrder order={order} />
    </>
  );
}
