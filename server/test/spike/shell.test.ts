import { describe, expect, it } from 'vitest';
import { tmpdir } from 'node:os';
import { runCmd } from '../../spike/providers/shell.js';

describe('runCmd timeout', () => {
  it('returns on time even when the command left a child holding its output open', async () => {
    const start = Date.now();
    const r = await runCmd('/bin/sh', ['-c', 'sleep 30 & sleep 30'], tmpdir(), 300);
    expect(r.timedOut).toBe(true);
    expect(Date.now() - start).toBeLessThan(3000);
  }, 10_000);
});
