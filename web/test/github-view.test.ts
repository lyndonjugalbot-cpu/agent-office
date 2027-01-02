import type { GitHubStatus } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { canSignIn, githubText } from '../src/panels/github';

const status = (o: Partial<GitHubStatus>): GitHubStatus => ({ state: 'signed_in', login: 'ada', code: null, url: null, error: null, ...o });

describe('the GitHub sign-in', () => {
  it.each<[Partial<GitHubStatus>, string]>([
    [{}, 'Signed in as ada'],
    [{ state: 'unknown', login: null }, 'Checking…'],
    [{ state: 'signed_out', login: null }, 'Not signed in'],
    [{ state: 'signing_in', login: null }, 'Starting the sign-in…'],
    [{ state: 'signing_in', login: null, code: 'ABCD-1234', url: 'https://github.com/login/device' }, 'Open GitHub and type this code:'],
    [{ state: 'missing', login: null }, "GitHub's tool is missing. Install Agent Office again."],
    [{ state: 'unreachable', login: null }, "GitHub can't be reached right now."],
  ])('%o says %s', (o, text) => expect(githubText(status(o))).toBe(text));

  it('can start only when nobody is signed in', () => {
    const can = (state: GitHubStatus['state']): boolean => canSignIn(status({ state }));
    expect(['signed_out', 'unreachable'].map((s) => can(s as GitHubStatus['state']))).toEqual([true, false]);
    expect((['unknown', 'missing', 'signing_in', 'signed_in'] as const).map(can)).toEqual([false, false, false, false]);
  });
});
