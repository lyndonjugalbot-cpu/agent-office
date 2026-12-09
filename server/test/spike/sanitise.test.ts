import { describe, expect, it } from 'vitest';
import { leaksSecret, makeSanitiser, scrubRateLimits } from '../../spike/sanitise.js';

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
