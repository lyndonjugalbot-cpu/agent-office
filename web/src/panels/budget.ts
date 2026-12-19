import { BUDGET_MAX_USD, BUDGET_MIN_USD } from '@agent-office/shared';

/** A typed budget in USD, or null when it is not a number in the range the server allows. */
export function parseBudget(text: string): number | null {
  if (text.trim() === '') return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= BUDGET_MIN_USD && n <= BUDGET_MAX_USD ? n : null;
}

/** The short hint shown with a budget field. */
export const BUDGET_HINT = `$${BUDGET_MIN_USD.toFixed(2)} to $${BUDGET_MAX_USD}`;

/** A task's cost as Claude's own estimate of the usage it took (a Claude plan has no per-task bill). */
export const usageText = (usd: number): string => `≈ $${usd.toFixed(2)} usage`;
