import type { ServerEvent, TaskStatus } from '@agent-office/shared';
import { useEffect } from 'react';
import { api } from './api';
import { ReconnectingBanner } from './panels/ReconnectingBanner';
import { SetupScreen } from './panels/SetupScreen';
import { useOffice } from './state/store';
import { connectLive } from './ws';

/** A task reaching one of these has final cost, so the day's spend is refetched (spec §11.4). */
const FINISHED: TaskStatus[] = ['done', 'failed', 'stopped', 'budget_reached', 'interrupted'];

const refetchState = (): void => {
  api.state().then(useOffice.getState().setSnapshot).catch((err: unknown) => console.error('State refetch failed:', err));
};

function onEvent(e: ServerEvent): void {
  const s = useOffice.getState();
  const prev = e.type === 'task.updated' ? s.snapshot?.tasks.find((t) => t.id === e.task.id) : undefined;
  s.applyEvent(e);
  if (e.type === 'task.updated' && FINISHED.includes(e.task.status) && prev?.status !== e.task.status) refetchState();
}

export function App() {
  const snapshot = useOffice((s) => s.snapshot);

  useEffect(
    () =>
      connectLive({
        onEvent,
        onOpen: () => {
          useOffice.getState().setConnected(true);
          refetchState();
        },
        onClose: () => useOffice.getState().setConnected(false),
      }),
    [],
  );

  return (
    <>
      <ReconnectingBanner />
      {!snapshot ? (
        <p className="p-6 text-slate-400">Loading…</p>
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
