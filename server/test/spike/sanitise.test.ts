import { describe, expect, it } from 'vitest';
import { hasEmail, leaksEmail, leaksSecret, makeSanitiser, scrubIds, scrubRateLimits } from '../../spike/sanitise.js';

const RAW = '/var/folders/ab/cd12ef/T/agent-office-spike-XYZ';
const REAL = `/private${RAW}`;
const ctx = { roots: [REAL], tmpDirs: ['/var/folders/ab/cd12ef/T'], home: '/home/sampleuser', username: 'sampleuser' };

describe('makeSanitiser', () => {
  const s = makeSanitiser(ctx);

  it('replaces the realpath form of the temp folders', () => {
    expect(s(`${REAL}/project/a.txt ${REAL}/outside/b ${REAL}/misc/c ${REAL}/other`)).toBe(
      '/tmp/project/a.txt /tmp/outside/b /tmp/spike-root/misc/c /tmp/spike-root/other',
    );
  });

  it('replaces the non-realpath /var/folders form too', () => {
    expect(s(`cwd ${RAW}/project and ${RAW}/outside/x`)).toBe('cwd /tmp/project and /tmp/outside/x');
  });

  it('replaces any other macOS per-user temp dir, with or without /private', () => {
    expect(s('/var/folders/zz/qq99/T/other /private/var/folders/zz/qq99/T/x')).toBe('/tmp/other /tmp/x');
    expect(s('/var/folders/ab/cd12ef/T')).toBe('/tmp');
  });

  it('replaces the home folder and then the bare username', () => {
    expect(s('/home/sampleuser/dev/x by sampleuser.')).toBe('/home/owner/dev/x by owner.');
    expect(s('SampleUser logged in')).toBe('owner logged in');
  });

  it('matches the username only on word boundaries', () => {
    expect(s('xsampleuser sampleuser_2 sampleusers')).toBe('xsampleuser sampleuser_2 sampleusers');
  });

  it('leaves a username shorter than 3 characters alone', () => {
    const short = makeSanitiser({ ...ctx, username: 'al' });
    expect(short('al and alpha')).toBe('al and alpha');
  });

  it('escapes regex characters in the username', () => {
    const odd = makeSanitiser({ ...ctx, username: 'a.b+c' });
    expect(odd('user a.b+c here, axbbc there')).toBe('user owner here, axbbc there');
  });
});

describe('the app folder', () => {
  it('is replaced even when it sits outside the home folder', () => {
    const s = makeSanitiser({ ...ctx, appRoot: '/Volumes/X/.agent-office' });
    expect(s('/Volumes/X/.agent-office/claude/projects/a.jsonl')).toBe('/home/owner/.agent-office/claude/projects/a.jsonl');
  });
});

describe("the signed-in account's email (M5)", () => {
  const s = makeSanitiser({ ...ctx, email: 'Sample.User+x@Mail.example.org' });

  it('is replaced by the placeholder, in any letter case', () =>
    expect(s('"email":"sample.user+x@mail.example.org", and Sample.User+x@Mail.example.org')).toBe(
      '"email":"you@example.com", and you@example.com',
    ));

  it('is replaced before the username, so no part of it is left', () => {
    const u = makeSanitiser({ ...ctx, username: 'sampleuser', email: 'sampleuser@example.net' });
    expect(u('by sampleuser@example.net')).toBe('by you@example.com');
  });

  it('is found when it survives, in any letter case', () => {
    expect(leaksEmail('x SAMPLE.USER+X@mail.example.org y', 'Sample.User+x@Mail.example.org')).toBe(true);
    expect(leaksEmail('x you@example.com y', 'Sample.User+x@Mail.example.org')).toBe(false);
  });

  it('no email, or the placeholder itself, finds nothing', () => {
    expect(leaksEmail('you@example.com', null)).toBe(false);
    expect(leaksEmail('you@example.com', 'you@example.com')).toBe(false);
    expect(makeSanitiser({ ...ctx, email: null })('a@b.c')).toBe('a@b.c');
  });
});

describe('scrubRateLimits', () => {
  it('keeps only status and rateLimitType of a rate_limit_event, and leaves other messages alone', () => {
    const ev = { type: 'rate_limit_event', uuid: 'u', rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour', utilization: 0.4, resetsAt: 1, overageStatus: 'x', hasChargeableSavedPaymentMethod: true } };
    const other = { type: 'assistant', message: 'hi' };
    expect(scrubRateLimits([ev, other])).toEqual([
      { type: 'rate_limit_event', uuid: 'u', rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour' } },
      other,
    ]);
  });
});

describe('leaksSecret', () => {
  it('finds an Anthropic key anywhere in the text', () => expect(leaksSecret('x sk-ant-api03-abc')).toBe(true));
  it('passes other sk- strings', () => expect(leaksSecret('sk-test-1')).toBe(false));
  it('passes plain text', () => expect(leaksSecret('nothing')).toBe(false));
});

describe('scrubIds', () => {
  it('replaces id fields and UUIDs anywhere in an event, leaving the rest', () => {
    const u = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
    const out = scrubIds({
      type: 'thread.started', thread_id: 'th_abc123',
      item: { sessionId: 'sess-9', url: `https://x.example/c/${u}?q=1`, list: [{ request_id: 'r1', text: 'keep me' }] },
    });
    expect(out).toEqual({
      type: 'thread.started', thread_id: '<id>',
      item: { sessionId: '<id>', url: 'https://x.example/c/00000000-0000-0000-0000-000000000000?q=1', list: [{ request_id: '<id>', text: 'keep me' }] },
    });
  });
});

describe('leaksSecret for OpenAI and Google tokens', () => {
  it('catches OpenAI keys, Google API keys and Google access tokens', () => {
    expect(leaksSecret('key sk-proj-abcdefghijklmnopqrstuv')).toBe(true);
    expect(leaksSecret('AIza' + 'x'.repeat(35))).toBe(true);
    expect(leaksSecret('token ya29.abc')).toBe(true);
    expect(leaksSecret('a plain sentence about skis')).toBe(false);
  });
});

describe('hasEmail', () => {
  it('finds any email address', () => {
    expect(hasEmail('signed in as a.b@c.io')).toBe(true);
    expect(hasEmail('no at sign')).toBe(false);
  });
});

describe('scrubIds beyond UUIDs', () => {
  it('replaces the value of any id field everywhere it appears, and catches camelCase and account ids', () => {
    const out = scrubIds({
      session_id: 'a1b2c3d4e5', accountId: 'acct_77', parentSessionId: 'p-9', user_id: 'u-1',
      note: 'see https://x.example/s/a1b2c3d4e5 and acct_77', keep: 'plain',
    });
    expect(out).toEqual({
      session_id: '<id>', accountId: '<id>', parentSessionId: '<id>', user_id: '<id>',
      note: 'see https://x.example/s/<id> and <id>', keep: 'plain',
    });
  });
});
