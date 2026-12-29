import type { TaskStatus } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { closeAction, needsAttention, shouldStayAwake, startsHidden } from '../src/background.js';

describe('closeAction', () => {
  it('hides the window only while the app keeps running', () => {
    expect(closeAction({ keepRunning: true, quitting: false })).toBe('hide');
    expect(closeAction({ keepRunning: true, quitting: true })).toBe('close');
    expect(closeAction({ keepRunning: false, quitting: false })).toBe('close');
    expect(closeAction({ keepRunning: false, quitting: true })).toBe('close');
  });
});

describe('startsHidden', () => {
  it('macOS says whether it opened the app at login', () => {
    expect(startsHidden({ platform: 'darwin', argv: ['app'], wasOpenedAtLogin: true })).toBe(true);
    expect(startsHidden({ platform: 'darwin', argv: ['app', '--background'], wasOpenedAtLogin: false })).toBe(false);
  });
  it('Windows passes --background at login', () => {
    expect(startsHidden({ platform: 'win32', argv: ['app.exe', '--background'], wasOpenedAtLogin: false })).toBe(true);
    expect(startsHidden({ platform: 'win32', argv: ['app.exe'], wasOpenedAtLogin: false })).toBe(false);
  });
});

describe('needsAttention', () => {
  it('is true for a waiting approval or an automation with a problem', () => {
    expect(needsAttention({ pendingApprovals: 0, automations: [] })).toBe(false);
    expect(needsAttention({ pendingApprovals: 0, automations: [{ problem: null }] })).toBe(false);
    expect(needsAttention({ pendingApprovals: 1, automations: [] })).toBe(true);
    expect(needsAttention({ pendingApprovals: 0, automations: [{ problem: null }, { problem: 'The last run failed.' }] })).toBe(true);
  });
});

describe('shouldStayAwake', () => {
  const stays = (status: TaskStatus, o: { run?: boolean; unattended?: boolean } = {}): boolean =>
    shouldStayAwake([{ id: 7, status, automationRunId: o.run === false ? null : 3 }], (id) => id === 7 && (o.unattended ?? true));

  it('stays awake while a run works, or waits for an answer that will time out', () => {
    expect(stays('working')).toBe(true);
    expect(stays('waiting_for_you')).toBe(true);
  });
  it.each<TaskStatus>(['queued', 'waiting_for_plan', 'done', 'failed'])('lets the computer sleep while a run is %s', (status) => expect(stays(status)).toBe(false));
  it('lets it sleep once the owner took the run over, because the answer could take forever', () =>
    expect(stays('waiting_for_you', { unattended: false })).toBe(false));
  it("never stays awake for the owner's own task", () => expect(stays('working', { run: false })).toBe(false));
});
