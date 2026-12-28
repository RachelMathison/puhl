CREATE TABLE sync_runs (
  run_id INTEGER PRIMARY KEY,
  season_key TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at TEXT,
  status TEXT NOT NULL,
  report TEXT
);
CREATE UNIQUE INDEX one_active_sync ON sync_runs(season_key) WHERE status='running';
