import { isCeo, type HiredAgent, type Provider } from '@agent-office/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { ProviderModelFields } from './ProviderModelFields';

const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

export function ProfileTab({ agent }: { agent: HiredAgent }) {
  const selectAgent = useOffice((s) => s.selectAgent);
  const statuses = useOffice((s) => s.snapshot?.settings.providers ?? []);
  const [nickname, setNickname] = useState(agent.nickname);
  const [provider, setProvider] = useState<Provider>(agent.provider);
  const [model, setModel] = useState<string>(agent.model);
  const [extra, setExtra] = useState(agent.extraInstructions);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patch, setPatch] = useState<string | null>(null);
  const [personaError, setPersonaError] = useState<string | null>(null);
  const [personaText, setPersonaText] = useState<string | null>(null);

  // The hired persona (the saved snapshot), read-only. If the roster no longer has it the endpoint fails and only the slug shows.
  useEffect(() => {
    let current = true;
    api.personaDiff(agent.id).then(
      (d) => current && setPersonaText(d.current),
      () => current && setPersonaText(null),
    );
    return () => {
      current = false;
    };
  }, [agent.id, agent.personaHash]);

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await api.editAgent(agent.id, { nickname: nickname.trim(), ...(provider !== agent.provider ? { provider } : {}), model, extraInstructions: extra });
      setSaved(true);
    } catch (err) {
      setError(errText(err, 'Could not save'));
    }
  };

  const fire = async (): Promise<void> => {
    if (!window.confirm(`Fire ${agent.nickname}? Their past work stays in the history.`)) return;
    setError(null);
    try {
      await api.fire(agent.id);
      selectAgent(null);
    } catch (err) {
      setError(errText(err, 'Could not fire this agent'));
    }
  };

  const viewChanges = async (): Promise<void> => {
    setPersonaError(null);
    try {
      setPatch((await api.personaDiff(agent.id)).patch);
    } catch (err) {
      setPersonaError(errText(err, 'Could not load the changes'));
    }
  };

  const accept = async (): Promise<void> => {
    setPersonaError(null);
    try {
      await api.acceptPersona(agent.id);
      setPatch(null);
    } catch (err) {
      setPersonaError(errText(err, 'Could not accept the update'));
    }
  };

  const field = 'mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1';
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1">
        <p>Persona: <span data-testid="profile-persona-slug" className="font-mono text-xs text-ink">{agent.rosterSlug}</span></p>
        {personaText !== null && (
          <details>
            <summary className="cursor-pointer text-xs text-muted">Hired persona (read-only)</summary>
            <pre data-testid="profile-persona-text" className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-night-2 p-2 text-xs">{personaText}</pre>
          </details>
        )}
      </div>
      {agent.personaUpdateAvailable && (
        <div className="space-y-2 rounded-xl border border-accent p-2 backdrop-blur-md">
          <p>Update available for this persona.</p>
          {patch === null ? (
            <button data-testid="persona-view" className="rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1" onClick={() => void viewChanges()}>View changes</button>
          ) : (
            <>
              <pre data-testid="persona-patch" className="max-h-64 overflow-auto rounded-lg bg-night-2 p-2 text-xs">{patch}</pre>
              <button data-testid="persona-accept" className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1" onClick={() => void accept()}>Accept</button>
            </>
          )}
          {personaError && <p role="alert" className="text-danger">{personaError}</p>}
        </div>
      )}
      <form onSubmit={save} className="space-y-3">
        <label className="block">Nickname
          <input data-testid="profile-nickname" required value={nickname} onChange={(e) => setNickname(e.target.value)} className={field} />
        </label>
        <ProviderModelFields prefix="profile" provider={provider} model={model} statuses={statuses} keep={agent.provider}
          className={field} onChange={(p, m) => { setProvider(p); setModel(m); }} />
        <label className="block">Extra instructions
          <textarea data-testid="profile-extra" rows={4} value={extra} onChange={(e) => setExtra(e.target.value)} className={field} />
        </label>
        {error && <p role="alert" className="text-danger">{error}</p>}
        {saved && <p data-testid="profile-saved" className="text-money">Saved</p>}
        <div className="flex gap-2">
          <button data-testid="profile-save" type="submit" className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium">Save</button>
          {!isCeo(agent) && <button data-testid="profile-fire" type="button" className="rounded-full border border-danger bg-surface text-danger outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2" onClick={() => void fire()}>Fire</button>}
        </div>
      </form>
    </div>
  );
}
