import { describe, expect, it } from 'vitest';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { NOT_SIGNED_IN_MESSAGE, SIGN_IN_EXPIRED_MESSAGE, SUBSCRIPTION_ONLY_MESSAGE, explainError, explainResultError, isSignInFailure } from '../../src/runner/explain-error.js';
import { buildFirstPrompt, buildPersonaBlock } from '../../src/runner/persona.js';
import { summarizeToolUse } from '../../src/runner/summarize.js';
import type { AgentRow } from '../../src/store/types.js';

const names = SPIKE_FINDINGS.toolNames;
const root = '/work/proj';
const agent = { nickname: 'Vid', personaSnapshot: 'You are a video editor.', extraInstructions: '' } as AgentRow;
const s = (tool: string, input: Record<string, unknown>) => summarizeToolUse(tool, input, root, names);

describe('persona', () => {
  it('has the office rules', () =>
    expect(buildPersonaBlock(agent, 'Marketing')).toContain('- You are Vid in the Marketing department, working for one person.'));
  it('joins snapshot, extra instructions and rules with blank lines', () => {
    const b = buildPersonaBlock({ ...agent, extraInstructions: 'Be brief' }, 'Marketing');
    expect(b.startsWith('You are a video editor.\n\nExtra instructions from the owner:\nBe brief\n\nOffice rules:\n')).toBe(true);
    expect(b).toContain('- Work only inside the project folder unless told otherwise.');
    expect(b.endsWith('which files you changed.')).toBe(true);
  });
  it('omits the extra block when empty', () => expect(buildPersonaBlock(agent, 'M')).not.toContain('Extra instructions'));
  it('first prompt with and without brief', () => {
    expect(buildFirstPrompt('B', 'T')).toBe('Project brief:\nB\n\nTask:\nT');
    expect(buildFirstPrompt('', 'T')).toBe('Task:\nT');
  });
});

describe('summarizeToolUse', () => {
  it('edit, with the real minus sign', () =>
    expect(s('Edit', { file_path: `${root}/src/App.tsx`, old_string: 'a', new_string: 'b\nc' })).toBe('Edited src/App.tsx (+2 −1)'));
  it('write counts lines', () => expect(s('Write', { file_path: `${root}/a.txt`, content: 'x\ny\nz' })).toBe('Wrote a.txt (3 lines)'));
  it('read', () => expect(s('Read', { file_path: `${root}/a/b.ts` })).toBe('Read a/b.ts'));
  it('relative input stays relative', () => expect(s('Read', { file_path: 'a/b.ts' })).toBe('Read a/b.ts'));
  it('bash is cut at 80 chars', () => {
    expect(s('Bash', { command: 'pnpm test' })).toBe('Ran `pnpm test`');
    expect(s('Bash', { command: 'x'.repeat(100) })).toBe(`Ran \`${'x'.repeat(80)}\``);
  });
  it('web and search', () => {
    expect(s('WebSearch', { query: 'cats' })).toBe('Searched the web for “cats”');
    expect(s('WebFetch', { url: 'https://e.com' })).toBe('Opened https://e.com');
    expect(s('Glob', { pattern: '*.ts' })).toBe('Searched files for “*.ts”');
    expect(s('Grep', { pattern: 'foo' })).toBe('Searched files for “foo”');
  });
  it('M7: empty content counts as 0 lines', () => expect(s('Write', { file_path: 'a', content: '' })).toBe('Wrote a (0 lines)'));
  it('other tools', () => expect(s('Agent', {})).toBe('Used Agent'));
  it('paths outside the root show as given, without ../ noise', () => {
    expect(s('Read', { file_path: '/etc/hosts' })).toBe('Read /etc/hosts');
    expect(s('Read', { file_path: '../../x' })).toBe('Read ../../x');
    expect(s('Read', { file_path: '/work/proj-other/a' })).toBe('Read /work/proj-other/a');
  });
  it('missing or odd fields fall back without throwing', () => {
    expect(s('Edit', {})).toBe('Used Edit');
    expect(s('Write', { file_path: 5, content: 'x' })).toBe('Used Write');
    expect(s('Bash', { command: 42 })).toBe('Used Bash');
    expect(s('Read', null as never)).toBe('Used Read');
  });
});

