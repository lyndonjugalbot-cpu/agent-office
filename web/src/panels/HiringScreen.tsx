import { DEFAULT_MODELS, LOBBY_DIVISION, LOBBY_MAX_AGENTS, type Provider, type RosterAgent, type RosterCard } from '@agent-office/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useOffice } from '../state/store';
import { ProviderModelFields } from './ProviderModelFields';
import { RosterCardView } from './RosterCardView';

const SEARCH_DEBOUNCE_MS = 200;
const errText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

export function HiringScreen() {
  const snapshot = useOffice((s) => s.snapshot)!;
  const setScreen = useOffice((s) => s.setScreen);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [cards, setCards] = useState<RosterCard[]>([]);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<RosterAgent | null>(null);
  const [nickname, setNickname] = useState('');
  const [department, setDepartment] = useState('');
  const [worksInLobby, setWorksInLobby] = useState(false);
  const [provider, setProvider] = useState<Provider>('claude');
  const [model, setModel] = useState<string>(DEFAULT_MODELS.claude);
  const [extra, setExtra] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const pickSeq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let current = true;
    api.roster(debounced || undefined).then(
      (list) => {
        if (!current) return;
        setCards(list);
        setRosterError(null);
      },
      (e: unknown) => current && setRosterError(errText(e, 'Could not load the roster')),
    );
    return () => {
      current = false;
    };
  }, [debounced, reload, snapshot.roster.updatedAt]);

  const retry = async (): Promise<void> => {
    setRetrying(true);
    try {
      await api.updateRoster();
      setReload((n) => n + 1);
    } catch (e) {
      setRosterError(errText(e, 'Could not update the roster'));
    } finally {
      setRetrying(false);
    }
  };

  const pick = async (card: RosterCard): Promise<void> => {
    setError(null);
    const mine = ++pickSeq.current;
    try {
      const agent = await api.rosterAgent(card.slug);
      if (mine !== pickSeq.current) return; // a later click owns the form
      setPicked(agent);
      setNickname(agent.name);
      setDepartment('');
      setWorksInLobby(false);
      setProvider('claude');
      setModel(DEFAULT_MODELS.claude);
      setExtra('');
    } catch (e) {
      if (mine === pickSeq.current) setError(errText(e, 'Could not load that persona'));
    }
  };

  const hire = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const targetDepartment = worksInLobby && !lobbyFull ? LOBBY_DIVISION : department;
      await api.hire({
        slug: picked.slug,
        nickname: nickname.trim() || picked.name,
        ...(targetDepartment ? { department: targetDepartment } : {}),
        provider,
        model,
        extraInstructions: extra,
      });
      setScreen('office');
    } catch (err) {
      setError(errText(err, 'Could not hire'));
    } finally {
      setBusy(false);
    }
  };

  const unavailable = !snapshot.roster.available || rosterError !== null;
  const lobbyCount = snapshot.team.filter((a) => a.firedAt === null && a.division === LOBBY_DIVISION).length;
  const lobbyFull = lobbyCount >= LOBBY_MAX_AGENTS;
  const groups = snapshot.divisions
    .map((d) => ({ division: d, cards: cards.filter((c) => c.division === d.slug) }))
    .filter((g) => g.cards.length > 0);

  return (
    <div className="flex h-full min-h-0 flex-1">
      <section className="flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold">Hire someone</h1>
          <input
            data-testid="roster-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the roster"
            className="rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-3 py-1 text-sm"
          />
          <button className="ml-auto text-sm text-muted hover:text-ink" onClick={() => setScreen('office')}>Close</button>
        </div>
        {unavailable && (
          <div role="alert" data-testid="roster-error" className="flex items-center gap-3 rounded-xl border border-danger/40 bg-night-2 p-3 backdrop-blur-md text-sm text-danger">
            <span>{rosterError ?? snapshot.roster.error ?? 'The roster is unavailable.'}</span>
            <button data-testid="roster-retry" disabled={retrying} className="rounded-full border border-danger bg-surface text-danger outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 disabled:opacity-50" onClick={() => void retry()}>Retry</button>
          </div>
        )}
        {groups.map(({ division, cards: list }) => (
          <div key={division.slug} className="space-y-2">
            <h2 className="text-sm font-semibold" style={{ color: division.color }}>{division.label}</h2>
            <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
              {list.map((c) => (
                <RosterCardView key={c.slug} card={c} selected={picked?.slug === c.slug} onSelect={() => void pick(c)} />
              ))}
            </div>
          </div>
        ))}
      </section>
      {picked && (
        <form onSubmit={hire} className="w-96 shrink-0 space-y-3 overflow-y-auto border-l border-line bg-night-2 p-4 text-sm backdrop-blur-md">
          <h2 className="text-lg font-semibold">{picked.emoji} {picked.name}</h2>
          <pre data-testid="persona-text" className="max-h-64 overflow-y-auto whitespace-pre-wrap text-xs text-ink">{picked.persona}</pre>
          <label className="block">Nickname
            <input data-testid="hire-nickname" value={nickname} onChange={(e) => setNickname(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1" />
          </label>
          <label className="flex items-center gap-2 select-none">
            <input
              data-testid="hire-lobby"
              type="checkbox"
              checked={worksInLobby && !lobbyFull}
              disabled={lobbyFull}
              onChange={(e) => setWorksInLobby(e.target.checked)}
              className="h-4 w-4 rounded border-line accent-accent disabled:opacity-50"
            />
            <span className={lobbyFull ? 'text-muted' : undefined}>
              Works in the lobby ({lobbyCount}/{LOBBY_MAX_AGENTS} seats{lobbyFull ? ' · full' : ''})
            </span>
          </label>
          <label className="block">Department
            <select data-testid="hire-department" value={department} disabled={worksInLobby && !lobbyFull} onChange={(e) => setDepartment(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1 disabled:opacity-50">
              <option value="">Default ({snapshot.divisions.find((d) => d.slug === picked.division)?.label ?? picked.division})</option>
              {snapshot.departments.map((d) => (
                <option key={d.division} value={d.division}>{d.label}</option>
              ))}
            </select>
          </label>
          <ProviderModelFields prefix="hire" provider={provider} model={model} statuses={snapshot.settings.providers}
            className="mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1"
            onChange={(p, m) => { setProvider(p); setModel(m); }} />
          <label className="block">Extra instructions
            <textarea data-testid="hire-extra" value={extra} onChange={(e) => setExtra(e.target.value)} rows={3}
              className="mt-1 w-full rounded-lg border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent [color-scheme:dark] [&>option]:bg-night px-2 py-1" />
          </label>
          {error && <p role="alert" className="text-danger">{error}</p>}
          <button data-testid="hire-submit" type="submit" disabled={busy} className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-4 py-2 font-medium disabled:opacity-50">
            Hire
          </button>
        </form>
      )}
      {!picked && error && <p role="alert" className="p-4 text-sm text-danger">{error}</p>}
    </div>
  );
}
