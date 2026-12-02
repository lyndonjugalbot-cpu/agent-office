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
import { OfficeView } from './office3d/OfficeCanvas';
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
            {/* The 3D office stays mounted behind the panels; another screen covers it (and pauses its drawing). */}
            <main className="relative min-w-0 flex-1">
              <OfficeView />
              {screen === 'office' ? (
                <div className="pointer-events-none absolute inset-0 z-10 flex justify-end *:pointer-events-auto">
                  <AgentPanel />
                </div>
              ) : (
                <div className="absolute inset-0 z-10 flex bg-[#0f1115]">
                  {screen === 'hiring' ? (
                    <HiringScreen />
                  ) : screen === 'projects' ? (
                    <ProjectsScreen />
                  ) : screen === 'settings' ? (
                    <SettingsPanel />
                  ) : (
                    <ApprovalsList />
                  )}
                </div>
              )}
            </main>
          </div>
        </div>
      )}
    </>
  );
}
