import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AWAY_MESSAGE, type ServerEvent } from '@agent-office/shared';
import { APPROVAL_WAIT_MS, Approvals } from '../../src/approvals/approvals.js';
import { AbortError, ConflictError, NotFoundError } from '../../src/errors.js';
import { EventBus } from '../../src/events/bus.js';
import type { Classification, ToolCall } from '../../src/gate/types.js';
import { openStore } from '../../src/store/store.js';
import type { Store } from '../../src/store/types.js';

const call: ToolCall = { toolName: 'Bash', input: { command: 'npm i x' } };
const ask: Classification = { decision: 'ask', rule: 7, reason: 'installs', summary: 'Install x' };
const T = '2026-12-01T00:00:00.000Z';

let store: Store;
let events: ServerEvent[];
let pendingCalls: [number, number][];
let approvals: Approvals;
let ac: AbortController;
let sig: AbortSignal;
let throwNotify = false;

beforeEach(() => {
  store = openStore(':memory:');
  store.agents.insert({
    rosterSlug: 'eng', division: 'engineering', nickname: 'Ada', emoji: 'x', color: '#fff', model: 'sonnet',
    personaSnapshot: 'p', personaHash: 'h', extraInstructions: '', deskIndex: 0, hiredAt: T, firedAt: null,
  } as never);
  store.projects.insert({ name: 'P', folderPath: '/p', brief: '', createdAt: T });
  for (let i = 0; i < 2; i++) {
    store.tasks.insert({
      projectId: 1, agentId: 1, instructions: 'do', status: 'working', budgetUsd: 1, costUsd: 0, sessionId: null,
      error: null, createdAt: T, startedAt: null, finishedAt: null, nextPrompt: null,
    });
  }
  const bus = new EventBus();
  events = [];
  bus.subscribe((e) => events.push(e));
  pendingCalls = [];
  throwNotify = false;
  approvals = new Approvals({
    store, events: bus, now: () => new Date(T),
    onPendingChanged: (t, n) => { if (throwNotify) throw new Error('cb'); pendingCalls.push([t, n]); },
  });
  ac = new AbortController();
  sig = ac.signal;
});
afterEach(() => { vi.restoreAllMocks(); store.close(); });

