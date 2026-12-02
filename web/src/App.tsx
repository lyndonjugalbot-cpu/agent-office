import { useEffect } from 'react';
import { api } from './api';
import { AgentPanel } from './panels/AgentPanel';
import { ApprovalsList } from './panels/ApprovalsList';
import { ReconnectingBanner } from './panels/ReconnectingBanner';
import { HiringScreen } from './panels/HiringScreen';
import { SettingsPanel } from './panels/SettingsPanel';
import { ProjectsScreen } from './panels/ProjectsScreen';
import { SetupScreen } from './panels/SetupScreen';
import { TeamList } from './panels/TeamList';
import { TopBar } from './panels/TopBar';
import { createOfficeSync } from './state/office-sync';
import { useOffice } from './state/store';
import { connectLive } from './ws';

const sync = createOfficeSync({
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
  const screen = useOffice((s) => s.screen);

  useEffect(() => {
    const stop = connectLive({
        onEvent: sync.onEvent,
        onOpen: () => {
          useOffice.getState().setConnected(true);
          sync.onOpen();
        },
        onClose: () => {
          const s = useOffice.getState();
          sync.onClose();
          s.setConnected(false);
          if (!s.snapshot) s.setLoadFailed(true);
        },
      });
    return () => {
      stop();
      sync.dispose();
    };
  }, []);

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
        <div className="flex h-full flex-col">
          <TopBar />
          <div className="flex min-h-0 flex-1">
            <TeamList />
            {screen === 'hiring' ? (
              <HiringScreen />
            ) : screen === 'projects' ? (
              <ProjectsScreen />
            ) : screen === 'settings' ? (
              <SettingsPanel />
            ) : screen === 'approvals' ? (
              <ApprovalsList />
            ) : (
              // Task 17 adds the 3D office here.
              <>
                <main className="flex-1" />
                <AgentPanel />
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
