import { useEffect } from 'react';
import { api } from './api';
import { ReconnectingBanner } from './panels/ReconnectingBanner';
import { SetupScreen } from './panels/SetupScreen';
import { createLiveSync } from './state/live';
import { useOffice } from './state/store';
import { connectLive } from './ws';

const sync = createLiveSync({
  fetchState: api.state,
  setSnapshot: (s) => useOffice.getState().setSnapshot(s),
  applyEvent: (e) => useOffice.getState().applyEvent(e),
  taskStatus: (id) => useOffice.getState().snapshot?.tasks.find((t) => t.id === id)?.status,
  onError: (err) => {
    console.error('State refetch failed:', err);
    useOffice.getState().setLoadFailed(true);
  },
});

export function App() {
  const snapshot = useOffice((s) => s.snapshot);
  const loadFailed = useOffice((s) => s.loadFailed);

  useEffect(
    () =>
      connectLive({
        onEvent: sync.onEvent,
        onOpen: () => {
          useOffice.getState().setConnected(true);
          sync.refetch();
        },
        onClose: () => {
          const s = useOffice.getState();
          s.setConnected(false);
          if (!s.snapshot) s.setLoadFailed(true);
        },
      }),
    [],
  );

  return (
    <>
      <ReconnectingBanner />
      {!snapshot ? (
        <p className="p-6 text-slate-400">
          {loadFailed ? "Can't reach Agent Office. Is the server running?" : 'Loading…'}
        </p>
      ) : !snapshot.settings.apiKeySet ? (
        <SetupScreen />
      ) : (
        // Placeholder shell: Tasks 15-17 add the top bar, panels and the 3D office.
        <header className="p-4">
          <span data-testid="topbar-spend">${snapshot.todaySpendUsd.toFixed(2)}</span>
        </header>
      )}
    </>
  );
}
