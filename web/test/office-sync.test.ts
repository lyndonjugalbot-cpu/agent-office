import type { StateSnapshot } from '@agent-office/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOfficeSync } from '../src/state/office-sync';

const snap = {} as StateSnapshot;

function setup() {
  const fetchState = vi.fn<() => Promise<StateSnapshot>>();
  const setSnapshot = vi.fn();
  const onError = vi.fn();
  const sync = createOfficeSync({ fetchState, setSnapshot, applyEvent: vi.fn(), taskStatus: () => undefined, onError });
  return { fetchState, setSnapshot, onError, sync };
}

afterEach(() => vi.useRealTimers());

describe('createOfficeSync', () => {
  it('retries a failed load with backoff until it succeeds', async () => {
    vi.useFakeTimers();
    const { fetchState, setSnapshot, onError, sync } = setup();
    fetchState.mockRejectedValueOnce(new Error('x')).mockRejectedValueOnce(new Error('x')).mockResolvedValue(snap);
    sync.onOpen();
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchState).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchState).toHaveBeenCalledTimes(3);
    expect(setSnapshot).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchState).toHaveBeenCalledTimes(3);
  });

  it('does not retry after the socket closes, nor re-arm a failure that lands after it', async () => {
    vi.useFakeTimers();
    const { fetchState, sync } = setup();
    fetchState.mockRejectedValue(new Error('x'));
    sync.onOpen();
    await vi.advanceTimersByTimeAsync(0);
    sync.onClose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchState).toHaveBeenCalledTimes(1);
    sync.onOpen();
    sync.onClose(); // failure lands after the close
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchState).toHaveBeenCalledTimes(2);
  });

  it('refetch loads the state on demand, and only the newest of overlapping loads is used', async () => {
    const { fetchState, setSnapshot, sync } = setup();
    let first!: (s: StateSnapshot) => void;
    const older = { tag: 'older' } as unknown as StateSnapshot;
    const newer = { tag: 'newer' } as unknown as StateSnapshot;
    fetchState.mockReturnValueOnce(new Promise((r) => (first = r))).mockResolvedValueOnce(newer);
    sync.refetch();
    sync.refetch();
    await Promise.resolve();
    first(older);
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchState).toHaveBeenCalledTimes(2);
    expect(setSnapshot).toHaveBeenCalledTimes(1);
    expect(setSnapshot).toHaveBeenCalledWith(newer);
  });

  it('dispose cancels a pending retry', async () => {
    vi.useFakeTimers();
    const { fetchState, sync } = setup();
    fetchState.mockRejectedValue(new Error('x'));
    sync.onOpen();
    await vi.advanceTimersByTimeAsync(0);
    sync.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchState).toHaveBeenCalledTimes(1);
  });
});
