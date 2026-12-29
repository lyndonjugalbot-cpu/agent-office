-- Jobs: work the owner gives the CEO, or one run of an automation with several steps (CEO spec §11).
CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  -- The owner's words; NULL for a scheduled pipeline's run.
  text TEXT,
  automation_run_id INTEGER REFERENCES automation_runs(id),
  phase TEXT NOT NULL,
  -- The CEO's latest readable answer: a plan or a question.
  plan_json TEXT,
  plan_error TEXT,
  -- The approved steps.
  steps_json TEXT,
  hold TEXT,
  -- The app has already asked the CEO once, by itself, to fix an answer it couldn't read.
  auto_replied INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  ended_at TEXT
);
CREATE INDEX idx_jobs_project ON jobs(project_id, id);
CREATE INDEX idx_jobs_automation_run ON jobs(automation_run_id);

-- A job's planning task has a job and no step. `handover` is put together once, when the step's task is created.
ALTER TABLE tasks ADD COLUMN job_id INTEGER REFERENCES jobs(id);
ALTER TABLE tasks ADD COLUMN job_step INTEGER;
ALTER TABLE tasks ADD COLUMN handover TEXT;
CREATE INDEX idx_tasks_job ON tasks(job_id);

ALTER TABLE automation_steps ADD COLUMN check_after INTEGER NOT NULL DEFAULT 0;
