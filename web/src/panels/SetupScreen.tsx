import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { officeSync } from '../state/sync';

/**
 * First run: the owner pastes their Anthropic API key once. It is write-only; the server never sends it back.
 * The same screen comes back when the server rejected the saved key; an office that already has a team or tasks
 * says so instead of welcoming the owner again.
 */
export function SetupScreen() {
  const rejected = useOffice((s) => !!s.snapshot && (s.snapshot.team.length > 0 || s.snapshot.tasks.length > 0));
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.putSettings({ apiKey: key });
      // The settings.updated event flips this screen; the sequenced refetch covers a socket that is down right now.
      officeSync.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the key');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="flex h-full items-center justify-center p-6">
      <form onSubmit={save} className="w-full max-w-md space-y-4 rounded-xl border border-line bg-surface p-6 shadow-lg backdrop-blur-md">
        <h1 className="text-xl font-semibold">{rejected ? 'API key needed' : 'Welcome to Agent Office'}</h1>
        <p data-testid="setup-message" className="text-sm text-ink">
          {rejected
            ? 'Your API key was rejected. Enter a new one to continue.'
            : 'Paste your Anthropic API key to get started. It is stored on this computer only and is never shown again.'}
        </p>
        <input
          data-testid="setup-api-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="API key"
          className="w-full rounded-lg bg-night-2 px-3 py-2 text-sm outline-none ring-1 ring-line focus-visible:ring-2 focus-visible:ring-accent"
        />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button
          data-testid="setup-save"
          type="submit"
          disabled={saving || key.trim() === ''}
          className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          Save
        </button>
      </form>
    </main>
  );
}
