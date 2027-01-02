/** What the app does while its window is closed (automations spec §8). Pure rules: `main.ts` asks, Electron acts. */
import type { Automation, BackgroundPatch, Job, JobStatus, Task } from '@agent-office/shared';

/** Windows starts the app with this at login. */
export const BACKGROUND_ARG = '--background';

/** Closing the window only hides it while the app keeps running for its automations. */
export function closeAction(o: { keepRunning: boolean; quitting: boolean }): 'hide' | 'close' {
  return o.keepRunning && !o.quitting ? 'hide' : 'close';
}

/** Whether the app ends when its last window has closed. A Mac app normally stays, but not when the owner said it shouldn't. */
export function quitsWithLastWindow(o: { platform: NodeJS.Platform; keepRunning: boolean; quitting: boolean }): boolean {
  return !o.quitting && (o.platform !== 'darwin' || !o.keepRunning);
}

/** A page that crashes again this soon after a reload is left alone until the owner opens the window. */
const RELOAD_GAP_MS = 60_000;

/** What to do when the window's page has crashed. A hidden one is reloaded when the window is next opened. */
export function crashAction(o: { visible: boolean; lastReloadAt: number | null; now: number }): 'reload' | 'wait' {
  return o.visible && (o.lastReloadAt === null || o.now - o.lastReloadAt > RELOAD_GAP_MS) ? 'reload' : 'wait';
}

/** Started by the computer at login, the app opens no window. */
export function startsHidden(o: { platform: NodeJS.Platform; argv: string[]; wasOpenedAtLogin: boolean }): boolean {
  return o.platform === 'darwin' ? o.wasOpenedAtLogin : o.argv.includes(BACKGROUND_ARG);
}

/** A job waits for the owner: a question, a plan, an unreadable plan, a hold or a stopped step (CEO spec §9.5). */
const OWNER_JOB: ReadonlySet<JobStatus> = new Set(['question', 'proposed', 'plan_failed', 'held', 'stopped']);

/**
 * Something waits for the owner: the tray icon shows a dot. A scheduled pipeline's job shows through its automation's
 * problem instead, which clears when a later run does well.
 */
export function needsAttention(o: {
  pendingApprovals: number; automations: Pick<Automation, 'problem' | 'newReviews'>[]; jobs: (Pick<Job, 'status'> & { automationRunId?: number | null })[];
}): boolean {
  return o.pendingApprovals > 0 || o.automations.some((a) => a.problem !== null || a.newReviews > 0)
    || o.jobs.some((j) => j.automationRunId == null && OWNER_JOB.has(j.status));
}

/**
 * Whether the computer must stay awake: while an automation's run works, and while it waits for an answer that times
 * out by itself; and while a CEO job's task works (CEO spec §6.6). A task that could wait for hours (queued, for the
 * plan, for an owner who took it over, or for the owner's check) never keeps it awake.
 */
export function shouldStayAwake(
  tasks: Pick<Task, 'id' | 'status' | 'automationRunId' | 'jobId'>[],
  isUnattended: (taskId: number) => boolean,
): boolean {
  return tasks.some((t) =>
    (t.automationRunId != null && (t.status === 'working' || (t.status === 'waiting_for_you' && isUnattended(t.id))))
    || (t.jobId != null && t.status === 'working'));
}

/** What to ask the system for. Windows compares the arguments too, so reading it back needs the same ones. */
export function loginOptions(platform: NodeJS.Platform, openAtLogin: boolean): { openAtLogin: boolean; args?: string[] } {
  return { openAtLogin, ...(platform === 'win32' ? { args: [BACKGROUND_ARG] } : {}) };
}

/** Whether the app really starts at login. On Windows the owner can switch it off under Startup apps, which only the second flag shows. */
export function loginOn(platform: NodeJS.Platform, login: { openAtLogin: boolean; executableWillLaunchAtLogin: boolean }): boolean {
  return login.openAtLogin && (platform !== 'win32' || login.executableWillLaunchAtLogin);
}

/** What to tell the owner when starting at login was asked for and the system says it isn't on. */
export function loginProblem(o: { platform: NodeJS.Platform; wanted: boolean; openAtLogin: boolean; status?: string }): string | null {
  if (!o.wanted) return null;
  const mac = o.platform === 'darwin';
  const refused = mac && (o.status === 'requires-approval' || o.status === 'not-found');
  if (o.openAtLogin && !refused) return null;
  return mac
    ? "Your Mac didn't accept this. Open System Settings → General → Login Items and add Agent Office there."
    : "Windows didn't accept this. Check Startup apps in Windows Settings.";
}

/** A change the page asked for, or null for anything but the known on/off settings. */
export function parseBackgroundPatch(x: unknown): BackgroundPatch | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const known = Object.entries(x).every(([key, value]) => (key === 'keepRunning' || key === 'openAtLogin') && typeof value === 'boolean');
  return known ? (x as BackgroundPatch) : null;
}