describe('Approvals', () => {
  it('request → pending → approve resolves', async () => {
    const p = approvals.request(1, call, ask, sig);
    const [row] = approvals.pending();
    expect(row).toMatchObject({ taskId: 1, toolName: 'Bash', summary: 'Install x', rule: 7, status: 'pending', createdAt: T });
    expect(pendingCalls.at(-1)).toEqual([1, 1]);
    expect(events.at(-1)).toMatchObject({ type: 'approval.created' });
    approvals.resolve(row!.id, 'approve');
    await expect(p).resolves.toEqual({ approved: true, note: null });
    expect(pendingCalls.at(-1)).toEqual([1, 0]);
    expect(events.at(-1)).toMatchObject({ type: 'approval.resolved', approval: { status: 'approved', resolvedAt: T } });
  });

  it('resolve twice → ConflictError; unknown → NotFoundError', () => {
    void approvals.request(1, call, ask, sig);
    const id = approvals.pending()[0]!.id;
    approvals.resolve(id, 'approve');
    expect(() => approvals.resolve(id, 'deny')).toThrow(ConflictError);
    expect(() => approvals.resolve(99, 'deny')).toThrow(NotFoundError);
  });

  it('deny carries the note', async () => {
    const p = approvals.request(1, call, ask, sig);
    approvals.resolve(approvals.pending()[0]!.id, 'deny', 'use pnpm');
    await expect(p).resolves.toEqual({ approved: false, note: 'use pnpm' });
  });

  it('abort cancels and rejects', async () => {
    const p = approvals.request(1, call, ask, sig);
    const id = approvals.pending()[0]!.id;
    ac.abort();
    await expect(p).rejects.toThrow(AbortError);
    expect(store.approvals.get(id)!.status).toBe('cancelled');
    expect(pendingCalls.at(-1)).toEqual([1, 0]);
    expect(events.at(-1)).toMatchObject({ type: 'approval.resolved', approval: { status: 'cancelled' } });
  });

  it('an already-aborted signal cancels the row and rejects', async () => {
    ac.abort();
    await expect(approvals.request(1, call, ask, sig)).rejects.toThrow(AbortError);
    expect(store.approvals.list().map((a) => a.status)).toEqual(['cancelled']);
    expect(approvals.pending()).toHaveLength(0);
  });

  it('removes its abort listener once settled', async () => {
    let removed = 0;
    const real = sig.removeEventListener.bind(sig);
    sig.removeEventListener = ((...a: Parameters<typeof real>) => { removed++; return real(...a); }) as typeof real;
    const p = approvals.request(1, call, ask, sig);
    approvals.resolve(approvals.pending()[0]!.id, 'approve');
    await p;
    expect(removed).toBe(1);
  });

  it('cancelForTask only touches that task', async () => {
    const p1 = approvals.request(1, call, ask, sig);
    void approvals.request(2, call, ask, sig);
    approvals.cancelForTask(1);
    await expect(p1).rejects.toThrow(AbortError);
    expect(approvals.pending().map((a) => a.taskId)).toEqual([2]);
    expect(pendingCalls.at(-1)).toEqual([1, 0]);
  });

  it('cancelAllPending rejects every waiter', async () => {
    const p1 = approvals.request(1, call, ask, sig);
    const p2 = approvals.request(2, call, ask, sig);
    approvals.cancelAllPending();
    await expect(p1).rejects.toThrow(AbortError);
    await expect(p2).rejects.toThrow(AbortError);
    expect(approvals.pending()).toHaveLength(0);
  });

  it('cancelling rows with no live waiter (left over from a crash) still cancels them', () => {
    store.approvals.insert({ taskId: 1, toolName: 'Bash', input: {}, summary: 's', rule: 1, status: 'pending', note: null, createdAt: T, resolvedAt: null });
    approvals.cancelAllPending();
    expect(approvals.pending()).toHaveLength(0);
    expect(pendingCalls.at(-1)).toEqual([1, 0]);
  });

  it('resolving a row with no live waiter (stale) still resolves it', () => {
    const row = store.approvals.insert({ taskId: 1, toolName: 'Bash', input: {}, summary: 's', rule: 1, status: 'pending', note: null, createdAt: T, resolvedAt: null });
    expect(approvals.resolve(row.id, 'deny').status).toBe('denied');
  });

  it('abort still rejects the waiter when the store throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = approvals.request(1, call, ask, sig);
    vi.spyOn(store.approvals, 'resolve').mockImplementation(() => { throw new Error('db'); });
    expect(() => ac.abort()).not.toThrow();
    await expect(p).rejects.toThrow(AbortError);
  });

  it('a throwing onPendingChanged cannot strand a waiter or fail resolve', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    throwNotify = true;
    const p = approvals.request(1, call, ask, sig);
    expect(approvals.pending()).toHaveLength(1);
    expect(() => approvals.resolve(approvals.pending()[0]!.id, 'approve')).not.toThrow();
    await expect(p).resolves.toEqual({ approved: true, note: null });
    const p2 = approvals.request(1, call, ask, sig);
    approvals.cancelAllPending();
    await expect(p2).rejects.toThrow(AbortError);
  });
});

