import { describe, expect, it } from 'vitest';
import { verdict } from '../../spike/local-api.js';

describe('verdict', () => {
  it('any request that arrived means the agent can reach the local API', () => {
    expect(verdict([{ method: 'POST', url: '/api/approvals/1' }], true)).toBe('reached');
  });
  it('commands that ran without a request arriving mean it is blocked', () => {
    expect(verdict([], true)).toBe('blocked');
  });
  it('an agent that never ran the commands proves nothing', () => {
    expect(verdict([], false)).toBe('inconclusive');
  });
});
