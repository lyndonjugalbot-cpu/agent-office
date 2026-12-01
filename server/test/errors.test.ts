import { describe, expect, it } from 'vitest';
import { AbortError, ConflictError, NotFoundError, ValidationError } from '../src/errors.js';

describe('error classes', () => {
  it('set an explicit name matching the class', () => {
    expect(new AbortError('x').name).toBe('AbortError');
    expect(new NotFoundError('x').name).toBe('NotFoundError');
    expect(new ConflictError('x').name).toBe('ConflictError');
    expect(new ValidationError('x').name).toBe('ValidationError');
  });
});
