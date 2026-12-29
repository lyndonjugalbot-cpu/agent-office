/** What the app does while its window is closed (automations spec §8). Pure rules: `main.ts` asks, Electron acts. */
import type { Automation, Task } from '@agent-office/shared';

/** Windows starts the app with this at login. */
export const BACKGROUND_ARG = '--background';

/** Closing the window only hides it while the app keeps running for its automations. */
export function closeAction(o: { keepRunning: boolean; quitting: boolean }): 'hide' | 'close' {
  return o.keepRunning && !o.quitting ? 'hide' : 'close';
}

/** Started by the computer at login, the app opens no window. */
export function startsHidden(o: { platform: NodeJS.Platform; argv: string[]; wasOpenedAtLogin: boolean }): boolean {
  return o.platform === 'darwin' ? o.wasOpenedAtLogin : o.argv.includes(BACKGROUND_ARG);
}

/** Something waits for the owner: the tray icon shows a dot. */
export function needsAttention(o: { pendingApprovals: number; automations: Pick<Automation, 'problem'>[] }): boolean {
  return o.pendingApprovals > 0 || o.automations.some((a) => a.problem !== null);
}

/**
 * Whether an automation's run needs the computer awake: while it works, and while it waits for an answer that times
 * out by itself. A run that could wait for hours (queued, for the plan, or for an owner who took it over) never does.
 */
export function shouldStayAwake(
  tasks: Pick<Task, 'id' | 'status' | 'automationRunId'>[],
  isUnattended: (taskId: number) => boolean,
): boolean {
  return tasks.some((t) => t.automationRunId != null && (t.status === 'working' || (t.status === 'waiting_for_you' && isUnattended(t.id))));
}
