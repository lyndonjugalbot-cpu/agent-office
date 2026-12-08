import { BUDGET_MAX_USD, BUDGET_MIN_USD, CONCURRENCY_MAX, CONCURRENCY_MIN, type RosterStatus } from '@agent-office/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

export function SettingsPanel() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const [apiKey, setApiKey] = useState('');
  const [budget, setBudget] = useState(String(snapshot.settings.defaultBudgetUsd));
  const [concurrency, setConcurrency] = useState(snapshot.settings.concurrency);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterResult, setRosterResult] = useState<RosterStatus | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await api.putSettings({
        ...(apiKey.trim() ? { apiKey } : {}),
        defaultBudgetUsd: Number(budget),
        concurrency,
      });
      setApiKey('');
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
        <form onSubmit={save} className="space-y-3">
          <label className="block">Replace API key
            <input data-testid="settings-api-key" type="password" autoComplete="new-password" value={apiKey}
              onChange={(e) => setApiKey(e.target.value)} placeholder="Leave empty to keep the current key" className={field} />
          </label>
          <label className="block">Default budget per task (USD)
            <input data-testid="settings-budget" type="number" min={BUDGET_MIN_USD} max={BUDGET_MAX_USD} step="0.01" value={budget}
              onChange={(e) => setBudget(e.target.value)} className={field} />
          </label>
          <label className="block">Tasks at the same time
            <select data-testid="settings-concurrency" value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} className={field}>
              {Array.from({ length: CONCURRENCY_MAX - CONCURRENCY_MIN + 1 }, (_, i) => CONCURRENCY_MIN + i).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          {error && <p role="alert" className="text-danger">{error}</p>}
          {saved && <p data-testid="settings-saved" className="text-money">Saved</p>}
          <button data-testid="settings-save" type="submit" className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium">Save</button>
        </form>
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
