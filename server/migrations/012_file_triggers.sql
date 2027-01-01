-- Automations that start when files arrive (file triggers spec §4). Every stored schedule is already a valid start.
ALTER TABLE automations RENAME COLUMN schedule_json TO start_json;
-- The full path the automation's file records belong to; NULL for a schedule.
ALTER TABLE automations ADD COLUMN files_path TEXT;
-- Runs in a row started only by files that appeared while a run was working.
ALTER TABLE automations ADD COLUMN follow_ons INTEGER NOT NULL DEFAULT 0;
-- {"folder": "...", "names": ["..."]} for a run that was given files.
ALTER TABLE automation_runs ADD COLUMN files_json TEXT;
-- 0: none of the run's tasks may go online, however they are continued.
ALTER TABLE automation_runs ADD COLUMN internet INTEGER NOT NULL DEFAULT 1;

CREATE TABLE automation_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  automation_id INTEGER NOT NULL REFERENCES automations(id),
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  modified_ms INTEGER NOT NULL,
  first_seen_at TEXT NOT NULL,
  handled INTEGER NOT NULL,
  -- The last run it was given to. Not a reference: old runs are deleted.
  run_id INTEGER,
  during_run INTEGER NOT NULL DEFAULT 0,
  UNIQUE (automation_id, name)
);
