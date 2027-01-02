import type { JobStatus, TaskStatus } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import {
  closeAction, crashAction, loginOn, loginOptions, loginProblem, needsAttention, parseBackgroundPatch, quitsWithLastWindow, shouldStayAwake, startsHidden,
} from '../src/background.js';

describe('closeAction', () => {
  it('hides the window only while the app keeps running', () => {
    expect(closeAction({ keepRunning: true, quitting: false })).toBe('hide');
    expect(closeAction({ keepRunning: true, quitting: true })).toBe('close');
    expect(closeAction({ keepRunning: false, quitting: false })).toBe('close');
    expect(closeAction({ keepRunning: false, quitting: true })).toBe('close');
  });
});

describe('quitsWithLastWindow', () => {
  it.each<NodeJS.Platform>(['darwin', 'win32'])('with keep running off, closing the window ends the app on %s', (platform) =>
    expect(quitsWithLastWindow({ platform, keepRunning: false, quitting: false })).toBe(true));
  it('keeps the usual Mac behaviour otherwise, and never quits a second time while quitting', () => {
    expect(quitsWithLastWindow({ platform: 'darwin', keepRunning: true, quitting: false })).toBe(false);
    expect(quitsWithLastWindow({ platform: 'win32', keepRunning: true, quitting: false })).toBe(true);
    expect(quitsWithLastWindow({ platform: 'darwin', keepRunning: false, quitting: true })).toBe(false);
  });
});

describe('crashAction', () => {
  const NOW = 1_000_000;
  it('reloads a page that crashed in sight', () => expect(crashAction({ visible: true, lastReloadAt: null, now: NOW })).toBe('reload'));
  it('leaves a hidden one until the window is opened', () => expect(crashAction({ visible: false, lastReloadAt: null, now: NOW })).toBe('wait'));
  it('does not reload over and over a page that keeps crashing', () => {
    expect(crashAction({ visible: true, lastReloadAt: NOW - 59_000, now: NOW })).toBe('wait');
    expect(crashAction({ visible: true, lastReloadAt: NOW - 61_000, now: NOW })).toBe('reload');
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
    expect(needsAttention({ pendingApprovals: 0, automations: [], jobs: [] })).toBe(false);
    // A scheduled pipeline's job shows through its automation's problem, which clears when a later run does well.
    expect(needsAttention({ pendingApprovals: 0, automations: [{ problem: null, newReviews: 0 }], jobs: [{ status: 'stopped', automationRunId: 3 }] })).toBe(false);
    expect(needsAttention({ pendingApprovals: 0, automations: [{ problem: null, newReviews: 0 }], jobs: [] })).toBe(false);
    expect(needsAttention({ pendingApprovals: 1, automations: [], jobs: [] })).toBe(true);
    expect(needsAttention({ pendingApprovals: 0, automations: [{ problem: null, newReviews: 0 }, { problem: 'The last run failed.', newReviews: 0 }], jobs: [] })).toBe(true);
  });
  it('is true for a review the owner has not opened', () =>
    expect(needsAttention({ pendingApprovals: 0, automations: [{ problem: null, newReviews: 1 }], jobs: [] })).toBe(true));
  it.each<JobStatus>(['question', 'proposed', 'plan_failed', 'held', 'stopped'])('is true while a job waits for the owner (%s)', (status) =>
    expect(needsAttention({ pendingApprovals: 0, automations: [], jobs: [{ status }] })).toBe(true));
  it.each<JobStatus>(['planning', 'queued', 'running', 'done', 'ended'])('is false while a job is %s', (status) =>
    expect(needsAttention({ pendingApprovals: 0, automations: [], jobs: [{ status }] })).toBe(false));
});

