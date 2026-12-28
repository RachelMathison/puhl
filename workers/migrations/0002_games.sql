CREATE TABLE games (
  game_id INTEGER PRIMARY KEY,
  se_game_id TEXT UNIQUE,
  division_season_id INTEGER NOT NULL REFERENCES division_seasons,
  start_time TEXT NOT NULL,
  location TEXT,
  game_type TEXT,
  status TEXT NOT NULL,
  result_type TEXT,
  last_synced_at TEXT,
  finalized_at TEXT,
  UNIQUE (division_season_id, game_id)
);

-- Both participants must belong to the game's division and season.
CREATE TABLE game_teams (
  game_team_id INTEGER PRIMARY KEY,
  game_id INTEGER NOT NULL,
  division_season_id INTEGER NOT NULL,
  team_season_id INTEGER NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('home', 'away')),
  score INTEGER,
  shots INTEGER,
  pp_goals INTEGER,
  pp_opportunities INTEGER,
  pim INTEGER,
  FOREIGN KEY (division_season_id, game_id) REFERENCES games (division_season_id, game_id),
  FOREIGN KEY (division_season_id, team_season_id) REFERENCES team_seasons (division_season_id, team_season_id),
  UNIQUE (game_id, side),
  UNIQUE (game_id, team_season_id),
  UNIQUE (team_season_id, game_team_id)
);

CREATE TABLE game_periods (
  game_team_id INTEGER NOT NULL REFERENCES game_teams,
  period_type TEXT NOT NULL,
  period INTEGER NOT NULL,
  goals INTEGER,
  shots INTEGER,
  PRIMARY KEY (game_team_id, period_type, period)
);

-- The shared team_season_id keeps each stat line on the correct roster.
CREATE TABLE game_skaters (
  game_team_id INTEGER NOT NULL,
  team_season_id INTEGER NOT NULL,
  roster_id INTEGER NOT NULL,
  jersey_number TEXT,
  goals INTEGER,
  assists INTEGER,
  ppg INTEGER CHECK (ppg >= 0 AND ppg <= goals),
  ppa INTEGER CHECK (ppa >= 0 AND ppa <= assists),
  pim INTEGER,
  gwg INTEGER,
  PRIMARY KEY (game_team_id, roster_id),
  FOREIGN KEY (team_season_id, game_team_id) REFERENCES game_teams (team_season_id, game_team_id),
  FOREIGN KEY (team_season_id, roster_id) REFERENCES roster_players (team_season_id, roster_id)
);

CREATE TABLE game_goalies (
  game_team_id INTEGER NOT NULL,
  team_season_id INTEGER NOT NULL,
  roster_id INTEGER NOT NULL,
  jersey_number TEXT,
  seconds_played INTEGER,
  shots_against INTEGER,
  saves INTEGER,
  decision TEXT,
  PRIMARY KEY (game_team_id, roster_id),
  FOREIGN KEY (team_season_id, game_team_id) REFERENCES game_teams (team_season_id, game_team_id),
  FOREIGN KEY (team_season_id, roster_id) REFERENCES roster_players (team_season_id, roster_id)
);

CREATE INDEX game_skaters_by_roster ON game_skaters(roster_id);
CREATE INDEX game_goalies_by_roster ON game_goalies(roster_id);

CREATE TABLE game_snapshots (
  snapshot_id INTEGER PRIMARY KEY,
  game_id INTEGER NOT NULL REFERENCES games,
  source_url TEXT,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  content_hash TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  parser_version INTEGER NOT NULL
);

CREATE INDEX game_snapshots_by_game ON game_snapshots(game_id, fetched_at);