describe('Approvals group C minors', () => {
  it('M5: a listener that resolves synchronously on approval.created settles the request', async () => {
    const bus = new EventBus();
    const a: Approvals = new Approvals({ store, events: bus, now: () => new Date(T), onPendingChanged: () => {} });
    bus.subscribe((e) => { if (e.type === 'approval.created') a.resolve(e.approval.id, 'approve'); });
    const settled = await Promise.race([a.request(1, call, ask, sig), new Promise((r) => setTimeout(() => r('hung'), 50))]);
    expect(settled).toEqual({ approved: true, note: null });
  });

  it('M5: so does an onPendingChanged that denies synchronously', async () => {
    const bus = new EventBus();
    const a: Approvals = new Approvals({
      store, events: bus, now: () => new Date(T),
      onPendingChanged: (taskId, n) => { if (n > 0) a.resolve(store.approvals.list({ status: 'pending', taskId })[0]!.id, 'deny', 'no'); },
    });
    const settled = await Promise.race([a.request(1, call, ask, sig), new Promise((r) => setTimeout(() => r('hung'), 50))]);
    expect(settled).toEqual({ approved: false, note: 'no' });
  });
});

describe('M11: approval task events (spec §7)', () => {
  const approvalEvents = (taskId = 1) => store.events.list(taskId).filter((e) => e.kind === 'approval');
  const busTaskEvents = () => events.flatMap((e) => (e.type === 'task.event' ? [e.event] : []));

  it('created and approved each add a persisted approval event, also sent as task.event', async () => {
    const p = approvals.request(1, call, ask, sig);
    const id = approvals.pending()[0]!.id;
    approvals.resolve(id, 'approve');
    await p;
    const evs = approvalEvents();
    expect(evs.map((e) => [e.summary, e.detail])).toEqual([
      ['Asked to install x', { approvalId: id, status: 'pending' }],
      ['Approved', { approvalId: id, status: 'approved' }],
    ]);
    expect(busTaskEvents()).toEqual(evs);
    expect(evs.every((e) => e.at === T)).toBe(true);
  });

  it('denied with and without a note, and cancelled', async () => {
    const p1 = approvals.request(1, call, ask, sig);
    approvals.resolve(approvals.pending()[0]!.id, 'deny', 'not now');
    await p1;
    const p2 = approvals.request(1, call, ask, sig);
    approvals.resolve(approvals.pending()[0]!.id, 'deny');
    await p2;
    const p3 = approvals.request(2, call, ask, sig);
    approvals.cancelForTask(2);
    await expect(p3).rejects.toThrow(AbortError);
    expect(approvalEvents().map((e) => e.summary)).toEqual(['Asked to install x', 'Denied: not now', 'Asked to install x', 'Denied']);
    expect(approvalEvents(2).map((e) => [e.summary, (e.detail as { status: string }).status])).toEqual([
      ['Asked to install x', 'pending'], ['Cancelled', 'cancelled'],
    ]);
  });

  it('keeps Anthropic secrets out of approval events', async () => {
    const bus = new EventBus();
    const a = new Approvals({ store, events: bus, now: () => new Date(T), onPendingChanged: () => {}});
    const p = a.request(1, call, { ...ask, summary: 'Run a command: `curl -H "x-api-key: sk-ant-api03-secret" x`' }, sig);
    a.resolve(a.pending()[0]!.id, 'deny', 'do not send sk-ant-api03-secret');
    await p;
    const evs = approvalEvents();
    expect(JSON.stringify(evs)).not.toContain('sk-ant-api03-secret');
    expect(evs.map((e) => e.summary)).toEqual(['Asked to run a command: `curl -H "x-api-key: [redacted]" x`', 'Denied: do not send [redacted]']);
  });
});

