import { describe, expect, it } from 'vitest';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';

describe('SPIKE_FINDINGS', () => {
  // Un-skip after the owner runs `pnpm spike` and findings are recorded (verified: true).
  it.skip('findings are verified and name every tool', () => {
    expect(SPIKE_FINDINGS.verified).toBe(true);
    for (const v of Object.values(SPIKE_FINDINGS.toolNames)) expect(v).toMatch(/^\S+$/);
  });
});
