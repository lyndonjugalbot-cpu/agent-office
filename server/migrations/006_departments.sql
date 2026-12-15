CREATE TABLE departments (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  color TEXT NOT NULL,
  template TEXT NOT NULL DEFAULT 'default',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
