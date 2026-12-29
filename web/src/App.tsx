import { useEffect } from 'react';
import { AgentPanel } from './panels/AgentPanel';
import { ApprovalsList } from './panels/ApprovalsList';
import { AutomationsScreen } from './panels/automations/AutomationsScreen';
import { DepartmentsScreen } from './panels/DepartmentsScreen';
import { OnboardingGate } from './panels/OnboardingGate';
import { onboardingState } from './panels/providers';
import { ReconnectingBanner } from './panels/ReconnectingBanner';
import { HiringScreen } from './panels/HiringScreen';
import { SettingsPanel } from './panels/SettingsPanel';
import { ProjectsScreen } from './panels/ProjectsScreen';
import { TeamList } from './panels/TeamList';
import { TopBar } from './panels/TopBar';
import { OfficeView } from './office/OfficeMap';
import { useOffice } from './state/store';
import { officeSync as sync } from './state/sync';
import { connectLive } from './ws';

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

  const gateMode = snapshot ? onboardingState(snapshot.settings.providers) : null;

  return (
    <>
      <ReconnectingBanner />
      {!snapshot ? (
        <p className="p-6 text-muted">
          {loadFailed ? "Can't reach Agent Office. Is the server running?" : 'Loading…'}
        </p>
      ) : gateMode !== 'ready' ? (
        <OnboardingGate mode={gateMode!} providers={snapshot.settings.providers} claude={snapshot.settings.claude} />
      ) : (
        <div className="flex h-full flex-col">
          <TopBar />
          <div className="flex min-h-0 flex-1">
            <TeamList />
            {/* The office stays mounted behind the panels; another screen covers it (and pauses its drawing). */}
            <main className="relative min-w-0 flex-1">
              <OfficeView />
              {screen === 'office' ? (
                <div className="pointer-events-none absolute inset-0 z-10 flex justify-end *:pointer-events-auto">
                  <AgentPanel />
                </div>
              ) : (
                <div className="absolute inset-0 z-10 flex bg-night">
                  {screen === 'hiring' ? (
                    <HiringScreen />
                  ) : screen === 'departments' ? (
                    <DepartmentsScreen />
                  ) : screen === 'projects' ? (
                    <ProjectsScreen />
                  ) : screen === 'settings' ? (
                    <SettingsPanel />
                  ) : screen === 'automations' ? (
                    <AutomationsScreen />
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
