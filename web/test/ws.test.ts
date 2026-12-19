import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backoffMs, connectLive } from '../src/ws';

class FakeSocket {
  static all: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  closed = false;
  constructor(readonly url: string) { FakeSocket.all.push(this); }
  close(): void { this.closed = true; this.onclose?.(); }
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'localhost:7421' });
  vi.stubGlobal('window', {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('backoffMs', () => {
  it('doubles from 1s and caps at 10s', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000, 10_000]);
  });
});

describe('connectLive', () => {
  const handlers = () => ({ onEvent: vi.fn(), onOpen: vi.fn(), onClose: vi.fn() });

  it('reconnects with growing delays, and resets the delay after a successful open', () => {
    const h = handlers();
    connectLive(h);
    const failAndWait = (ms: number) => {
      FakeSocket.all.at(-1)!.onclose!();
      const before = FakeSocket.all.length;
      vi.advanceTimersByTime(ms - 1);
      expect(FakeSocket.all).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.all).toHaveLength(before + 1);
    };
    for (const ms of [1000, 2000, 4000, 8000, 10_000, 10_000]) failAndWait(ms);
    expect(h.onClose).toHaveBeenCalledTimes(6);
    FakeSocket.all.at(-1)!.onopen!();
    expect(h.onOpen).toHaveBeenCalledOnce();
    failAndWait(1000);
  });

  it('passes parsed events on and ignores malformed frames', () => {
    const h = handlers();
    connectLive(h);
    const s = FakeSocket.all[0]!;
    s.onmessage!({ data: JSON.stringify({ type: 'roster.updated' }) });
    s.onmessage!({ data: 'not json' });
    expect(h.onEvent).toHaveBeenCalledOnce();
  });

  it('stops for good when cleaned up: no reconnect, no test hook left behind', () => {
    const h = handlers();
    const stop = connectLive(h);
    const hooks = window as unknown as { __agentOfficeDropLive?: () => void };
    expect(hooks.__agentOfficeDropLive).toBeTypeOf('function');
    FakeSocket.all[0]!.onclose!();
    stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(hooks.__agentOfficeDropLive).toBeUndefined();
  });

  it('drops the connection through the test hook and reconnects', () => {
    const h = handlers();
    connectLive(h);
    (window as unknown as { __agentOfficeDropLive: () => void }).__agentOfficeDropLive();
    expect(h.onClose).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);
  });
});
