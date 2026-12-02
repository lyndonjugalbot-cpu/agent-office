import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';

/** First run: the owner pastes their Anthropic API key once. It is write-only; the server never sends it back. */
export function SetupScreen() {
  const setSnapshot = useOffice((s) => s.setSnapshot);
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.putSettings({ apiKey: key });
      setSnapshot(await api.state());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the key');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="flex h-full items-center justify-center p-6">
      <form onSubmit={save} className="w-full max-w-md space-y-4 rounded-lg bg-slate-800 p-6 shadow-lg">
        <h1 className="text-xl font-semibold">Welcome to Agent Office</h1>
        <p className="text-sm text-slate-300">
          Paste your Anthropic API key to get started. It is stored on this computer only and is never shown again.
        </p>
        <input
          data-testid="setup-api-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="API key"
          className="w-full rounded bg-slate-900 px-3 py-2 text-sm outline-none ring-1 ring-slate-600 focus:ring-sky-500"
        />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button
          data-testid="setup-save"
          type="submit"
          disabled={saving || key.trim() === ''}
          className="rounded bg-sky-600 px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          Save
        </button>
      </form>
    </main>
  );
}
