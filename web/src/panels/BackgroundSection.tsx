import type { BackgroundBridge, BackgroundPatch, BackgroundView } from '@agent-office/shared';
import { useEffect, useState } from 'react';
import { backgroundBridge } from '../desktop';

/** What the desktop app does while its window is closed. Not shown in a browser. */
export function BackgroundSection() {
  const bridge = backgroundBridge();
  return bridge && <Section bridge={bridge} />;
}

function Section({ bridge }: { bridge: BackgroundBridge }) {
  const [view, setView] = useState<BackgroundView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    bridge.get().then(setView, () => setError('Could not load the background settings'));
  }, [bridge]);

  const change = async (patch: BackgroundPatch): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      setView(await bridge.set(patch));
    } catch {
      setError('Could not save the background settings');
    } finally {
      setBusy(false);
    }
  };

  const row = (key: 'keepRunning' | 'openAtLogin', label: string, testId: string) => (
    <label className="flex items-center gap-2">
      <input type="checkbox" role="switch" data-testid={testId} className="size-4 accent-accent" disabled={busy || !view} checked={view?.[key] ?? false}
        onChange={(e) => void change({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <section data-testid="background-section" className="space-y-2 border-t border-line pt-4" aria-labelledby="background-heading">
      <h2 id="background-heading" className="text-base font-semibold">Background</h2>
      {row('keepRunning', 'Keep running when the window is closed', 'background-keep-running')}
      {row('openAtLogin', 'Start when you log in', 'background-open-at-login')}
      {view?.loginProblem && <p data-testid="background-login-problem" role="alert" className="text-danger">{view.loginProblem}</p>}
      <p className="text-muted">Automations run only while this computer is on and awake. Closing a laptop's lid usually puts it to sleep, even during a run.</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </section>
  );
}
