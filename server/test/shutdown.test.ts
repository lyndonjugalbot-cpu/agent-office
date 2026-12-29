import { describe, expect, it } from 'vitest';
import { shutdown } from '../src/shutdown.js';

function fakeDeps(o: { drainAfter?: number } = {}) {
  const calls: string[] = [];
  let active = 1;
  let polls = 0;
  return {
    calls,
    deps: {
      scheduler: {
        stopAll: () => calls.push('stopAll'),
        activeCount: () => {
          polls++;
          if (o.drainAfter !== undefined && polls > o.drainAfter) active = 0;
          return active;
        },
      },
      approvals: { cancelAllPending: () => calls.push('cancelAllPending') },
      jobs: { stop: () => calls.push('jobs.stop') },
      store: { close: () => calls.push('store.close') },
    },
  };
}

describe('shutdown', () => {
  it('stops jobs moving on and the runs first, then sweeps approvals, waits for runs to end, closes the server and the store, then releases the lock', async () => {
    const { calls, deps } = fakeDeps({ drainAfter: 2 });
    await shutdown(deps, async () => void calls.push('server.close'), { graceMs: 1000, pollMs: 1, release: () => calls.push('release') });
    expect(calls).toEqual(['jobs.stop', 'stopAll', 'cancelAllPending', 'server.close', 'store.close', 'release']);
  });

  it('does not hang when a run never ends or the server never closes', async () => {
    const { calls, deps } = fakeDeps();
    const t = Date.now();
    await shutdown(deps, () => new Promise(() => {}), { graceMs: 30, pollMs: 1, release: () => calls.push('release') });
    expect(Date.now() - t).toBeLessThan(1000);
    expect(calls).toEqual(['jobs.stop', 'stopAll', 'cancelAllPending', 'store.close', 'release']);
  });

  it('still closes the store and releases the lock when a step throws', async () => {
    const { calls, deps } = fakeDeps({ drainAfter: 0 });
    deps.approvals.cancelAllPending = () => {
      throw new Error('boom');
    };
    const errors: unknown[] = [];
    await shutdown(deps, async () => void calls.push('server.close'), { graceMs: 100, pollMs: 1, release: () => calls.push('release'), log: (e) => errors.push(e) });
    expect(calls).toEqual(['jobs.stop', 'stopAll', 'server.close', 'store.close', 'release']);
    expect(errors).toHaveLength(1);
  });
});
