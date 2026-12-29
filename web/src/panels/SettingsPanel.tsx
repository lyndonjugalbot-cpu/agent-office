import { BUDGET_MAX_USD, BUDGET_MIN_USD, CONCURRENCY_MAX, CONCURRENCY_MIN, type RosterStatus } from '@agent-office/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { BackgroundSection } from './BackgroundSection';
import { claudeStatusView, type Segment } from './claudeStatus';
import { providerActions } from './providers';
import { ProvidersSection } from './ProvidersSection';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

export function SettingsPanel() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const [budget, setBudget] = useState(String(snapshot.settings.defaultBudgetUsd));
  const [concurrency, setConcurrency] = useState(snapshot.settings.concurrency);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterResult, setRosterResult] = useState<RosterStatus | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const [checking, setChecking] = useState(false);
  const [authAction, setAuthAction] = useState<'login' | 'logout' | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const claude = claudeStatusView(snapshot.settings.claude);
  const claudeStatus = snapshot.settings.providers.find((p) => p.provider === 'claude');
  const claudeActions = claudeStatus ? providerActions(claudeStatus) : { canLogin: false, canLogout: false, note: null };

  const checkAgain = async (): Promise<void> => {
    setChecking(true);
    setCheckError(null);
    try {
      await api.checkClaude();
    } catch {
      setCheckError('Could not check the sign-in');
    } finally {
      setChecking(false);
    }
  };

  const runClaudeAuth = async (action: 'login' | 'logout'): Promise<void> => {
    setAuthAction(action);
    setCheckError(null);
    try {
      await (action === 'login' ? api.loginProvider('claude') : api.logoutProvider('claude'));
    } catch (err) {
      setCheckError(errText(err, action === 'login' ? 'Could not sign in to Claude' : 'Could not sign out of Claude'));
    } finally {
      setAuthAction(null);
    }
  };

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await api.putSettings({
        defaultBudgetUsd: Number(budget),
        concurrency,
      });
      setSaved(true);
    } catch (err) {
      setError(errText(err, 'Could not save the settings'));
    }
  };

  const updateRoster = async (): Promise<void> => {
    setRosterBusy(true);
    setRosterError(null);
    try {
      setRosterResult(await api.updateRoster());
    } catch (err) {
      setRosterError(errText(err, 'Could not update the roster'));
    } finally {
      setRosterBusy(false);
    }
  };

  const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-md space-y-6 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Settings</h1>
          <button className="ml-auto text-muted hover:text-ink" onClick={() => setScreen('office')}>Close</button>
        </div>
        <h2 className="text-base font-semibold">Providers</h2>
        <section className="space-y-2" aria-labelledby="claude-heading">
          <h3 id="claude-heading" className="font-semibold">Claude</h3>
          <p data-testid="claude-status" data-state={snapshot.settings.claude.state}>
            {claude.line.map((part: Segment, i) => (typeof part === 'string' ? part : <code key={i}>{part.code}</code>))}
          </p>
          {claude.command && <p>Run <code data-testid="claude-command">{claude.command}</code></p>}
          <p className="text-muted">Keep extra usage turned off in your Claude account settings.</p>
          {claude.held && <p data-testid="claude-held" className="text-danger">{claude.held}</p>}
          <div className="flex flex-wrap gap-2">
            {claudeActions.canLogin && (
              <button data-testid="claude-login" type="button" disabled={checking || authAction !== null} onClick={() => void runClaudeAuth('login')}
                className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50">
                {authAction === 'login' ? 'Signing in… (finish in browser)' : 'Sign in'}
              </button>
            )}
            {claudeActions.canLogout && (
              <button data-testid="claude-logout" type="button" disabled={checking || authAction !== null} onClick={() => void runClaudeAuth('logout')}
                className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 disabled:opacity-50">
                {authAction === 'logout' ? 'Signing out…' : 'Sign out'}
              </button>
            )}
            <button data-testid="claude-check" type="button" disabled={checking || authAction !== null} onClick={() => void checkAgain()}
              className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 disabled:opacity-50">
              Check again
            </button>
          </div>
          {checkError && <p role="alert" className="text-danger">{checkError}</p>}
        </section>
        <ProvidersSection providers={snapshot.settings.providers} order={snapshot.settings.providerOrder} />
        <form onSubmit={save} className="space-y-3">
          <label className="block">Task size cap (API-price estimate)
            <input data-testid="settings-budget" type="number" min={BUDGET_MIN_USD} max={BUDGET_MAX_USD} step="0.01" value={budget}
              aria-describedby="settings-budget-help" onChange={(e) => setBudget(e.target.value)} className={field} />
          </label>
          <p id="settings-budget-help" className="text-muted">Nothing is billed. This is Claude's own estimate, used to stop a runaway task.</p>
          <label className="block">Tasks at the same time
            <select data-testid="settings-concurrency" aria-describedby="settings-concurrency-help" value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} className={field}>
              {Array.from({ length: CONCURRENCY_MAX - CONCURRENCY_MIN + 1 }, (_, i) => CONCURRENCY_MIN + i).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <p id="settings-concurrency-help" className="text-muted">Every running agent uses the same Claude plan as your own Claude Code.</p>
          {error && <p role="alert" className="text-danger">{error}</p>}
          {saved && <p data-testid="settings-saved" className="text-money">Saved</p>}
          <button data-testid="settings-save" type="submit" className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium">Save</button>
        </form>
        <BackgroundSection />
        <div className="space-y-2 border-t border-line pt-4">
          <button data-testid="roster-update" disabled={rosterBusy} onClick={() => void updateRoster()}
            className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 disabled:opacity-50">
            {rosterBusy ? 'Updating…' : 'Update roster'}
          </button>
          {rosterError && <p role="alert" className="text-danger">{rosterError}</p>}
          {rosterResult && (
            <p data-testid="roster-status" className="text-ink">
              {rosterResult.available ? 'Roster is available' : 'Roster is unavailable'}
              {rosterResult.updatedAt ? `, updated ${rosterResult.updatedAt}` : ''}
              {rosterResult.error ? `: ${rosterResult.error}` : ''}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
