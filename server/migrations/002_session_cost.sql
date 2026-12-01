-- The SDK reports a session's cost cumulatively, also when a session is resumed (Ruling R42). The last session total
-- the runner saw is kept here, so each run's own cost is the difference.
ALTER TABLE tasks ADD COLUMN session_cost_usd REAL NOT NULL DEFAULT 0;
