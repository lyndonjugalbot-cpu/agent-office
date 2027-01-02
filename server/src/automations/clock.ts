import type { ServerEvent, TaskStatus } from '@agent-office/shared';
import type { EventBus } from '../events/bus.js';
import type { Reviews } from '../reviews/reviews.js';
import type { AutomationRunRow, Store } from '../store/types.js';
import type { TaskScheduler } from '../tasks/scheduler.js';
import type { Automations } from './automations.js';

/** How often it looks for work. Many short checks rather than one long timer, so it recovers by itself after sleep. */
export const CLOCK_MS = 30_000;
/** How often it looks for pull requests: every minute, with some slack, because a check is never exactly on time. */
export const PULLS_MS = 55_000;
/** A longer gap between two checks means the computer slept. */
export const SLEEP_GAP_MS = 90_000;
/** After a start or a wake nothing starts for this long, so the network can come back. */
export const WAKE_PAUSE_MS = 60_000;
/** A run that fails within this time of a start or a wake is tried once more: the network may not have been back. */
export const WAKE_FAILURE_MS = 5 * 60_000;

/** The endings a run may be resumed from by itself. */
const BROKEN: TaskStatus[] = ['interrupted', 'failed'];

/**
 * Has this process look up the computer's time zone again. It otherwise keeps the one it started with, so after a flight
 * "every day at 9:00" would go on meaning 9:00 at home. Writing TZ, even to what it was, is what makes Node look again.
 */
function rereadTimeZone(): void {
  const { TZ } = process.env;
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
}

/** Starts automations when they are due or something arrives for them, and resumes runs that a restart or sleep broke (automations spec §5.2, §6.2). */
export class AutomationClock {
  private readonly now: () => number;
  private readonly tickMs: number;
  private readonly pauseMs: number;
  private readonly pullsMs: number;
  private pullsAt = -Infinity;
  private interval: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;
  private lastTick = 0;
  /** The last start or wake. */
  private wokeAt = 0;
  private pauseUntil = 0;
  private recovered = false;
  /** Failed run tasks to resume, and when. */
  private readonly resumeAt = new Map<number, number>();

  constructor(
    private readonly d: {
      automations: Automations;
      store: Store;
      scheduler: Pick<TaskScheduler, 'resume'>;
      events: EventBus;
      now?: () => Date;
      tickMs?: number;
      pauseMs?: number;
      /** Looks for pull requests (GitHub trigger spec §6). */
      reviews?: Pick<Reviews, 'check'>;
      pullsMs?: number;
    },
  ) {
    const now = d.now ?? (() => new Date());
    this.now = () => now().getTime();
    this.tickMs = d.tickMs ?? CLOCK_MS;
    this.pauseMs = d.pauseMs ?? WAKE_PAUSE_MS;
    this.pullsMs = d.pullsMs ?? PULLS_MS;
  }

  start(): void {
    if (this.interval) return;
    this.woke();
    this.unsubscribe = this.d.events.subscribe((e) => this.onEvent(e));
    this.interval = setInterval(() => this.tick(), this.tickMs);
    this.interval.unref(); // the clock alone never keeps the process alive
  }

  stop(): void {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** One check. Runs in a timer, so it never throws. */
  tick(): void {
    try {
      rereadTimeZone();
      this.noticeSleep();
      if (this.now() < this.pauseUntil) return;
      // Broken runs go first: a run that is due meanwhile is then skipped behind them, not started beside them.
      if (!this.recovered) {
        this.recovered = true;
        this.recover();
      }
      for (const [taskId, at] of this.resumeAt) {
        if (at > this.now()) continue;
        this.resumeAt.delete(taskId);
        this.resume(taskId);
      }
      const now = new Date(this.now()).toISOString();
      for (const a of this.d.store.automations.list()) {
        if (a.enabled && a.nextRunAt !== null && a.nextRunAt <= now) this.d.automations.fireDue(a.id);
      }
      // Last, and not waited for: a folder can be slow to list (file triggers spec §6).
      for (const a of this.d.store.automations.list()) {
        if (a.enabled && a.filesPath !== null) void this.d.automations.checkFiles(a.id);
      }
      if (this.d.reviews && Math.abs(this.now() - this.pullsAt) >= this.pullsMs) {
        this.pullsAt = this.now();
        for (const a of this.d.store.automations.list()) {
          if (a.enabled && a.pullsSince !== null) void this.d.reviews.check(a.id);
        }
      }
    } catch (e) {
      console.error('AutomationClock: a check failed:', e);
    }
  }

  private woke(): void {
    this.lastTick = this.wokeAt = this.now();
    this.pauseUntil = this.wokeAt + this.pauseMs;
  }

  private noticeSleep(): void {
    // Also when the computer's clock was set back: a pause that ends at a time now hours away would stop everything.
    if (Math.abs(this.now() - this.lastTick) > SLEEP_GAP_MS) this.woke();
    this.lastTick = this.now();
  }

  /** The first check after the app started: finishes what the last session left. */
  private recover(): void {
    const { store, automations } = this.d;
    for (const a of store.automations.list()) {
      const last = store.automationRuns.latest(a.id);
      // The app stopped between recording the run and creating its task.
      if (last && last.skipReason === null && store.tasks.list({ automationRunId: last.id }).length === 0) {
        if (this.wanted(last)) automations.startTask(last);
        continue;
      }
      const task = store.automationRuns.latestTask(a.id);
      if (task?.status === 'interrupted') this.resume(task.id);
    }
  }

  private onEvent(e: ServerEvent): void {
    if (e.type !== 'task.updated' || e.task.status !== 'failed' || e.task.automationRunId == null) return;
    this.noticeSleep(); // the failure may be the first thing that happens after a wake
    if (this.now() - this.wokeAt > WAKE_FAILURE_MS || this.resumeAt.has(e.task.id) || !this.resumable(e.task.id)) return;
    this.resumeAt.set(e.task.id, this.now() + this.pauseMs);
  }

  /** Whether the run should still go on by itself: its automation is on, or the owner started it by hand. */
  private wanted(run: AutomationRunRow): boolean {
    const a = this.d.store.automations.get(run.automationId);
    return a !== undefined && a.deletedAt === null && (a.enabled || run.trigger === 'manual');
  }

  /** The run to resume a broken task for, or null: only an automation's newest task, only once, and never the owner's. */
  private resumable(taskId: number): AutomationRunRow | null {
    const { store } = this.d;
    const task = store.tasks.get(taskId);
    const run = task?.automationRunId == null ? undefined : store.automationRuns.get(task.automationRunId);
    if (!task || !run || run.resumed || !run.unattended || !BROKEN.includes(task.status) || !this.wanted(run)) return null;
    return store.automationRuns.latestTask(run.automationId)?.id === taskId ? run : null;
  }

  private resume(taskId: number): void {
    try {
      const run = this.resumable(taskId);
      if (!run) return;
      // Before resuming, so that a crash can't resume it a second time.
      this.d.store.automationRuns.update(run.id, { resumed: true });
      this.d.scheduler.resume(taskId);
    } catch (e) {
      console.error('AutomationClock: resuming a run failed:', e);
    }
  }
}
