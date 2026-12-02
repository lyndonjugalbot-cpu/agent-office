import type { ServerEvent, StateSnapshot } from '@agent-office/shared';
import { createBackoff } from './backoff';
import { createLiveSync, type LiveSyncDeps } from './live';

export interface OfficeSyncDeps extends Omit<LiveSyncDeps, 'onError'> {
  onError(err: unknown): void;
}

/**
 * Live sync plus a retry for a failed /api/state load while the socket is open (nothing else would retry then).
 * Retries use backoff, restart on open and on success, and stop when the socket closes or the app unmounts.
 */
export function createOfficeSync(d: OfficeSyncDeps): {
  onEvent(e: ServerEvent): void;
  /** Reloads /api/state now (sequenced with every other load, so an older response never wins). */
  refetch(): void;
  onOpen(): void;
  onClose(): void;
  dispose(): void;
} {
  let open = false;
  const backoff = createBackoff(() => sync.refetch());
  const sync = createLiveSync({
    ...d,
    setSnapshot: (s: StateSnapshot) => {
      backoff.reset();
      d.setSnapshot(s);
    },
    onError: (err) => {
      d.onError(err);
      if (open) backoff.failed();
    },
  });
  return {
    onEvent: sync.onEvent,
    refetch: () => sync.refetch(),
    onOpen() {
      open = true;
      backoff.reset();
      sync.refetch();
    },
    onClose() {
      open = false;
      backoff.cancel();
    },
    dispose() {
      open = false;
      backoff.cancel();
    },
  };
}
