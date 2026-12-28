-- Official totals include categories and scoring decisions absent from game logs.
CREATE TABLE division_reports (
  division_season_id INTEGER PRIMARY KEY REFERENCES division_seasons,
  se_division_id TEXT NOT NULL UNIQUE,
  standings TEXT NOT NULL CHECK(json_valid(standings)),
  synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE team_reports (
  team_season_id INTEGER PRIMARY KEY REFERENCES team_seasons,
  player_stats TEXT NOT NULL CHECK(json_valid(player_stats)),
  team_stats TEXT NOT NULL CHECK(json_valid(team_stats)),
  synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
