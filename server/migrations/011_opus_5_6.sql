-- Opus 5.6 replaces Opus 5.5: agents on it move once. Opus 5.5 stays in the list, so the owner can switch one back.
UPDATE hired_agents SET model = 'claude-opus-5-6' WHERE provider = 'claude' AND model = 'claude-opus-5-5';
