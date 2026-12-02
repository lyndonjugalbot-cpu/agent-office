import type { Approval } from '@agent-office/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApprovalHold } from '../src/panels/approvalHold';

const ap = (id: number): Approval =>
  ({ id, taskId: 1, toolName: 'Bash', input: {}, summary: 's', rule: 7, status: 'pending', note: null, createdAt: '', resolvedAt: null });
const open = (id: number) => ({ approval: ap(id), decided: false });
const held = (id: number) => ({ approval: ap(id), decided: true });

afterEach(() => vi.useRealTimers());

describe('createApprovalHold', () => {
  it('shows the live approvals in order', () => {
    const hold = createApprovalHold(1500, vi.fn());
    expect(hold.update([ap(1), ap(2)])).toEqual([open(1), open(2)]);
  });

  it('keeps a decided approval in its slot for the hold time, then removes it', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const hold = createApprovalHold(1500, onChange);
    hold.update([ap(1), ap(2)]);
    expect(hold.update([ap(2)])).toEqual([held(1), open(2)]);
    vi.advanceTimersByTime(1499);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onChange).toHaveBeenCalledWith([open(2)]);
    expect(hold.update([ap(2)])).toEqual([open(2)]);
  });

  it('does not restart the hold when the list updates again', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const hold = createApprovalHold(1500, onChange);
    hold.update([ap(1), ap(2)]);
    hold.update([ap(2)]);
    vi.advanceTimersByTime(1000);
    expect(hold.update([ap(2), ap(3)])).toEqual([held(1), open(2), open(3)]);
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenLastCalledWith([open(2), open(3)]);
  });

  it('adds new approvals after the held one, so nothing above them moves', () => {
    vi.useFakeTimers();
    const hold = createApprovalHold(1500, vi.fn());
    hold.update([ap(1)]);
    expect(hold.update([ap(4)])).toEqual([held(1), open(4)]);
  });

  it('dispose cancels pending removals', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const hold = createApprovalHold(1500, onChange);
    hold.update([ap(1)]);
    hold.update([]);
    hold.dispose();
    vi.advanceTimersByTime(5000);
    expect(onChange).not.toHaveBeenCalled();
  });
});
