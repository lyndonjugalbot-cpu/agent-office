-- Which provider a task's saved session belongs to, so a task never resumes one provider's conversation on another.
-- NULL means Claude: every session saved before this migration is Claude's.
ALTER TABLE tasks ADD COLUMN session_provider TEXT;
