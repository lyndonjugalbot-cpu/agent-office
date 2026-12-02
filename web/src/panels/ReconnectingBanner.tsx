import { useOffice } from '../state/store';

/** Shown while the live connection is down (after the first state has loaded). */
export function ReconnectingBanner() {
  const down = useOffice((s) => s.snapshot !== null && !s.connected);
  if (!down) return null;
  return (
    <div
      data-testid="reconnecting-banner"
      role="status"
      className="fixed inset-x-0 top-0 z-50 bg-amber-500 px-4 py-1 text-center text-sm font-medium text-black"
    >
      Reconnecting…
    </div>
  );
}
