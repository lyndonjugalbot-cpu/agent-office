import { describe, expect, it } from 'vitest';
import { tmpdir } from 'node:os';
import { hasFlag, helpText, runCmd } from '../../spike/providers/shell.js';

describe('runCmd timeout', () => {
  it('returns on time even when the command left a child holding its output open', async () => {
    const start = Date.now();
    const r = await runCmd('/bin/sh', ['-c', 'sleep 30 & sleep 30'], tmpdir(), 300);
    expect(r.timedOut).toBe(true);
    expect(Date.now() - start).toBeLessThan(3000);
  }, 10_000);
});

describe('hasFlag on help text printed in Go flag style', () => {
  const help = 'Usage of agy:\n  --continue                      Continue the most recent conversation\n  -p                              Short alias for --print\n  --sandbox                       Run in a sandbox\n';
  it('finds flags listed one per line', () => {
    expect(hasFlag(help, '--sandbox')).toBe(true);
    expect(hasFlag(help, '-p')).toBe(true);
    expect(hasFlag(help, '--continue')).toBe(true);
    expect(hasFlag(help, '--resume')).toBe(false);
  });
});

describe('helpText', () => {
  it('joins stdout and stderr, since some tools print help to stderr', () => {
    expect(helpText({ code: 0, stdout: '', stderr: '  --sandbox  x', timedOut: false })).toContain('--sandbox');
    expect(helpText({ code: 0, stdout: 'a', stderr: 'b', timedOut: false })).toBe('a\nb');
  });
});
