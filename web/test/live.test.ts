import type { Approval, StateSnapshot, Task } from '@agent-office/shared';
import { describe, expect, it, vi } from 'vitest';
import { createLiveSync } from '../src/state/live';
import { initialState, reduce, type OfficeState } from '../src/state/reduce';

const base: StateSnapshot = {
  team: [], departments: [], divisions: [], projects: [], tasks: [], approvals: [], automations: [], jobs: [], schedulesRun: true, offlineCommands: true,
  settings: { concurrency: 3, claude: { state: 'signed_in', email: null, plan: null, expiresAt: null, checkedAt: null, held: null }, providers: [], providerOrder: ['claude', 'chatgpt', 'gemini'], github: { state: 'unknown', login: null, code: null, url: null, error: null } }, todaySpendUsd: 0,
  roster: { available: true, error: null, updatedAt: null },
  planUsage: { windows: {}, limitedUntil: null, updatedAt: null },
};
const approval: Approval = {
  id: 1, taskId: 1, toolName: 'Bash', input: {}, summary: 's', rule: 1, status: 'pending', note: null,
  createdAt: '2026-01-01T00:00:00Z', resolvedAt: null,
};
const task = (status: Task['status']): Task => ({
  id: 1, projectId: 1, agentId: 1, instructions: 'x', status, costUsd: 0, sessionId: null,
  error: null, createdAt: '2026-01-01T00:00:00Z', startedAt: null, finishedAt: null, currentAction: null,
});

function harness() {
  let state: OfficeState = { ...initialState };
  const fetches: Array<{ resolve(s: StateSnapshot): void; reject(e: unknown): void }> = [];
  const onError = vi.fn();
  const sync = createLiveSync({
    fetchState: () => new Promise((resolve, reject) => fetches.push({ resolve, reject })),
    setSnapshot: (snapshot) => { state = { ...state, snapshot }; },
    applyEvent: (e) => { state = reduce(state, e); },
    taskStatus: (id) => state.snapshot?.tasks.find((t) => t.id === id)?.status,
    onError,
  });
  return { sync, fetches, onError, get state() { return state; } };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('createLiveSync', () => {
  it('keeps an approval that arrived while the refetch was in flight', async () => {
    const h = harness();
    h.sync.refetch();
    h.sync.onEvent({ type: 'approval.created', approval });
    h.fetches[0]!.resolve(base); // the snapshot was taken before the approval existed
    await flush();
    expect(h.state.snapshot!.approvals).toEqual([approval]);
  });

  it('ignores an older refetch that resolves after a newer one', async () => {
    const h = harness();
    h.sync.refetch();
    h.sync.refetch();
    h.fetches[1]!.resolve({ ...base, todaySpendUsd: 2 });
    await flush();
    h.fetches[0]!.resolve({ ...base, todaySpendUsd: 1 });
    await flush();
    expect(h.state.snapshot!.todaySpendUsd).toBe(2);
  });

  it('replays events buffered during an older refetch on the newer response', async () => {
    const h = harness();
    h.sync.refetch();
    h.sync.onEvent({ type: 'approval.created', approval });
    h.sync.refetch();
    h.fetches[0]!.resolve(base);
    await flush();
    expect(h.state.snapshot).toBeNull(); // stale response dropped
    h.fetches[1]!.resolve(base);
    await flush();
    expect(h.state.snapshot!.approvals).toEqual([approval]);
  });

  it('refetches when a task newly finishes, but not when it was already finished', async () => {
    const h = harness();
    h.sync.refetch();
    h.fetches[0]!.resolve({ ...base, tasks: [task('working')] });
    await flush();
    h.sync.onEvent({ type: 'task.updated', task: task('done') });
    expect(h.fetches).toHaveLength(2);
    h.fetches[1]!.resolve({ ...base, tasks: [task('done')] });
    await flush();
    h.sync.onEvent({ type: 'task.updated', task: task('done') });
    expect(h.fetches).toHaveLength(2);
  });

  it('refetches on roster.updated so the divisions arrive', async () => {
    const h = harness();
    h.sync.onEvent({ type: 'roster.updated', roster: { available: true, error: null, updatedAt: 'now' } });
    expect(h.fetches).toHaveLength(1);
    h.fetches[0]!.resolve({ ...base, divisions: [{ slug: 'design', label: 'Design', color: '#fff', order: 0 }] });
    await flush();
    expect(h.state.snapshot!.divisions).toHaveLength(1);
  });

  it('reports a failed refetch and stops buffering', async () => {
    const h = harness();
    h.sync.refetch();
    h.fetches[0]!.reject(new Error('down'));
    await flush();
    expect(h.onError).toHaveBeenCalledOnce();
  });
});
