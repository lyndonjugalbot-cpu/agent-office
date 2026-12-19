import type { Approvals } from './approvals/approvals.js';
import type { Store } from './store/types.js';
import type { TaskScheduler } from './tasks/scheduler.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Graceful shutdown (spec §12, R38): stop every running agent (they end `interrupted`), sweep any approvals still
 * pending, wait up to `graceMs` for the runs to end, close the server (also bounded by `graceMs`) and the store, then
 * release the single-instance lock. Every step runs even if an earlier one throws.
 */
export async function shutdown(
  d: {
    scheduler: Pick<TaskScheduler, 'stopAll' | 'activeCount'>;
    approvals: Pick<Approvals, 'cancelAllPending'>;
    store: Pick<Store, 'close'>;
  },
  closeServer: () => Promise<unknown>,
  o: { graceMs?: number; pollMs?: number; release?: () => void; log?: (err: unknown) => void } = {},
): Promise<void> {
  const graceMs = o.graceMs ?? 3000;
  const pollMs = o.pollMs ?? 50;
  const log = o.log ?? ((err: unknown) => console.error('Shutdown step failed:', err));
  const step = async (fn: () => unknown): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      log(err);
    }
  };
  await step(() => d.scheduler.stopAll());
  await step(() => d.approvals.cancelAllPending());
  await step(async () => {
    const deadline = Date.now() + graceMs;
    while (d.scheduler.activeCount() > 0 && Date.now() < deadline) await sleep(pollMs);
  });
  await step(() => Promise.race([closeServer(), sleep(graceMs)]));
  await step(() => d.store.close());
  await step(() => o.release?.());
}
