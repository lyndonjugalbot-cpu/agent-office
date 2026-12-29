import type { Approval, TaskEvent } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { eventLine, isSandboxed, mergeApprovals } from '../src/panels/activity';

const ev = (kind: TaskEvent['kind'], summary: string, detail?: unknown): TaskEvent =>
  ({ id: 1, taskId: 1, seq: 1, at: '', kind, summary, detail });
const ap = (id: number, status: Approval['status']): Approval =>
  ({ id, taskId: 1, toolName: 'Bash', input: {}, summary: 's', rule: 7, status, note: null, createdAt: '', resolvedAt: null });

describe('eventLine', () => {
  it('shows other kinds as their summary', () => expect(eventLine(ev('action', 'Read a.ts'))).toBe('Read a.ts'));
  it('waiting reads as its summary', () =>
    expect(eventLine(ev('waiting', 'Waiting for your Claude plan · resets 3:45pm'))).toBe('Waiting for your Claude plan · resets 3:45pm'));
  it('finished: one step, no cost', () =>
    expect(eventLine(ev('finished', 'Finished', { subtype: 'success', costUsd: 0.42, numTurns: 1 }))).toBe('Done · 1 step'));
  it('finished: plural steps', () =>
    expect(eventLine(ev('finished', 'Finished', { subtype: 'success', costUsd: 1.5, numTurns: 5 }))).toBe('Done · 5 steps'));
  it('finished: a non-success subtype keeps the summary', () =>
    expect(eventLine(ev('finished', 'Ended: error_during_execution', { subtype: 'error_during_execution', costUsd: 0.2, numTurns: 3 }))).toBe('Ended: error_during_execution · 3 steps'));
  it('finished: a run that reached its step limit says so in plain words', () =>
    expect(eventLine(ev('finished', 'Ended: error_max_turns', { subtype: 'error_max_turns', costUsd: 0.2, numTurns: 60 }))).toBe('Reached its step limit · 60 steps'));
  it('finished: a run that ended at the old budget never names a budget', () =>
    expect(eventLine(ev('finished', 'Ended: error_max_budget_usd', { subtype: 'error_max_budget_usd', costUsd: 5, numTurns: 3 }))).toBe('Reached its step limit · 3 steps'));
  it('finished: missing cost and steps', () => expect(eventLine(ev('finished', 'Finished', { subtype: 'success' }))).toBe('Done'));
  it('never shows a dollar amount', () => {
    for (const d of [{ subtype: 'success', costUsd: 3.21, numTurns: 2 }, { subtype: 'error_max_turns', costUsd: 9, numTurns: 60 }, { costUsd: 1 }]) {
      expect(eventLine(ev('finished', 'Finished', d))).not.toMatch(/\$|usage/);
    }
  });
  it('finished: no detail at all', () => expect(eventLine(ev('finished', 'Finished'))).toBe('Done'));
});

describe('mergeApprovals', () => {
  const open = (a: Approval) => ({ approval: a, decided: false });
  it('shows a live pending approval the view does not have yet', () =>
    expect(mergeApprovals([], [ap(2, 'pending')])).toEqual([open(ap(2, 'pending'))]));
  it('shows decided approvals from the view', () =>
    expect(mergeApprovals([ap(1, 'approved')], [])).toEqual([open(ap(1, 'approved'))]));
  it('keeps a view-pending approval the snapshot no longer lists in its place, marked decided (no jump)', () =>
    expect(mergeApprovals([ap(1, 'pending'), ap(2, 'pending')], [ap(2, 'pending')])).toEqual([
      { approval: ap(1, 'pending'), decided: true }, open(ap(2, 'pending')),
    ]));
  it('keeps one card for an approval in both, ordered by id', () =>
    expect(mergeApprovals([ap(1, 'approved'), ap(2, 'pending')], [ap(2, 'pending'), ap(3, 'pending')]).map((c) => c.approval.id)).toEqual([1, 2, 3]));
});

describe('other providers in the activity log', () => {
  it('marks a sandboxed action, and only an action', () => {
    expect(isSandboxed(ev('action', 'Ran ls', { toolName: 'Bash', sandboxed: true }))).toBe(true);
    expect(isSandboxed(ev('action', 'Ran ls', { toolName: 'Bash' }))).toBe(false);
    expect(isSandboxed(ev('said', 'hi', { sandboxed: true }))).toBe(false);
  });
  it('a finished run on another provider reads the same as one on Claude', () => {
    expect(eventLine(ev('finished', 'Finished', { costUsd: 0, numTurns: 1, subtype: 'success', provider: 'chatgpt' }))).toBe('Done · 1 step');
  });
});

describe('provider fallback lines', () => {
  const ev = (kind: TaskEvent['kind'], summary: string): TaskEvent => ({ id: 1, taskId: 1, seq: 1, at: 't', kind, summary, detail: null });
  it('an owner reply reads as theirs, and a provider move as written', () => {
    expect(eventLine(ev('replied', 'make it blue'))).toBe('You: make it blue');
    expect(eventLine(ev('provider', 'Continued on ChatGPT (Claude reached its limit)'))).toBe('Continued on ChatGPT (Claude reached its limit)');
  });
});
