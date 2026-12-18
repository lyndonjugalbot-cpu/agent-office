-- Each agent runs on one provider (providers spec §4). Agents hired before providers existed are Claude agents.
ALTER TABLE hired_agents ADD COLUMN provider TEXT NOT NULL DEFAULT 'claude';
