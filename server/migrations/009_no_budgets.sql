-- No budgets (no-budgets spec §7): the status is renamed and the default-budget setting goes. The budget columns stay, written as 0.
UPDATE tasks SET status = 'limit_reached' WHERE status = 'budget_reached';
DELETE FROM settings WHERE key = 'defaultBudgetUsd';
