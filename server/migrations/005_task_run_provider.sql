-- The provider a task runs on when it has fallen back from its agent's own (spec §6). NULL: the agent's provider.
ALTER TABLE tasks ADD COLUMN run_provider TEXT;
