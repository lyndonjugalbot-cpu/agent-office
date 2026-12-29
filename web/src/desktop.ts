import type { BackgroundBridge } from '@agent-office/shared';

/** The desktop app's background settings, or null in a browser. */
export function backgroundBridge(w: unknown = globalThis): BackgroundBridge | null {
  return (w as { agentOfficeDesktop?: { background?: BackgroundBridge } } | undefined)?.agentOfficeDesktop?.background ?? null;
}
