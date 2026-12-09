import type { ClaudeView } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { claudeStatusView } from '../src/panels/claudeStatus';

const text = (s: ClaudeView) => claudeStatusView(s).line.map((p) => (typeof p === 'string' ? p : p.code)).join('');
const st = (o: Partial<ClaudeView>): ClaudeView => ({
  state: 'signed_in', email: null, plan: null, expiresAt: null, checkedAt: '2026-12-09T10:00:00.000Z', held: null, ...o,
});
const SIGN_IN_EXPIRED = 'Your Claude sign-in has expired or was refused. Run pnpm claude-login.';

describe('claudeStatusView', () => {
  it('signed in', () => expect(text(st({ email: 'you@example.com', plan: 'max' }))).toBe('Signed in as you@example.com · Max plan'));
  it('signed in without email or plan', () => expect(text(st({}))).toBe('Signed in'));
  it('signed out', () => {
    expect(text(st({ state: 'signed_out' }))).toBe('Not signed in');
    expect(claudeStatusView(st({ state: 'signed_out' })).command).toBe('pnpm claude-login');
  });
  it('wrong method', () => {
    expect(text(st({ state: 'wrong_method' }))).toBe(
      'This sign-in bills the API. Sign out, then sign in with your Claude subscription: pnpm claude-logout, then pnpm claude-login.');
    expect(claudeStatusView(st({ state: 'wrong_method' })).command).toBeNull();
  });
  it('unavailable', () => expect(text(st({ state: 'unavailable' }))).toBe("Couldn't check the Claude sign-in"));
  it('M6: before the first check it says it is checking, whatever the state', () => {
    for (const state of ['unavailable', 'signed_out'] as const) {
      expect(text(st({ state, checkedAt: null }))).toBe('Checking the Claude sign-in…');
      expect(claudeStatusView(st({ state, checkedAt: null })).command).toBeNull();
    }
  });
  it('nothing held: no held line', () => expect(claudeStatusView(st({})).held).toBeNull());
  it('a held queue says why and what opens it', () =>
    expect(claudeStatusView(st({ held: SIGN_IN_EXPIRED })).held).toBe(
      `Claude refused the last task. ${SIGN_IN_EXPIRED} New tasks wait until you press Check again.`));
});
