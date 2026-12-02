import { CONCURRENCY_MAX, CONCURRENCY_MIN, type RosterStatus } from '@agent-office/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

export function SettingsPanel() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const setSnapshot = useOffice((s) => s.setSnapshot);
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
      setSnapshot(await api.state());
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

  const field = 'mt-1 w-full rounded bg-slate-800 px-2 py-1';
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-md space-y-6 text-sm">
        <div className="flex items-center">
          <h1 className="text-lg font-semibold">Settings</h1>
          <button className="ml-auto text-slate-400 hover:text-white" onClick={() => setScreen('office')}>Close</button>
        </div>
        <form onSubmit={save} className="space-y-3">
          <label className="block">Replace API key
            <input data-testid="settings-api-key" type="password" autoComplete="off" value={apiKey}
              onChange={(e) => setApiKey(e.target.value)} placeholder="Leave empty to keep the current key" className={field} />
          </label>
          <label className="block">Default budget per task (USD)
            <input data-testid="settings-budget" type="number" min="0.1" max="100" step="0.1" value={budget}
              onChange={(e) => setBudget(e.target.value)} className={field} />
          </label>
          <label className="block">Tasks at the same time
            <select data-testid="settings-concurrency" value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} className={field}>
              {Array.from({ length: CONCURRENCY_MAX - CONCURRENCY_MIN + 1 }, (_, i) => CONCURRENCY_MIN + i).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          {error && <p role="alert" className="text-red-400">{error}</p>}
          {saved && <p data-testid="settings-saved" className="text-emerald-400">Saved</p>}
          <button data-testid="settings-save" type="submit" className="rounded bg-sky-600 px-4 py-2 font-medium">Save</button>
        </form>
        <div className="space-y-2 border-t border-slate-700 pt-4">
          <button data-testid="roster-update" disabled={rosterBusy} onClick={() => void updateRoster()}
            className="rounded bg-slate-700 px-4 py-2 disabled:opacity-50">
            {rosterBusy ? 'Updating…' : 'Update roster'}
          </button>
          {rosterError && <p role="alert" className="text-red-400">{rosterError}</p>}
          {rosterResult && (
            <p data-testid="roster-status" className="text-slate-300">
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