describe('shouldStayAwake', () => {
  const stays = (status: TaskStatus, o: { run?: boolean; unattended?: boolean } = {}): boolean =>
    shouldStayAwake([{ id: 7, status, automationRunId: o.run === false ? null : 3, jobId: null }], (id) => id === 7 && (o.unattended ?? true));
  const job = (status: TaskStatus): boolean => shouldStayAwake([{ id: 8, status, automationRunId: null, jobId: 4 }], () => false);

  it('stays awake while a run works, or waits for an answer that will time out', () => {
    expect(stays('working')).toBe(true);
    expect(stays('waiting_for_you')).toBe(true);
  });
  it.each<TaskStatus>(['queued', 'waiting_for_plan', 'done', 'failed'])('lets the computer sleep while a run is %s', (status) => expect(stays(status)).toBe(false));
  it('lets it sleep once the owner took the run over, because the answer could take forever', () =>
    expect(stays('waiting_for_you', { unattended: false })).toBe(false));
  it("never stays awake for the owner's own task", () => expect(stays('working', { run: false })).toBe(false));
  it("stays awake while a CEO job's task works", () => expect(job('working')).toBe(true));
  it.each<TaskStatus>(['waiting_for_you', 'queued', 'done'])("lets it sleep while a CEO job's task is %s", (status) => expect(job(status)).toBe(false));
});

describe('start at login', () => {
  const MAC = "Your Mac didn't accept this. Open System Settings → General → Login Items and add Agent Office there.";
  const WINDOWS = "Windows didn't accept this. Check Startup apps in Windows Settings.";

  it('Windows starts the app in the background; macOS says so itself', () => {
    expect(loginOptions('win32', true)).toEqual({ openAtLogin: true, args: ['--background'] });
    expect(loginOptions('win32', false)).toEqual({ openAtLogin: false, args: ['--background'] });
    expect(loginOptions('darwin', true)).toEqual({ openAtLogin: true });
  });

  it('on Windows it is only on when Startup apps allows it too', () => {
    expect(loginOn('win32', { openAtLogin: true, executableWillLaunchAtLogin: true })).toBe(true);
    expect(loginOn('win32', { openAtLogin: true, executableWillLaunchAtLogin: false })).toBe(false);
    expect(loginOn('win32', { openAtLogin: false, executableWillLaunchAtLogin: true })).toBe(false);
    expect(loginOn('darwin', { openAtLogin: true, executableWillLaunchAtLogin: false })).toBe(true);
  });

  it('has no problem when it took effect, or was not asked for', () => {
    expect(loginProblem({ platform: 'darwin', wanted: true, openAtLogin: true, status: 'enabled' })).toBeNull();
    expect(loginProblem({ platform: 'win32', wanted: true, openAtLogin: true })).toBeNull();
    expect(loginProblem({ platform: 'darwin', wanted: false, openAtLogin: false, status: 'not-registered' })).toBeNull();
    expect(loginProblem({ platform: 'darwin', wanted: false, openAtLogin: false, status: 'not-found' })).toBeNull();
  });

  it('says how to add the app by hand when it did not take', () => {
    expect(loginProblem({ platform: 'darwin', wanted: true, openAtLogin: false, status: 'not-registered' })).toBe(MAC);
    expect(loginProblem({ platform: 'darwin', wanted: true, openAtLogin: true, status: 'requires-approval' })).toBe(MAC);
    expect(loginProblem({ platform: 'darwin', wanted: true, openAtLogin: true, status: 'not-found' })).toBe(MAC);
    expect(loginProblem({ platform: 'win32', wanted: true, openAtLogin: false })).toBe(WINDOWS);
  });
});

describe('parseBackgroundPatch', () => {
  it('takes only the known on/off settings', () => {
    expect(parseBackgroundPatch({ keepRunning: false })).toEqual({ keepRunning: false });
    expect(parseBackgroundPatch({ keepRunning: true, openAtLogin: true })).toEqual({ keepRunning: true, openAtLogin: true });
    expect(parseBackgroundPatch({})).toEqual({});
  });
  it.each([null, undefined, 'x', 1, [], { keepRunning: 1 }, { openAtLogin: 'yes' }, { loginProblem: null }, { keepRunning: true, extra: true }])('refuses %o', (x) =>
    expect(parseBackgroundPatch(x)).toBeNull());
});
