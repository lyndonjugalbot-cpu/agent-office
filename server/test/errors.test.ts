import { describe, expect, it } from 'vitest';
import { AbortError, AppError, ConflictError, NotFoundError, ValidationError } from '../src/errors.js';

describe('error classes', () => {
  it('set an explicit name matching the class', () => {
    expect(new AbortError('x').name).toBe('AbortError');
    expect(new NotFoundError('x').name).toBe('NotFoundError');
    expect(new ConflictError('x').name).toBe('ConflictError');
    expect(new ValidationError('x').name).toBe('ValidationError');
  });
  it('all extend AppError and carry their HTTP status', () => {
    const all = [new NotFoundError('x'), new ConflictError('x'), new ValidationError('x'), new AbortError('x')];
    expect(all.every((e) => e instanceof AppError && e instanceof Error)).toBe(true);
    expect(all.map((e) => e.status)).toEqual([404, 409, 400, 499]);
    expect(all.map((e) => e.message)).toEqual(['x', 'x', 'x', 'x']);
  });
});