describe('explainError', () => {
  it('rate limits', () => expect(explainError(new Error('429 rate_limit_error'))).toBe("Claude's rate limit was reached. Try again in a minute."));
  it('auth', () => expect(explainError(new Error('401 authentication_error'))).toBe(SIGN_IN_EXPIRED_MESSAGE));
  it('overloaded', () => expect(explainError(new Error('overloaded_error'))).toBe('Claude is overloaded right now. Try again shortly.'));
  it('network', () => expect(explainError(new Error('getaddrinfo ENOTFOUND x'))).toBe("Couldn't reach Claude. Check your internet connection."));
  it('process exit', () => expect(explainError(new Error('Claude Code process exited with code 1'))).toBe('The agent process stopped unexpectedly.'));
  it('first line, at most 200 chars', () => {
    expect(explainError(new Error('boom\nmore'))).toBe('boom');
    expect(explainError(new Error('y'.repeat(300)))).toHaveLength(200);
  });
  it('M3: status codes match whole tokens, in order', () => {
    expect(explainError(new Error('took 4012ms'))).toBe('took 4012ms');
    expect(explainError(new Error('401 and rate_limit'))).toBe(SIGN_IN_EXPIRED_MESSAGE);
  });
  it('I2: a bare "authentication" (a proxy 407) is not a sign-in failure', () => {
    expect(explainError(new Error('407 Proxy Authentication Required'))).toBe('407 Proxy Authentication Required');
    expect(explainError(new Error('proxy authentication failed'))).toBe('proxy authentication failed');
    expect(explainError(new Error('authentication_error: invalid x-api-key'))).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(explainError(new Error('authentication_failed'))).toBe(SIGN_IN_EXPIRED_MESSAGE);
  });
  it('accepts non-Error values', () => {
    expect(explainError('429 slow down')).toBe("Claude's rate limit was reached. Try again in a minute.");
    expect(explainError({ status: 401 })).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(explainError({ status: 529, message: 'x' })).toBe('Claude is overloaded right now. Try again shortly.');
    expect(explainError(undefined)).toBe('');
    expect(explainError(null)).toBe('');
    expect(explainError({})).toBe('');
  });
});

describe('sign-in messages', () => {
  it('maps Claude Code "Not logged in" to NOT_SIGNED_IN_MESSAGE', () => {
    expect(explainError('Not logged in · Please run /login')).toBe(NOT_SIGNED_IN_MESSAGE);
  });
  it('maps Login expired and oauth_org_not_allowed in explainError, and Not logged in text in explainResultError', () => {
    expect(explainError('Login expired · Please run /login')).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(explainError('oauth_org_not_allowed')).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(explainResultError({ text: 'Not logged in · Please run /login' })).toBe(NOT_SIGNED_IN_MESSAGE);
  });
  it('isSignInFailure is true for the sign-in messages only (a run off the subscription is one)', () => {
    expect(isSignInFailure(SIGN_IN_EXPIRED_MESSAGE)).toBe(true);
    expect(isSignInFailure(NOT_SIGNED_IN_MESSAGE)).toBe(true);
    expect(isSignInFailure(SUBSCRIPTION_ONLY_MESSAGE)).toBe(true);
    expect(SUBSCRIPTION_ONLY_MESSAGE).toBe('Agent Office runs only on your Claude subscription. Run pnpm claude-login.');
    expect(isSignInFailure(null)).toBe(false);
    expect(isSignInFailure('x')).toBe(false);
  });
});

describe('explainResultError (I2)', () => {
  it('maps SDK error codes and statuses to owner messages', () => {
    expect(explainResultError({ code: 'authentication_failed' })).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(explainResultError({ status: 401, text: 'Invalid API key' })).toBe(SIGN_IN_EXPIRED_MESSAGE);
    for (const code of ['authentication_failed', 'oauth_org_not_allowed', 'billing_error']) {
      expect(explainResultError({ code })).toBe(SIGN_IN_EXPIRED_MESSAGE);
    }
    expect(explainResultError({ text: 'Login expired · Please run /login' })).toBe(SIGN_IN_EXPIRED_MESSAGE);
    expect(explainResultError({ code: 'rate_limit' })).toBe("Claude's rate limit was reached. Try again in a minute.");
    expect(explainResultError({ status: 429 })).toBe("Claude's rate limit was reached. Try again in a minute.");
    expect(explainResultError({ code: 'overloaded' })).toBe('Claude is overloaded right now. Try again shortly.');
    expect(explainResultError({ status: 529 })).toBe('Claude is overloaded right now. Try again shortly.');
  });
  it('otherwise the first line of the error text, else the subtype in a sentence', () => {
    expect(explainResultError({ code: 'server_error', text: 'API Error: 500\nstack' })).toBe('API Error: 500');
    expect(explainResultError({ subtype: 'error_during_execution' })).toBe('The agent stopped with an error (error_during_execution).');
    expect(explainResultError({ text: '  ' })).toBe('The agent stopped with an error.');
  });
});
