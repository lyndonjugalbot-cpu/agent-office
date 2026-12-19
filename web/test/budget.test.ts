import { BUDGET_MAX_USD, BUDGET_MIN_USD, ResumeBody } from '@agent-office/shared';
import { describe, expect, it } from 'vitest';
import { parseBudget, usageText } from '../src/panels/budget';

describe('parseBudget', () => {
  it.each([['0.1', 0.1], ['2.55', 2.55], ['100', 100], [' 5 ', 5]])('%s is %s', (text, n) => expect(parseBudget(text)).toBe(n));
  it.each(['', ' ', 'abc', '0', '0.09', '100.01', '-1', 'Infinity', 'NaN'])('%j is not allowed', (text) =>
    expect(parseBudget(text)).toBeNull());
  it('uses the bounds the server checks', () => {
    expect(ResumeBody.safeParse({ extraBudgetUsd: BUDGET_MIN_USD }).success).toBe(true);
    expect(ResumeBody.safeParse({ extraBudgetUsd: BUDGET_MAX_USD }).success).toBe(true);
    expect(ResumeBody.safeParse({ extraBudgetUsd: BUDGET_MIN_USD - 0.01 }).success).toBe(false);
    expect(ResumeBody.safeParse({ extraBudgetUsd: BUDGET_MAX_USD + 0.01 }).success).toBe(false);
  });
});

describe('usageText', () => {
  it('reads the cost as an estimate of usage', () => expect(usageText(0.4199)).toBe('≈ $0.42 usage'));
});
