CREATE TABLE departments (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  color TEXT NOT NULL,
  template TEXT NOT NULL DEFAULT 'default',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO departments (slug, label, color, template, sort_order, created_at)
SELECT
  division,
  division,
  MIN(color),
  CASE
    WHEN division IN ('academic', 'design', 'engineering', 'finance', 'game-development', 'healthcare', 'marketing', 'paid-media', 'support')
      THEN division
    ELSE 'default'
  END,
  ROW_NUMBER() OVER (ORDER BY MIN(id)) - 1,
  MIN(hired_at)
FROM hired_agents
WHERE fired_at IS NULL
GROUP BY division;
