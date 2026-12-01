CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE hired_agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  roster_slug TEXT NOT NULL,
  division TEXT NOT NULL,
  nickname TEXT NOT NULL,
  emoji TEXT NOT NULL,
  color TEXT NOT NULL,
  model TEXT NOT NULL,
  persona_snapshot TEXT NOT NULL,
  persona_hash TEXT NOT NULL,
  extra_instructions TEXT NOT NULL DEFAULT '',
  desk_index INTEGER NOT NULL,
  hired_at TEXT NOT NULL,
  fired_at TEXT
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  folder_path TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  agent_id INTEGER NOT NULL REFERENCES hired_agents(id),
  instructions TEXT NOT NULL,
  status TEXT NOT NULL,
  budget_usd REAL NOT NULL,
  cost_usd REAL NOT NULL DEFAULT 0,
  session_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  next_prompt TEXT
);
CREATE INDEX idx_tasks_project ON tasks(project_id);
CREATE INDEX idx_tasks_agent ON tasks(agent_id);
CREATE INDEX idx_tasks_status ON tasks(status);

CREATE TABLE task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id),
  seq INTEGER NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail_json TEXT,
  UNIQUE (task_id, seq)
);
CREATE INDEX idx_task_events_kind_at ON task_events(kind, at);

CREATE TABLE approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id),
  tool_name TEXT NOT NULL,
  input_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  rule INTEGER NOT NULL,
  status TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX idx_approvals_status ON approvals(status);
