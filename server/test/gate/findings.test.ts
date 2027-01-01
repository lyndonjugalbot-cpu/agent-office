import { describe, expect, it } from 'vitest';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';

describe('SPIKE_FINDINGS', () => {
  it('findings are verified and name every tool', () => {
    expect(SPIKE_FINDINGS.verified).toBe(true);
    for (const v of Object.values(SPIKE_FINDINGS.toolNames)) expect(v).toMatch(/^\S+$/);
  });

  it('offline runs keep commands on macOS only, the one place a real run proved it (2027-01-02)', () =>
    expect(SPIKE_FINDINGS.offlineCommandPlatforms).toEqual(['darwin']));
});
