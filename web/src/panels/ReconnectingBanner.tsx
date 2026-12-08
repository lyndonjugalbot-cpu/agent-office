import { useOffice } from '../state/store';

/** Shown while the live connection is down, once the first state has loaded or the first load has failed. */
export function ReconnectingBanner() {
  const down = useOffice((s) => !s.connected && (s.snapshot !== null || s.loadFailed));
  if (!down) return null;
  return (
    <div
      data-testid="reconnecting-banner"
      role="status"
      className="fixed inset-x-0 top-0 z-50 bg-warn px-4 py-1 text-center text-sm font-medium text-night"
    >
      Reconnecting…
    </div>
  );
}
