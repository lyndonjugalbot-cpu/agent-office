-- Automations that start when a pull request is opened (GitHub trigger spec §4).
-- Only pull requests created after this are new; NULL for every other kind of start, and while it is off from the beginning.
ALTER TABLE automations ADD COLUMN pulls_since TEXT;
-- The repo its records are looked up in ("owner/name"); NULL until the first check.
ALTER TABLE automations ADD COLUMN pulls_repo TEXT;
-- The newest change seen on GitHub, so a check only reads what changed since.
ALTER TABLE automations ADD COLUMN pulls_synced_at TEXT;
-- {"repo": "...", "number": 1, "title": "...", "sha": "..."} for a run that reviews a pull request.
ALTER TABLE automation_runs ADD COLUMN pull_json TEXT;

CREATE TABLE automation_pulls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  automation_id INTEGER NOT NULL REFERENCES automations(id),
  repo TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  draft INTEGER NOT NULL,
  -- open, merged or closed
  state TEXT NOT NULL,
  created_at TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  -- By the owner or the repo's team. Otherwise it waits for the owner to start its review.
  trusted INTEGER NOT NULL,
  -- Its newest review. Not a reference: old runs are deleted.
  run_id INTEGER,
  -- The owner has opened that review.
  seen INTEGER NOT NULL DEFAULT 0,
  posted_at TEXT,
  posted_url TEXT,
  UNIQUE (automation_id, repo, number)
);
CREATE INDEX idx_automation_pulls_run ON automation_pulls(run_id);
