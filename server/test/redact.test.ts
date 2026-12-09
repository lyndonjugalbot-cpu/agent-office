import { describe, expect, it } from 'vitest';
import { redactSecrets } from '../src/redact.js';

describe('redactSecrets', () => {
  it('replaces Anthropic secrets anywhere in a value', () => {
    expect(redactSecrets('key sk-ant-api03-AbC_d-9 end')).toBe('key [redacted] end');
    expect(redactSecrets({ a: ['x sk-ant-oat01-Z9'], n: 3, b: null })).toEqual({ a: ['x [redacted]'], n: 3, b: null });
    expect(redactSecrets('sk-test-not-anthropic')).toBe('sk-test-not-anthropic');
  });
});
