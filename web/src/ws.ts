import type { ServerEvent } from '@agent-office/shared';

const MIN_DELAY_MS = 1000;
const MAX_DELAY_MS = 10_000;

/** Reconnect delay for the nth failed attempt (0-based): 1s, 2s, 4s, 8s, then 10s. */
export const backoffMs = (attempt: number): number => Math.min(MIN_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);

/**
 * Connects to /ws and keeps reconnecting with backoff. `onOpen` fires on every (re)open (the caller refetches
 * state then); `onClose` fires when an open socket drops. Returns a function that stops everything.
 */
export function connectLive(h: { onEvent(e: ServerEvent): void; onOpen(): void; onClose(): void }): () => void {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let stopped = false;

  const open = (): void => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    socket = ws;
    ws.onopen = () => {
      attempt = 0;
      h.onOpen();
    };
    ws.onmessage = (m) => {
      try {
        h.onEvent(JSON.parse(String(m.data)) as ServerEvent);
      } catch {
        // A malformed frame is ignored; the next state refetch repairs anything missed.
      }
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      if (stopped) return;
      h.onClose();
      timer = setTimeout(open, backoffMs(attempt++));
    };
  };

  if (import.meta.env.DEV) {
    // Test hook: lets the e2e tests drop the connection and watch it recover.
    (window as unknown as { __agentOfficeDropLive?: () => void }).__agentOfficeDropLive = () => socket?.close();
  }

  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  };
}
