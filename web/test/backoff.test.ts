import { describe, expect, it, vi } from 'vitest';
import { createBackoff } from '../src/state/backoff';

describe('createBackoff', () => {
  it('retries after 1s, 2s, 4s ... capped at 10s', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const b = createBackoff(run);
    const delays = [1000, 2000, 4000, 8000, 10000, 10000];
    for (const d of delays) {
      b.failed();
      vi.advanceTimersByTime(d - 1);
      const before = run.mock.calls.length;
      vi.advanceTimersByTime(1);
      expect(run.mock.calls.length).toBe(before + 1);
    }
    vi.useRealTimers();
  });
  it('reset restarts the schedule and cancels a pending retry', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const b = createBackoff(run);
    b.failed(); vi.advanceTimersByTime(1000); b.failed(); vi.advanceTimersByTime(2000);
    b.failed(); b.reset(); vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    b.failed(); vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });
  it('cancel stops a pending retry', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const b = createBackoff(run);
    b.failed(); b.cancel(); vi.advanceTimersByTime(60_000);
    expect(run).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
