-- Steps the task has used of RUN_STEP_LIMIT since the owner last started or continued it (no-budgets spec §3).
ALTER TABLE tasks ADD COLUMN steps_used INTEGER NOT NULL DEFAULT 0;
