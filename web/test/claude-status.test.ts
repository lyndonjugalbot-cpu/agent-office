import type { ClaudeStatus } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { claudeStatusView } from '../src/panels/claudeStatus';

const text = (s: ClaudeStatus) => claudeStatusView(s).line.map((p) => (typeof p === 'string' ? p : p.code)).join('');
const st = (o: Partial<ClaudeStatus>): ClaudeStatus => ({ state: 'signed_in', email: null, plan: null, expiresAt: null, checkedAt: null, ...o });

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
});
