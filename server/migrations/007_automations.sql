-- Automations: work that starts by itself on a schedule. Each run points to the task it created.
CREATE TABLE automations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  schedule_json TEXT NOT NULL,
  next_run_at TEXT,
  off_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE automation_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  automation_id INTEGER NOT NULL REFERENCES automations(id),
  position INTEGER NOT NULL,
  agent_id INTEGER NOT NULL REFERENCES hired_agents(id),
  project_id INTEGER NOT NULL REFERENCES projects(id),
  instructions TEXT NOT NULL,
  budget_usd REAL NOT NULL,
  UNIQUE (automation_id, position)
);

CREATE TABLE automation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  automation_id INTEGER NOT NULL REFERENCES automations(id),
  trigger TEXT NOT NULL,
  due_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  skip_reason TEXT,
  skip_count INTEGER NOT NULL DEFAULT 0,
  resumed INTEGER NOT NULL DEFAULT 0,
  unattended INTEGER NOT NULL DEFAULT 1,
  asks_closed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_automation_runs_automation ON automation_runs(automation_id, id);

-- NULL for the owner's own tasks.
ALTER TABLE tasks ADD COLUMN automation_run_id INTEGER REFERENCES automation_runs(id);
CREATE INDEX idx_tasks_automation_run ON tasks(automation_run_id);