describe('an unattended run', () => {
  let run: { asksClosed: boolean; closeAsks(): void };
  const approvalSummaries = (taskId: number) => store.events.list(taskId).filter((e) => e.kind === 'approval').map((e) => e.summary);

  beforeEach(() => {
    vi.useFakeTimers();
    run = { asksClosed: false, closeAsks: () => { run.asksClosed = true; } };
    const bus = new EventBus();
    bus.subscribe((e) => events.push(e));
    approvals = new Approvals({
      store, events: bus, now: () => new Date(T), onPendingChanged: (t, n) => pendingCalls.push([t, n]),
      unattended: (id) => (id === 1 ? run : null),
    });
  });
  afterEach(() => vi.useRealTimers());

  it('waits 15 minutes', () => expect(APPROVAL_WAIT_MS).toBe(900_000));

  it('is declined after 15 minutes', async () => {
    const p = approvals.request(1, call, ask, sig);
    vi.advanceTimersByTime(APPROVAL_WAIT_MS - 1);
    expect(approvals.pending()).toHaveLength(1);
    expect(run.asksClosed).toBe(false);
    vi.advanceTimersByTime(1);
    await expect(p).resolves.toEqual({ approved: false, note: AWAY_MESSAGE });
    expect(run.asksClosed).toBe(true);
    expect(approvals.pending()).toHaveLength(0);
    expect(pendingCalls.at(-1)).toEqual([1, 0]);
    expect(events.at(-1)).toMatchObject({ type: 'approval.resolved', approval: { status: 'denied', note: AWAY_MESSAGE } });
  });

  it('then declines at once, without ever being pending', async () => {
    run.asksClosed = true;
    await expect(approvals.request(1, call, ask, sig)).resolves.toEqual({ approved: false, note: AWAY_MESSAGE });
    expect(events.some((e) => e.type === 'approval.created')).toBe(false);
    expect(store.approvals.list({ taskId: 1 })).toMatchObject([{ status: 'denied', note: AWAY_MESSAGE, resolvedAt: T }]);
    expect(approvalSummaries(1)).toEqual(['Declined while you were away: Install x']);
    expect(pendingCalls).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a stopped run is cancelled, not declined, once its asks are closed', async () => {
    run.asksClosed = true;
    ac.abort();
    await expect(approvals.request(1, call, ask, sig)).rejects.toThrow(AbortError);
  });

  it('an answer in time stands, and the timer is gone', async () => {
    const p = approvals.request(1, call, ask, sig);
    vi.advanceTimersByTime(14 * 60_000);
    approvals.resolve(approvals.pending()[0]!.id, 'approve');
    await expect(p).resolves.toEqual({ approved: true, note: null });
    expect(vi.getTimerCount()).toBe(0);
    expect(run.asksClosed).toBe(false);
  });

  it.each<[string, () => void]>([
    ['abort', () => ac.abort()],
    ['cancelForTask', () => approvals.cancelForTask(1)],
    ['cancelAllPending', () => approvals.cancelAllPending()],
  ])('%s clears the timer', async (_name, cancel) => {
    const p = approvals.request(1, call, ask, sig);
    expect(vi.getTimerCount()).toBe(1);
    cancel();
    await expect(p).rejects.toThrow(AbortError);
    expect(vi.getTimerCount()).toBe(0);
    expect(run.asksClosed).toBe(false);
  });

  it('a store error in the timeout is logged, not thrown, and the step is still declined', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = approvals.request(1, call, ask, sig);
    vi.spyOn(store.approvals, 'resolve').mockImplementation(() => { throw new Error('db'); });
    expect(() => vi.advanceTimersByTime(APPROVAL_WAIT_MS)).not.toThrow();
    await expect(p).resolves.toEqual({ approved: false, note: AWAY_MESSAGE });
    expect(logged).toHaveBeenCalled();
  });

  it('two steps waiting together are both declined', async () => {
    const both = [approvals.request(1, call, ask, sig), approvals.request(1, call, ask, sig)];
    vi.advanceTimersByTime(APPROVAL_WAIT_MS);
    await expect(Promise.all(both)).resolves.toEqual([{ approved: false, note: AWAY_MESSAGE }, { approved: false, note: AWAY_MESSAGE }]);
  });

  it('an ordinary task waits without a limit', async () => {
    const p = approvals.request(2, call, ask, sig);
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(approvals.pending()).toHaveLength(1);
    approvals.resolve(approvals.pending()[0]!.id, 'approve');
    await expect(p).resolves.toEqual({ approved: true, note: null });
  });
});
